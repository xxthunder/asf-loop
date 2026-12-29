import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeCode, type Sandbox } from "@ai-hero/sandcastle";
import { reason } from "./exec.ts";
import { foldersOf } from "./files.ts";
import type { Prompt } from "./prompts.ts";
import type { Run } from "./start.ts";
import { printable } from "./text.ts";
import { masked } from "./token.ts";

export type Role = "tester" | "implementer" | "reviewer";

/** One time an agent works. */
export interface Turn {
  readonly role: Role;
  /** The ID of its session of Claude Code, a UUID. A further turn continues it. */
  readonly session: string;
  readonly prompt: Prompt;
  /** What a further turn is for, as the name of its log says it, such as `fix-1`. Missing in the first turn. */
  readonly further?: string;
}

/** What an agent says when it ends. */
export interface Answer {
  /** The commit message of the implementer, or the findings of the reviewer, empty when it has none. */
  readonly answer: string;
  /** What it is not sure about; empty when there is nothing. */
  readonly doubts: string;
}

/** The tags an agent ends with. */
type Kind = "done" | "question" | "findings";
/**
 * The tags the script looks for in the answer of each agent: those that end it, and those of the blocks
 * directly before that. Nobody answers the reviewer, but its question is looked for, so that a `<done>` it
 * mentioned before does not count.
 */
const ANSWERS: Readonly<Record<Role, { ends: readonly [Kind, ...Kind[]]; before: readonly string[] }>> = {
  tester: { ends: ["done", "question"], before: ["doubts"] },
  implementer: { ends: ["done", "question"], before: ["doubts"] },
  reviewer: { ends: ["done", "question", "findings"], before: ["doubts", "findings"] },
};

const IDLE_TIMEOUT_SECONDS = 1200;
/** Git for a script in the sandbox, without what an agent could have set up to run along. */
const SANDBOX_GIT =
  'git() { command git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgSign=false "$@"; }';

/**
 * The one place that says how Claude Code is started. The session stays in the sandbox: Sandcastle would
 * copy it to the author's machine to resume it, and it can hold the token.
 */
export function claudeAgent(tokens: Record<string, string>, extraArgs: readonly string[] = []) {
  return claudeCode("opus", { captureSessions: false, env: tokens, extraArgs });
}

/**
 * Lets an agent work until it is done and returns what it said with that. Commits what it left
 * uncommitted, except for the reviewer, whose changes do not count. Throws when it asks a question or
 * fails. No token is in what it returns; the reason it throws is masked where it is printed.
 */
export async function runAgent(
  turn: Turn,
  run: Run,
  sandbox: Sandbox,
  logs: string,
  tokens: Record<string, string>,
): Promise<Answer> {
  const { role } = turn;
  const text = await work(turn, sandbox, logs, tokens).catch((error: unknown) => {
    throw failure(role, reason(error));
  });
  const said = readAnswer(role, text);
  if (said === undefined || (role === "reviewer" && said.kind === "question")) {
    throw failure(role, "it ended without an answer");
  }
  const { kind, content, before } = said;
  const doubts = before.get("doubts") ?? "";
  if (role === "reviewer") {
    // Whatever the tag: a finding in the wrong place is worth more than a review that seems to find nothing.
    return { answer: [before.get("findings"), content].filter(Boolean).join("\n\n"), doubts };
  }
  if (kind === "question") throw new Error(`the ${role} asks: ${content}`);
  if (role === "implementer" && content === "") throw failure(role, "it gave no commit message");
  await commitLeftovers(role, run, sandbox);
  return { answer: content, doubts };
}

/** The last answer in the text, and the blocks that stand directly before it, by their tag. */
function readAnswer(role: Role, text: string): { kind: Kind; content: string; before: Map<string, string> } | undefined {
  const { ends, before: tags } = ANSWERS[role];
  const endOf = (kind: Kind): number => text.lastIndexOf(`</${kind}>`);
  const kind = ends.reduce((last, next) => (endOf(next) > endOf(last) ? next : last));
  const answer = lastBlock(text, kind);
  if (answer === undefined) return undefined;
  const before = new Map<string, string>();
  let rest = text.slice(0, answer.start).trimEnd();
  for (;;) {
    const tag = tags.find((name) => !before.has(name) && rest.endsWith(`</${name}>`));
    const block = tag === undefined ? undefined : lastBlock(rest, tag);
    if (tag === undefined || block === undefined) return { kind, content: answer.content, before };
    before.set(tag, block.content);
    rest = rest.slice(0, block.start).trimEnd();
  }
}

/** The last block of this tag in the text. Its content can itself mention the tag. */
function lastBlock(text: string, tag: string): { start: number; content: string } | undefined {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const end = text.lastIndexOf(close);
  const lastOpen = end < 0 ? -1 : text.lastIndexOf(open, end);
  if (lastOpen < 0) return undefined;
  // Everything after the block before this one. A tag that begins a line opens the block rather
  // than one the agent mentions on its way there; without such a tag it is the first one.
  const previous = text.lastIndexOf(close, lastOpen);
  const lineStart = text.lastIndexOf(`\n${open}`, lastOpen);
  const start = lineStart > previous ? lineStart + 1 : text.indexOf(open, previous + 1);
  return { start, content: text.slice(start + open.length, end).trim() };
}

/** Everything the agent said, and its log, both without the tokens. */
async function work(
  { role, session, prompt, further }: Turn,
  sandbox: Sandbox,
  logs: string,
  tokens: Record<string, string>,
): Promise<string> {
  const log = join(logs, further === undefined ? `${role}.log` : `${role}-${further}.log`);
  try {
    const { stdout } = await sandbox.run({
      name: role,
      agent: claudeAgent(tokens, [further === undefined ? "--session-id" : "--resume", session]),
      ...prompt,
      // The variable is for the tests of this repository only.
      idleTimeoutSeconds: Number(process.env["ASF_LOOP_IDLE_TIMEOUT"] ?? IDLE_TIMEOUT_SECONDS),
      logging: { type: "file", path: log, timestamps: true },
    });
    return masked(stdout, tokens);
  } finally {
    // Sandcastle writes the log itself, so it can only be cleaned once the agent has ended.
    if (existsSync(log)) writeFileSync(log, masked(readFileSync(log, "utf8"), tokens));
  }
}

/**
 * In the sandbox, because it works where the agent can write. An agent that left the run's branch and
 * went on from there takes the branch along; one that went back does not.
 */
async function commitLeftovers(role: Role, run: Run, sandbox: Sandbox): Promise<void> {
  const { exitCode, stderr } = await sandbox.exec(`
    ${SANDBOX_GIT}
    git merge-base --is-ancestor refs/heads/${run.branch} HEAD || {
      echo 'it ended on a commit that lacks work of the branch ${run.branch}, which stays as it is' >&2
      exit 1
    }
    git add --all &&
    ${commitStaged(run, `what the ${role} left uncommitted`)}`);
  if (exitCode !== 0) throw failure(role, stderr.trim());
}

/**
 * Shell commands that commit what is staged, if anything is, and move the run's branch to HEAD. The
 * message is one of ours, without a quote in it.
 */
function commitStaged(run: Run, message: string): string {
  return `{ git diff-index --cached --quiet HEAD || git commit --quiet --message '${message}'; } &&
    git update-ref refs/heads/${run.branch} HEAD`;
}

/**
 * Brings paths back to what the tester's commit has, and commits that on the run's branch; a path that
 * commit lacks is gone. In the sandbox for the same reason as `commitLeftovers`, so whether it worked has
 * to be checked outside.
 */
export async function restore(run: Run, sandbox: Sandbox, tests: string, paths: readonly string[]): Promise<void> {
  // Git restores what lies below a path with it, and then no longer finds what lay there.
  const listed = new Set(paths);
  const roots = paths.filter((path) => !foldersOf(path).some((folder) => listed.has(folder)));
  const { exitCode, stderr } = await sandbox.exec(
    `
    ${SANDBOX_GIT}
    git --literal-pathspecs restore --source=${tests} --staged --worktree --pathspec-from-file=- --pathspec-file-nul &&
    ${commitStaged(run, "undo changes of the implementer")}`,
    // By standard input, because neither the shell nor the length of a command line matters there.
    { stdin: roots.map((path) => `${path}\0`).join("") },
  );
  if (exitCode !== 0) throw new Error(firstLine(stderr));
}

/**
 * Puts the worktree on the run's branch at a commit, whatever the reviewer did there. Files that git
 * ignores stay, because installed dependencies are among them. In the sandbox for the same reason as
 * `commitLeftovers`, so where the branch is has to be checked outside.
 */
export async function reset(run: Run, sandbox: Sandbox, commit: string): Promise<void> {
  // First what was left open; without such a thing these commands change nothing. Then HEAD, so that no other
  // branch moves. The second -f of `clean` is for a repository in a new folder. The loop is for submodules and
  // other repositories in this one: a commit checked out there would get into the implementer's next commit.
  const { exitCode, stderr } = await sandbox.exec(`
    ${SANDBOX_GIT}
    for command in rebase am cherry-pick; do git $command --quit; done > /dev/null 2>&1
    test ! -e "$(git rev-parse --git-path BISECT_LOG)" || git bisect reset HEAD > /dev/null 2>&1
    git symbolic-ref HEAD refs/heads/${run.branch} &&
    git reset --quiet --hard ${commit} &&
    git clean --quiet -d -f -f &&
    git -c core.quotePath=false ls-files --stage | while read -r mode recorded stage path; do
      test "$mode" = 160000 && test -e "$path/.git" || continue
      test "$(git -C "$path" rev-parse HEAD)" = "$recorded" ||
        git -C "$path" checkout --quiet --force --detach "$recorded" || exit 1
    done`);
  if (exitCode !== 0) throw new Error(firstLine(stderr));
}

/** Of what git said, because it can name each path in a line of its own. */
function firstLine(stderr: string): string {
  return printable(stderr.trim().split("\n", 1)[0] ?? "");
}

function failure(role: Role, why: string): Error {
  return new Error(`the ${role} failed: ${why}`);
}
