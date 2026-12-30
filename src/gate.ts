import type { Sandbox } from "@ai-hero/sandcastle";

export interface GateResult {
  readonly exitCode: number;
  /** Standard output and standard error together, in the order the gate printed them. */
  readonly output: string;
}

/** Runs the gate in the worktree of the sandbox, on the files as they are there. */
export async function runGate(gate: string, sandbox: Sandbox): Promise<GateResult> {
  // Set for the shell and not at the command, which can be a list or a pipe and stays as it is. A commit an
  // agent replaced in the author's repository is not replaced in the delivery, so not for the gate either.
  const { exitCode, stdout, stderr } = await sandbox.exec(`exec 2>&1\nexport GIT_NO_REPLACE_OBJECTS=1\n${gate}`);
  // What is left on standard error comes from the sandbox itself, when it cannot start the shell.
  return { exitCode, output: stdout + stderr };
}
