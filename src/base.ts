import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSandbox, type SandboxProvider } from "@ai-hero/sandcastle";
import type { Run } from "./start.ts";

/** Runs the gate on the untouched base, so that a later red comes from the work. Throws when it is red. */
export async function checkBase(run: Run, provider: SandboxProvider): Promise<void> {
  hideSandcastleFiles(run.worktree);
  await using sandbox = await createSandbox({
    branchStrategy: { type: "head" },
    cwd: run.worktree,
    // The published types of Sandcastle 0.21 cannot tell the kinds of providers apart, so they
    // refuse every one here; at run time only an isolated one is refused.
    sandbox: provider as never,
  });
  const { exitCode, stdout, stderr } = await sandbox.exec(run.gate);
  if (exitCode !== 0) {
    process.stderr.write(stdout + stderr);
    throw new Error(`the gate is red on the base (exit code ${exitCode})`);
  }
}

/** Sandcastle keeps files in the worktree. They are no change to the repository and must not be committed. */
function hideSandcastleFiles(worktree: string): void {
  const folder = join(worktree, ".sandcastle");
  if (existsSync(folder)) return; // The repository uses Sandcastle itself and has its own rules for it.
  mkdirSync(folder);
  writeFileSync(join(folder, ".gitignore"), "*\n");
}
