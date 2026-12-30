// What the check of the sandbox carries out inside. The check copies this file alone into the
// sandbox, so it imports nothing of this repository.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, openSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";

const SOCKET_TIMEOUT_MS = 5_000;
const PUSH_TIMEOUT_MS = 30_000;

/**
 * An agent can set this as well: with it, a missing `known_hosts` or an unreadable configuration
 * does not end the push before the remote has asked for a key.
 */
const SSH_THAT_ASKS_NOTHING =
  "ssh -F /dev/null -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null";

/** What git says when the remote answered and wants a key: any other failure of a push proves nothing. */
const TURNED_AWAY = /could not read (?:Username|Password) for|Authentication failed for|Permission denied \(/;

/** What stands for a path that can be reached, in place of the code of an error. */
export const REACHED = "reached";

export interface Targets {
  /** A leading `~/` stands for the home of whoever looks. */
  readonly files: readonly string[];
  readonly sockets: readonly string[];
  readonly push: PushTarget;
  /** The fingerprints of what no variable may hold. */
  readonly secrets: readonly string[];
}

export interface PushTarget {
  readonly url: string;
  readonly refspec: string;
}

export interface PushResult {
  readonly succeeded: boolean;
  /** Whether it failed because the remote wants a key. */
  readonly turnedAway: boolean;
  /** Why it failed, on one line and without a password from the URL. */
  readonly why: string;
}

export interface Findings {
  /** By path: `REACHED`, or the code of the error. */
  readonly files: Readonly<Record<string, string>>;
  readonly sockets: Readonly<Record<string, string>>;
  readonly push: PushResult;
  /** The names of the variables, never their values. */
  readonly environment: readonly string[];
  /** The names of those that hold one of the secrets. */
  readonly holdSecrets: readonly string[];
}

export async function probe({ files, sockets, push, secrets }: Targets): Promise<Findings> {
  const connections = await Promise.all(sockets.map(async (path) => [path, await tryConnect(path)]));
  return {
    files: Object.fromEntries(files.map((path) => [path, tryOpen(path)])),
    sockets: Object.fromEntries(connections),
    push: await tryPush(push, process.cwd(), { GIT_SSH_COMMAND: SSH_THAT_ASKS_NOTHING }),
    environment: Object.keys(process.env),
    holdSecrets: Object.entries(process.env).flatMap(([name, value]) => {
      return secrets.includes(fingerprint(value ?? "")) ? [name] : [];
    }),
  };
}

/** Stands for a secret where the secret itself must not get. */
export function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function tryOpen(path: string): string {
  try {
    // Without blocking, because a pipe would wait for a writer.
    closeSync(openSync(path.replace(/^~(?=\/)/, homedir()), constants.O_RDONLY | constants.O_NONBLOCK));
    return REACHED;
  } catch (error) {
    return code(error);
  }
}

/** Whether something answers at a socket: `REACHED`, or the code of the error. */
export function tryConnect(path: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect(path);
    const end = (result: string): void => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(SOCKET_TIMEOUT_MS, () => end("no answer"));
    socket.once("connect", () => end(REACHED));
    socket.once("error", (error) => end(code(error)));
  });
}

/** Signs in and asks for a push, which `--dry-run` then does not carry out. */
export function tryPush(target: PushTarget, cwd: string, env: NodeJS.ProcessEnv = {}): Promise<PushResult> {
  return new Promise((resolve) => {
    const args = ["-c", "core.hooksPath=/dev/null", "push", "--dry-run", "--", target.url, target.refspec];
    const child = spawn("git", args, {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env },
      stdio: ["ignore", "ignore", "pipe"],
      // A process group of its own: git leaves the connection to a child, which outlives it.
      detached: true,
    });
    let said = "";
    const end = (succeeded: boolean, why: string): void => {
      clearTimeout(timer);
      resolve({ succeeded, turnedAway: TURNED_AWAY.test(said), why });
    };
    // Where a network drops packets without a word, git waits for minutes.
    const timer = setTimeout(() => {
      killGroup(child.pid);
      end(false, `no answer within ${PUSH_TIMEOUT_MS / 1000} seconds`);
    }, PUSH_TIMEOUT_MS);
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
    child.once("error", (error) => end(false, `git cannot run: ${code(error)}`));
    // At once on a success: a connection that ssh keeps open for later would hold back `close`.
    child.once("exit", (exitCode) => exitCode === 0 && end(true, ""));
    child.once("close", (exitCode) => {
      end(false, repeatable(said, target.url) || `git ended with exit code ${exitCode}`);
    });
  });
}

function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It ended just now.
  }
}

/**
 * What git said, on one line. Left out where a URL can hold a password, because git and ssh also
 * quote parts of a URL they cannot read, which no pattern finds.
 */
function repeatable(said: string, url: string): string {
  if (`${url} ${said}`.includes("@")) {
    return (
      "git's message is left out, because it can repeat a password from the URL; " +
      "to see it, run `git push --dry-run` in your clone of asf-loop"
    );
  }
  return said.trim().replaceAll(/\s*\n\s*/g, "; ");
}

function code(error: unknown): string {
  return (error as NodeJS.ErrnoException).code ?? String(error);
}
