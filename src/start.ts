import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Sandbox } from "@ai-hero/sandcastle";
import { BACKLOG, type Item, readItem, startItem } from "./backlog.ts";
import { PartialCheckout } from "./checkout.ts";
import { listDefinitionPlaces } from "./definition.ts";
import { findProgram } from "./dev-container.ts";
import { git } from "./exec.ts";
import { removeIfEmpty } from "./files.ts";
import { readGeneralRubric } from "./rubric.ts";
import { readDelivery, readGate, readRubric, RULE_PATHS } from "./rules.ts";
import { chooseSandbox, type Opened } from "./run-sandbox.ts";

/** What the steps after the start work with. */
export interface Run {
  /** The author's repository. */
  readonly repo: string;
  readonly originUrl: string;
  readonly defaultBranch: string;
  readonly item: Item;
  readonly branch: string;
  /** The commit the branch starts from. */
  readonly base: string;
  readonly worktree: string;
  readonly gate: string;
  /** The path of the repository's own rubric, where it has one. */
  readonly rubricFile: string | undefined;
  /** The text of the rubric for every repository. */
  readonly generalRubric: string;
  readonly delivery: ReturnType<typeof readDelivery>;
  /** The files that say what the dev container of the run is; none where the run has no dev container. */
  readonly containerFiles: readonly string[];
}

export interface Started {
  readonly run: Run;
  /**
   * The one of all agents and gates, opened before the first agent starts: Sandcastle and the tool for dev
   * containers read settings from the worktree when they open one.
   */
  readonly sandbox: Sandbox;
}

/**
 * The steps Check and Pull, and the branch, worktree and sandbox of the step Base. The push of the pull comes
 * last, so that whatever fails here leaves the item, the branches and the remote as they were.
 */
export async function start(itemId: string, repoPath: string, signal: AbortSignal): Promise<Started> {
  const repo = git(repoPath, "rev-parse", "--show-toplevel");
  const originUrl = git(repo, "remote", "get-url", "origin");
  refusePassword(repo);
  const { defaultBranch, tip } = readRemote(repo);
  git(repo, "fetch", "--quiet", "--no-tags", "origin", defaultBranch);
  return PartialCheckout.use(repo, tip, async (partial) => {
    for (const path of [BACKLOG, ...RULE_PATHS]) partial.bring(path);
    const checkout = partial.dir;
    const item = readItem(checkout, itemId);
    const gate = readGate(checkout);
    const rubricFile = readRubric(checkout, (path) => partial.bring(path));
    const generalRubric = readGeneralRubric();
    const delivery = readDelivery(checkout);
    const branch = `feature/${item.id}-${slug(item.title)}`;
    const worktree = join(`${repo}.worktrees`, item.id.toLowerCase());
    refuseLeftovers(repo, item.id, worktree);
    const programs = () => ({ claude: findProgram("claude") });
    const open = chooseSandbox(worktree, listDefinitionPlaces((...args) => git(checkout, ...args)), programs, signal);
    if (item.status === "Open") commitPull(checkout, item);
    let base = git(checkout, "rev-parse", "HEAD");
    // Agents and gate compare with it, and the author's repository need not track the default branch.
    git(repo, "update-ref", trackingRef(defaultBranch), tip);
    let opened: Opened | undefined;
    // Before the rest, because it fails when another start of the same item was faster. What is there is not
    // the work of this start then.
    git(repo, "branch", "--no-track", branch, base);
    try {
      git(repo, "worktree", "add", "--quiet", worktree, branch);
      opened = await open();
      signal.throwIfAborted();
      if (base !== tip) base = await pushPull(repo, item, { defaultBranch, tip }, base, worktree);
    } catch (error) {
      await opened?.sandbox.close();
      removeWork(repo, branch, worktree);
      throw error;
    }
    const run = {
      repo,
      originUrl,
      defaultBranch,
      item,
      branch,
      base,
      worktree,
      gate,
      rubricFile,
      generalRubric,
      delivery,
      containerFiles: opened.containerFiles,
    };
    return { run, sandbox: opened.sandbox };
  });
}

/** The sandbox shows the configuration of the repository. The message leaves the address out. */
function refusePassword(repo: string): void {
  // As written, then as git resolves them with `insteadOf`.
  const addresses = [
    ...git(repo, "config", "--list", "-z").split("\0").filter((entry) => /^remote\.origin\.(?:push)?url\n/.test(entry)),
    git(repo, "remote", "get-url", "--all", "origin"),
    git(repo, "remote", "get-url", "--all", "--push", "origin"),
  ];
  // Any `:` before any `@`, because a password can hold a `/` or an `@` as it is.
  if (addresses.some((address) => /https?:\/\/.*:.*@/i.test(address))) {
    throw new Error(
      "an address of origin holds a password, which every agent could read: " +
        "take it out and let a credential helper sign in",
    );
  }
}

function trackingRef(branch: string): string {
  return `refs/remotes/origin/${branch}`;
}

interface Remote {
  readonly defaultBranch: string;
  readonly tip: string;
}

/** Asks the remote itself: the local copy of its default branch can be missing or out of date. */
function readRemote(repo: string): Remote {
  const answer = git(repo, "ls-remote", "--symref", "origin", "HEAD");
  const defaultBranch = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(answer)?.[1];
  const tip = /^([0-9a-f]+)\tHEAD$/m.exec(answer)?.[1];
  if (defaultBranch === undefined || tip === undefined) throw new Error("the remote origin has no default branch");
  return { defaultBranch, tip };
}

/** An earlier run of the item left its work: the author decides what becomes of it. */
function refuseLeftovers(repo: string, id: string, worktree: string): void {
  if (existsSync(worktree)) throw new Error(`the worktree ${worktree} of an earlier run is still there`);
  // The slug can differ: the title of the item may have changed since.
  const branches = `refs/heads/feature/${id}-*`;
  const local = git(repo, "for-each-ref", "--format=%(refname:lstrip=2)", branches);
  if (local !== "") throw new Error(`the branch ${firstLine(local)} of an earlier run is still there`);
  const remote = git(repo, "ls-remote", "origin", branches).replace(/^\S+\trefs\/heads\//, "");
  if (remote !== "") throw new Error(`the branch ${firstLine(remote)} of an earlier run on origin is still there`);
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? "";
}

function commitPull(checkout: string, item: Item): void {
  startItem(checkout, item.id);
  git(checkout, "add", "--", BACKLOG);
  git(checkout, "commit", "--quiet", "--message", `docs(backlog): pull ${item.id}`);
}

/**
 * Pushes the pull and returns its commit. A dev container takes its time, and another run can have pushed the pull
 * of its item meanwhile. Then the pull is made again on top of that, for the worktree too. After any other change
 * what was read at the start may be out of date, so the run does not start.
 */
async function pushPull(repo: string, item: Item, read: Remote, pull: string, worktree: string): Promise<string> {
  const tracking = trackingRef(read.defaultBranch);
  // Before the push, so that a failure here leaves the remote as it was.
  git(repo, "update-ref", tracking, pull);
  try {
    git(repo, "push", "--quiet", "origin", `${pull}:refs/heads/${read.defaultBranch}`);
    return pull;
  } catch (error) {
    git(repo, "update-ref", tracking, read.tip);
    const now = readRemote(repo);
    if (now.tip === read.tip) throw error;
    git(repo, "fetch", "--quiet", "--no-tags", "origin", now.tip);
    git(repo, "update-ref", tracking, now.tip);
    const changed = git(repo, "diff", "--no-renames", "--name-only", "-z", read.tip, now.tip).split("\0").filter(Boolean);
    if (changed.some((path) => path === item.file || !path.startsWith(`${BACKLOG}/`))) {
      throw new Error(`the default branch ${read.defaultBranch} changed during the start: start the run again`);
    }
    const again = await PartialCheckout.use(repo, now.tip, async (partial) => {
      partial.bring(BACKLOG);
      commitPull(partial.dir, item);
      return git(partial.dir, "rev-parse", "HEAD");
    });
    git(worktree, "reset", "--quiet", "--hard", again);
    return pushPull(repo, item, now, again, worktree);
  }
}

/** Takes back what a start created before it failed; that can be the branch alone. */
function removeWork(repo: string, branch: string, worktree: string): void {
  if (existsSync(worktree)) {
    git(repo, "worktree", "remove", "--force", worktree);
    removeIfEmpty(dirname(worktree));
  }
  if (git(repo, "for-each-ref", `refs/heads/${branch}`) !== "") git(repo, "branch", "--quiet", "-D", branch);
}

function slug(title: string): string {
  const words = title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, 6).join("-");
}
