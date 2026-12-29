import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeCode, type Sandbox } from "@ai-hero/sandcastle";
import { reason } from "./exec.ts";
import { foldersOf } from "./files.ts";
import type { Run } from "./start.ts";
import { printable } from "./text.ts";
import { masked } from "./token.ts";

export type Role = "tester" | "implementer";

/** What an agent says when it ends. */
export interface Answer {
  readonly answer: string;
  /** What it is not sure about; empty when there is nothing. */
  readonly doubts: string;
}

const PROMPTS = join(import.meta.dirname, "../prompts");
const IDLE_TIMEOUT_SECONDS = 1200;
/** Git for a script in the sandbox, without what an agent could have set up to run along. */
const SANDBOX_GIT =
  'git() { command git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgSign=false "$@"; }';

/** The one place that says how Claude Code is started. */
export function claudeAgent(tokens: Record<string, string>) {
  return claudeCode("opus", { captureSessions: false, env: tokens });
}

/**
 * Lets an agent work until it is done and commits what it left uncommitted; returns what it said
 * with that. Throws when it asks a question or fails. No token is in what it returns; the reason it
 * throws is masked where it is printed.
 */
export async function runAgent(
  role: Role,
  run: Run,
  sandbox: Sandbox,
  logs: string,
  tokens: Record<string, string>,
): Promise<Answer> {
  const text = await work(role, run, sandbox, logs, tokens).catch((error: unknown) => {
    throw failure(role, reason(error));
  });
  const said = readAnswer(text);
  if (said === undefined) throw failure(role, "it ended without an answer");
  const { kind, answer, doubts } = said;
  if (kind === "question") throw new Error(`the ${role} asks: ${answer}`);
  if (role === "implementer" && answer === "") throw failure(role, "it gave no commit message");
  await commitLeftovers(role, run, sandbox);
  return { answer, doubts };
}

/** The last answer in the text, and the doubts that stand directly before it. */
function readAnswer(text: string): (Answer & { readonly kind: "done" | "question" }) | undefined {
  const kind = text.lastIndexOf("</done>") > text.lastIndexOf("</question>") ? "done" : "question";
  const block = lastBlock(text, kind);
  if (block === undefined) return undefined;
  const before = text.slice(0, block.start).trimEnd();
  const doubts = before.endsWith("</doubts>") ? lastBlock(before, "doubts")?.content : undefined;
  return { kind, answer: block.content, doubts: doubts ?? "" };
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
  role: Role,
  run: Run,
  sandbox: Sandbox,
  logs: string,
  tokens: Record<string, string>,
): Promise<string> {
  const log = join(logs, `${role}.log`);
  try {
    const { stdout } = await sandbox.run({
      name: role,
      agent: claudeAgent(tokens),
      promptFile: join(PROMPTS, `${role}.md`),
      promptArgs: {
        ITEM_ID: run.item.id,
        ITEM_FILE: run.item.file,
        GATE: run.gate,
        RULES: readFileSync(join(PROMPTS, "rules.md"), "utf8").trim(),
      },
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
  if (exitCode !== 0) throw new Error(printable(stderr.trim()));
}

function failure(role: Role, why: string): Error {
  return new Error(`the ${role} failed: ${why}`);
}
