import { spawnSync } from "node:child_process";
import { devNull } from "node:os";

/** Runs a program outside the sandbox and returns what it printed; throws what it said on a failure. */
export function exec(command: string, args: readonly string[], cwd?: string): string {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    maxBuffer: 64 * 1024 * 1024,
    ...(cwd === undefined ? {} : { cwd }),
  });
  if (result.error) throw new Error(`${command} cannot run: ${result.error.message}`);
  if (result.status !== 0) {
    const end = result.signal === null ? `ended with exit code ${result.status}` : `was ended by ${result.signal}`;
    throw new Error(result.stderr.trim() || `${command} ${end}`);
  }
  return result.stdout;
}

/** What an error says. */
export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** As one word for a shell. */
export function quoted(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/** Runs git in a directory, without the hooks of the repository. */
export function git(dir: string, ...args: string[]): string {
  return exec("git", ["-C", dir, "-c", `core.hooksPath=${devNull}`, ...args]).trimEnd();
}
