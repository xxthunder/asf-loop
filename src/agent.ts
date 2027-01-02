import { devNull } from "node:os";
import { claudeCode, type Sandbox } from "@ai-hero/sandcastle";
import { reason } from "./exec.ts";
import { foldersOf } from "./files.ts";
import type { Prompt } from "./prompts.ts";
import type { Run } from "./start.ts";
import type { Write } from "./steps.ts";
import { printable } from "./text.ts";
import { masked } from "./token.ts";

export type Role = "tester" | "implementer" | "reviewer";

/** One time an agent works. */
export interface Turn {
  readonly role: Role;
  /** The ID of its session of Claude Code, a UUID. A further turn continues it. */
  readonly session: string;
  readonly prompt: Prompt;
  /** What a further turn is for, as the name of its step says it, such as `fix-1`. Missing in the first turn. */
  readonly further?: string;
}

/** The name of the step in which the agent has this turn. */
export function stepName({ role, further }: Turn): string {
  return further === undefined ? role : `${role}-${further}`;
}

/** What an agent says when it ends. */
export interface Answer {
  /** The commit message of the implementer, or the findings of the reviewer, empty when it has none. */
  readonly answer: string;
  /** What it is not sure about; empty when there is nothing. */
  readonly doubts: string;
  /** How the reviewer says earlier findings were resolved; empty when it names none as resolved. */
  readonly resolved: string;
}

const IDLE_TIMEOUT_SECONDS = 1200;
/** Git for a script in the sandbox, without what an agent could have set up to run along or to replace a commit. */
const SANDBOX_GIT =
  'git() { command git --no-replace-objects -c core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgSign=false "$@"; }';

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
 * fails. No token is in what it returns; what it writes and the reason it throws are masked where they are shown.
 */
export async function runAgent(
  turn: Turn,
  run: Run,
  sandbox: Sandbox,
  write: Write,
  tokens: Record<string, string>,
): Promise<Answer> {
  const { role } = turn;
  const text = await work(turn, sandbox, write, tokens).catch((error: unknown) => {
    throw failure(role, reason(error));
  });
  if (role === "reviewer") {
    const review = readReview(text);
    if (review === undefined) throw failure(role, "it ended without an answer");
    return review;
  }
  const said = readAnswer(text);
  if (said === undefined) throw failure(role, "it ended without an answer");
  const { kind, answer, doubts } = said;
  if (kind === "question") throw new Error(`the ${role} asks: ${answer}`);
  if (role === "implementer" && answer === "") throw failure(role, "it gave no commit message");
  await commitLeftovers(role, run, sandbox);
  return { answer, doubts, resolved: "" };
}

/** The last answer in the text of the tester or the implementer, and the doubts that stand directly before it. */
function readAnswer(text: string): { kind: "done" | "question"; answer: string; doubts: string } | undefined {
  const kind = text.lastIndexOf("</done>") > text.lastIndexOf("</question>") ? "done" : "question";
  const block = lastBlock(text, kind);
  if (block === undefined) return undefined;
  const before = text.slice(0, block.start).trimEnd();
  const doubts = before.endsWith("</doubts>") ? lastBlock(before, "doubts")?.content : undefined;
  return { kind, answer: block.content, doubts: doubts ?? "" };
}

/**
 * The last block of each kind in the text of the reviewer, wherever it stands: a wasted review round costs less
 * than a finding that is lost. For the same reason, text inside `<done>` counts as findings. Without such a block,
 * or when a question comes last, there is no answer: nobody is there to answer the reviewer.
 */
function readReview(text: string): Answer | undefined {
  const [findings, done, doubts, resolved] = ["findings", "done", "doubts", "resolved"].map((tag) =>
    lastBlock(text, tag),
  );
  if (findings === undefined && done === undefined) return undefined;
  const answered = Math.max(text.lastIndexOf("</findings>"), text.lastIndexOf("</done>"));
  if (text.lastIndexOf("</question>") > answered) return undefined;
  return {
    answer: [findings?.content, done?.content].filter(Boolean).join("\n\n"),
    doubts: doubts?.content ?? "",
    resolved: resolved?.content ?? "",
  };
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

/** Returns everything the agent said, without the tokens. Writes that and its calls of tools down as it works. */
async function work(
  { role, session, prompt, further }: Turn,
  sandbox: Sandbox,
  write: Write,
  tokens: Record<string, string>,
): Promise<string> {
  const { stdout, iterations } = await sandbox.run({
    name: role,
    agent: claudeAgent(tokens, [further === undefined ? "--session-id" : "--resume", session]),
    ...prompt,
    // The variable is for the tests of this repository only.
    idleTimeoutSeconds: Number(process.env["ASF_LOOP_IDLE_TIMEOUT"] ?? IDLE_TIMEOUT_SECONDS),
    logging: {
      type: "file",
      // Sandcastle would write the tokens into a log of its own.
      path: devNull,
      onAgentStreamEvent: (event) => {
        // A message is whole but has no line break at its end, without which it would wait for the next one.
        if (event.type === "text") write(event.message.replace(/\n?$/, "\n"));
        if (event.type === "toolCall") write(`${event.name}(${event.formattedArgs})\n`);
      },
    },
  });
  // In the words of Sandcastle's own log, by which the author measures runs.
  for (const { contextWindow } of iterations) {
    if (contextWindow !== undefined) write(`Context window: ${Math.ceil(contextWindow.tokens / 1000)}k\n`);
  }
  return masked(stdout, tokens);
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
 * Puts the worktree on the run's branch at a commit, whatever an agent or the gate did there. Files that git
 * ignores stay, because installed dependencies are among them. In the sandbox for the same reason as
 * `commitLeftovers`, so where the branch is has to be checked outside.
 */
export async function reset(run: Run, sandbox: Sandbox, commit: string): Promise<void> {
  // First what was left open; without such a thing these commands change nothing. Then HEAD, so that no other
  // branch moves. `settle` calls itself for submodules and other repositories in this one, each in a shell of
  // its own: a commit checked out there would get into the implementer's next commit, and a change there could
  // make the gate green. In detail:
  // - A reset leaves files alone that git was told to skip, which is right in a sparse checkout only.
  // - The second -f of `clean` is for a repository in a new folder. It fails on a read-only folder, as a package
  //   cache leaves one, until its rights are changed.
  // - A prefix, or an error in its place, says that there is no repository at the path. One without a commit
  //   stays as it is, because there is nothing in it to deliver.
  const { exitCode, stderr } = await sandbox.exec(`
    ${SANDBOX_GIT}
    settle() {
      { test "$(git config --type=bool core.sparseCheckout)" = true ||
        git ls-files -t | sed -n 's/^S //p' | git update-index --no-skip-worktree --stdin; } &&
      git reset --quiet --hard "$1" &&
      { git clean --quiet -d -f -f 2> /dev/null || {
        git ls-files --others --exclude-standard --directory -z | xargs -0 sh -c '
          for path; do chmod u+rwx -- "$(dirname -- "$path")"; chmod -R u+rwX -- "$path"; done' sh
        git clean --quiet -d -f -f; }; } &&
      git -c core.quotePath=false ls-files --stage | sed -n '/^160000 /p' | while read -r mode recorded stage path; do
        test -z "$(git -C "$path" rev-parse --show-prefix 2>&1)" || continue
        git -C "$path" rev-parse --quiet --verify HEAD > /dev/null || continue
        (cd "./$path" && git update-ref --no-deref HEAD "$recorded" && settle "$recorded") || exit 1
      done
    }
    for command in rebase am cherry-pick; do git $command --quit; done > /dev/null 2>&1
    test ! -e "$(git rev-parse --git-path BISECT_LOG)" || git bisect reset HEAD > /dev/null 2>&1
    git symbolic-ref HEAD refs/heads/${run.branch} && settle ${commit}`);
  if (exitCode !== 0) throw new Error(firstLine(stderr));
}

/** Of what git said, because it can name each path in a line of its own. */
function firstLine(stderr: string): string {
  return printable(stderr.trim().split("\n", 1)[0] ?? "");
}

function failure(role: Role, why: string): Error {
  return new Error(`the ${role} failed: ${why}`);
}
