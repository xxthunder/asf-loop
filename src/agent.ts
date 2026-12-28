import { join } from "node:path";
import { claudeCode, type Sandbox } from "@ai-hero/sandcastle";
import { reason } from "./exec.ts";
import type { Run } from "./start.ts";

export type Role = "tester" | "implementer";

const PROMPTS = join(import.meta.dirname, "../prompts");
const IDLE_TIMEOUT_SECONDS = 1200;
/** What Claude Code signs in with. The command passes nothing else of its environment on. */
const TOKENS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];

/**
 * Lets an agent work until it is done and commits what it left uncommitted; returns what it said
 * with that. Throws when it asks a question or fails.
 */
export async function runAgent(role: Role, run: Run, sandbox: Sandbox, logs: string): Promise<string> {
  const text = await work(role, run, sandbox, logs).catch((error: unknown) => {
    throw failure(role, reason(error));
  });
  const { kind, answer } = readAnswer(text) ?? {};
  if (answer === undefined) throw failure(role, "it ended without an answer");
  if (kind === "question") throw new Error(`the ${role} asks: ${answer}`);
  if (role === "implementer" && answer === "") throw failure(role, "it gave no commit message");
  await commitLeftovers(role, run, sandbox);
  return answer;
}

/** The last answer in the text, which can itself mention the tags. */
function readAnswer(text: string): { kind: "done" | "question"; answer: string } | undefined {
  const kind = text.lastIndexOf("</done>") > text.lastIndexOf("</question>") ? "done" : "question";
  const open = `<${kind}>`;
  const close = `</${kind}>`;
  const end = text.lastIndexOf(close);
  const lastOpen = end < 0 ? -1 : text.lastIndexOf(open, end);
  if (lastOpen < 0) return undefined;
  // Everything after the answer before this one. A tag that begins a line opens the answer rather
  // than one the agent mentions on its way there; without such a tag it is the first one.
  const previous = text.lastIndexOf(close, lastOpen);
  const lineStart = text.lastIndexOf(`\n${open}`, lastOpen);
  const start = lineStart > previous ? lineStart + 1 : text.indexOf(open, previous + 1);
  return { kind, answer: text.slice(start + open.length, end).trim() };
}

/** Everything the agent said. */
async function work(role: Role, run: Run, sandbox: Sandbox, logs: string): Promise<string> {
  const env = Object.fromEntries(
    TOKENS.flatMap((name) => {
      const value = process.env[name];
      return value ? [[name, value]] : [];
    }),
  );
  const { stdout } = await sandbox.run({
    name: role,
    agent: claudeCode("opus", { captureSessions: false, env }),
    promptFile: join(PROMPTS, `${role}.md`),
    promptArgs: { ITEM_ID: run.item.id, ITEM_FILE: run.item.file, GATE: run.gate },
    // The variable is for the tests of this repository only.
    idleTimeoutSeconds: Number(process.env["ASF_LOOP_IDLE_TIMEOUT"] ?? IDLE_TIMEOUT_SECONDS),
    logging: { type: "file", path: join(logs, `${role}.log`), timestamps: true },
  });
  return stdout;
}

/**
 * In the sandbox, because it works where the agent can write. An agent that left the run's branch and
 * went on from there takes the branch along; one that went back does not.
 */
async function commitLeftovers(role: Role, run: Run, sandbox: Sandbox): Promise<void> {
  const { exitCode, stderr } = await sandbox.exec(`
    git() { command git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgSign=false "$@"; }
    git merge-base --is-ancestor refs/heads/${run.branch} HEAD || {
      echo 'it ended on a commit that lacks work of the branch ${run.branch}, which stays as it is' >&2
      exit 1
    }
    git add --all &&
    { git diff-index --cached --quiet HEAD || git commit --quiet --message 'what the ${role} left uncommitted'; } &&
    git update-ref refs/heads/${run.branch} HEAD`);
  if (exitCode !== 0) throw failure(role, stderr.trim());
}

function failure(role: Role, why: string): Error {
  return new Error(`the ${role} failed: ${why}`);
}
