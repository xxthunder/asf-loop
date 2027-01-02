import { join } from "node:path";
import { SCRIPTS } from "./backlog.ts";
import { exec, git, reason } from "./exec.ts";
import type { Run } from "./start.ts";
import type { Write } from "./steps.ts";

/**
 * Pushes the commit from the delivery clone and opens the pull request, writes down both, and returns its URL. A refusal
 * throws the reason and the command that is left to run, which needs the clone and the body file.
 */
export function deliver(run: Run, clone: string, commit: string, bodyFile: string, write: Write): string {
  const push = ["push", "--quiet", "origin", `${commit}:refs/heads/${run.branch}`];
  const open = [
    ...["run", "--quiet", join(SCRIPTS, "host.py"), "pr", clone],
    ...["--base", run.defaultBranch, "--head", run.branch],
    ...["--title", `${run.item.id}: ${run.item.title}`, "--body-file", bodyFile],
  ];
  const openLine = shellLine("uv", ...open);
  attempt("push", `${shellLine("git", "-C", clone, ...push)} && ${openLine}`, () => git(clone, ...push));
  write(`pushed ${commit} to the branch ${run.branch}\n`);
  const answer = attempt("pull request", openLine, () => exec("uv", open, SCRIPTS));
  const { url }: { url: string } = JSON.parse(answer);
  write(`opened the pull request ${url}\n`);
  return url;
}

function attempt(what: string, leftToRun: string, action: () => string): string {
  try {
    return action();
  } catch (error) {
    throw new Error(`the ${what} was refused: ${reason(error)}\nleft to run: ${leftToRun}`);
  }
}

function shellLine(...words: string[]): string {
  return words.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(" ");
}
