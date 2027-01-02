import type { Sandbox } from "@ai-hero/sandcastle";
import type { Write } from "./steps.ts";

export interface GateResult {
  readonly exitCode: number;
  /** Standard output and standard error together, in the order the gate printed them. Each line is ended. */
  readonly output: string;
}

/** Runs the gate in the worktree of the sandbox, on the files as they are there, and writes down what it does. */
export async function runGate(gate: string, sandbox: Sandbox, write: Write): Promise<GateResult> {
  let output = "";
  const take = (line: string): void => {
    output += `${line}\n`;
    write(`${line}\n`);
  };
  write(`command: ${gate}\n`);
  // Set for the shell and not at the command, which can be a list or a pipe and stays as it is. A commit an
  // agent replaced in the author's repository is not replaced in the delivery, so not for the gate either.
  // The lines are gathered here, because Sandcastle returns only the end of an output it reports by line.
  const { exitCode, stderr } = await sandbox.exec(`exec 2>&1\nexport GIT_NO_REPLACE_OBJECTS=1\n${gate}`, {
    onLine: take,
  });
  // What is left on standard error comes from the sandbox itself, when it cannot start the shell.
  if (stderr.trim() !== "") take(stderr.trimEnd());
  write(`exit code: ${exitCode}\n`);
  return { exitCode, output };
}
