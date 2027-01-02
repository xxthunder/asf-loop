import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { setImmediate } from "node:timers/promises";
import type { Sandbox } from "@ai-hero/sandcastle";
import { BACKLOG, type Item, readItem, startItem } from "./backlog.ts";
import { PartialCheckout } from "./checkout.ts";
import { listDefinitionPlaces } from "./definition.ts";
import { findProgram } from "./dev-container.ts";
import { git, reason } from "./exec.ts";
import { removeIfEmpty } from "./files.ts";
import { readGeneralRubric } from "./rubric.ts";
import { readDelivery, readGate, readRubric, RULE_PATHS } from "./rules.ts";
import { chooseSandbox, type Opened, refuseShownLogs } from "./run-sandbox.ts";
import type { Steps, Write } from "./steps.ts";

/** What the parts after the start work with. */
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
 * Checks and pulls the item, and creates the branch, the worktree and the sandbox. The second look at the
 * default branch and the push of the pull come last, so that whatever fails here leaves the item, the branches
 * and the remote as they were. Opening the sandbox is the first step that has a log.
 */
export async function start(itemId: string, repoPath: string, steps: Steps, signal: AbortSignal): Promise<Started> {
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
    steps.place(repo, item.id);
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
      const openWithoutLogs = async (write: Write): Promise<Opened> => {
        // Noted before the question, so that a refusal closes it below.
        opened = await open(write);
        await refuseShownLogs(opened.sandbox, steps.folder, signal);
        return opened;
      };
      opened = await steps.run("sandbox", openWithoutLogs, () => "ready");
      signal.throwIfAborted();
      base = await settleBase(repo, item, { defaultBranch, tip }, base, worktree, signal);
    } catch (error) {
      // Each part on its own: what one of them cannot take back must not hide the reason of the start.
      const left: string[] = [];
      await attempt(left, "the sandbox", () => opened?.sandbox.close());
      await removeWork(left, repo, branch, worktree);
      if (left.length === 0) throw error;
      const lines = left.map((line) => `left behind: ${line}`);
      throw new Error([reason(error), ...lines].join("\n"), { cause: error });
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
 * Puts the run on the default branch as it is now, with the pull of an Open item pushed, and returns its base. A dev
 * container takes its time, and somebody can have changed the default branch meanwhile, for example another run
 * that pushed the pull of its item. After a change to other items the branch and the worktree go onto the new
 * tip, with the pull made again on top. After any other change what was read at the start may be out of date, so
 * the run does not start. `base` is the pull on top of the tip that was read, or that tip where there is no pull.
 * An interrupt counts until the remote has taken the pull, or without a pull until the last look at the default
 * branch.
 */
async function settleBase(
  repo: string,
  item: Item,
  { defaultBranch, tip }: Remote,
  base: string,
  worktree: string,
  signal: AbortSignal,
): Promise<string> {
  const tracking = trackingRef(defaultBranch);
  const hasPull = base !== tip;
  let refused: unknown;
  for (;;) {
    const now = readRemote(repo);
    // The remote can have taken a push that failed here, for example because its answer was lost.
    if (refused !== undefined && now.tip === base) {
      git(repo, "update-ref", tracking, base);
      return base;
    }
    await letSignalsIn();
    signal.throwIfAborted();
    const changed = new Error(`the default branch ${defaultBranch} changed during the start: start the run again`);
    if (now.defaultBranch !== defaultBranch) throw changed;
    if (now.tip === tip) {
      if (refused !== undefined) throw refused;
      if (!hasPull) return base;
      // Before the push, so that a failure here leaves the remote as it was.
      git(repo, "update-ref", tracking, base);
      try {
        // Only onto the tip that was read: after a reset since the look, the push would put back what was dropped.
        const lease = `--force-with-lease=refs/heads/${defaultBranch}:${tip}`;
        git(repo, "push", "--quiet", lease, "origin", `${base}:refs/heads/${defaultBranch}`);
        return base;
      } catch (error) {
        git(repo, "update-ref", tracking, tip);
        // Somebody can have been faster since the look, so the next one decides.
        refused = error;
        continue;
      }
    }
    git(repo, "fetch", "--quiet", "--no-tags", "origin", now.tip);
    git(repo, "update-ref", tracking, now.tip);
    const paths = git(repo, "diff", "--no-renames", "--name-only", "-z", tip, now.tip).split("\0").filter(Boolean);
    if (paths.some((path) => path === item.file || !path.startsWith(`${BACKLOG}/`))) throw changed;
    tip = now.tip;
    base = hasPull ? await pullOnTop(repo, item, tip) : tip;
    refused = undefined;
    // In place, because an open sandbox shows this folder.
    git(worktree, "reset", "--quiet", "--hard", base);
  }
}

/**
 * Git runs in calls that this process waits for, and it hears of a signal only when the event loop polls. The first
 * turn can come before that, the second one cannot.
 */
async function letSignalsIn(): Promise<void> {
  await setImmediate();
  await setImmediate();
}

/** Makes the pull of an item on top of a commit and returns it. */
function pullOnTop(repo: string, item: Item, tip: string): Promise<string> {
  return PartialCheckout.use(repo, tip, async (partial) => {
    partial.bring(BACKLOG);
    commitPull(partial.dir, item);
    return git(partial.dir, "rev-parse", "HEAD");
  });
}

/**
 * Takes back what a start created before it failed; that can be the branch alone. Notes what could not be taken
 * back. Git unregisters a worktree before it deletes the folder, so the branch can go also when the folder cannot
 * be removed completely.
 */
async function removeWork(left: string[], repo: string, branch: string, worktree: string): Promise<void> {
  await attempt(left, `the worktree ${worktree}`, () => {
    if (!existsSync(worktree)) return;
    git(repo, "worktree", "remove", "--force", worktree);
    removeIfEmpty(dirname(worktree));
  });
  await attempt(left, `the branch ${branch}`, () => {
    if (git(repo, "for-each-ref", `refs/heads/${branch}`) !== "") git(repo, "branch", "--quiet", "-D", branch);
  });
}

/** Runs a part of the cleanup and notes what it leaves when it fails. */
async function attempt(left: string[], what: string, part: () => unknown): Promise<void> {
  try {
    await part();
  } catch (error) {
    left.push(`${what}: ${reason(error)}`);
  }
}

function slug(title: string): string {
  const words = title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, 6).join("-");
}
