import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKLOG, type Item, readItem, startItem } from "./backlog.ts";
import { git } from "./exec.ts";
import { remove, removeIfEmpty } from "./files.ts";
import { readGeneralRubric } from "./rubric.ts";
import { readDelivery, readGate, readRubric } from "./rules.ts";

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
}

/**
 * The steps Check and Pull, and the branch and worktree of the step Base. The push of the pull comes
 * last, so that whatever fails here leaves the item, the branches and the remote as they were.
 */
export function start(itemId: string, repoPath: string): Run {
  const repo = git(repoPath, "rev-parse", "--show-toplevel");
  const originUrl = git(repo, "remote", "get-url", "origin");
  refusePassword(repo);
  const { defaultBranch, tip } = readRemote(repo);
  git(repo, "fetch", "--quiet", "--no-tags", "origin", defaultBranch);
  return inCheckout(repo, tip, (checkout) => {
    const item = readItem(checkout, itemId);
    const gate = readGate(checkout);
    const rubricFile = readRubric(checkout);
    const generalRubric = readGeneralRubric();
    const delivery = readDelivery(checkout);
    const branch = `feature/${item.id}-${slug(item.title)}`;
    const worktree = join(`${repo}.worktrees`, item.id.toLowerCase());
    refuseLeftovers(repo, item.id, worktree);
    if (item.status === "Open") commitPull(checkout, item);
    const base = git(checkout, "rev-parse", "HEAD");
    // Agents and gate compare with it, and the author's repository need not track the default branch.
    const tracking = `refs/remotes/origin/${defaultBranch}`;
    git(repo, "update-ref", tracking, tip);
    try {
      git(repo, "worktree", "add", "--quiet", "--no-track", "-b", branch, worktree, base);
      git(repo, "update-ref", tracking, base);
      if (base !== tip) git(repo, "push", "--quiet", "origin", `${base}:refs/heads/${defaultBranch}`);
    } catch (error) {
      removeWork(repo, branch, worktree);
      git(repo, "update-ref", tracking, tip);
      throw error;
    }
    return {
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
    };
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

/** Asks the remote itself: the local copy of its default branch can be missing or out of date. */
function readRemote(repo: string): { defaultBranch: string; tip: string } {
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

/** Gives `use` a temporary checkout of a commit, so that the author's own one stays untouched. */
function inCheckout<T>(repo: string, commit: string, use: (checkout: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), "asf-loop-"));
  const checkout = join(folder, "checkout");
  try {
    git(repo, "worktree", "add", "--quiet", "--detach", checkout, commit);
    try {
      return use(checkout);
    } finally {
      git(repo, "worktree", "remove", "--force", checkout);
    }
  } finally {
    remove(folder);
  }
}

function commitPull(checkout: string, item: Item): void {
  startItem(checkout, item.id);
  git(checkout, "add", "--", BACKLOG);
  git(checkout, "commit", "--quiet", "--message", `docs(backlog): pull ${item.id}`);
}

/** Takes back what a start created before it failed; git can have created the branch alone. */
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
