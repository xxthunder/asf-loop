import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SandboxProvider } from "@ai-hero/sandcastle";
import type { DeliveryClone } from "./clone.ts";
import { remove } from "./files.ts";
import { openSandbox } from "./sandbox.ts";

export interface GateResult {
  readonly exitCode: number;
  /** Standard output, then standard error. */
  readonly output: string;
}

/**
 * Runs the gate in the sandbox on a fresh checkout of exactly this commit, so that nothing an agent
 * left uncommitted or ignored can make it green.
 */
export async function runGate(
  gate: string,
  clone: DeliveryClone,
  commit: string,
  provider: SandboxProvider,
): Promise<GateResult> {
  const folder = mkdtempSync(join(tmpdir(), "asf-loop-"));
  try {
    const checkout = join(folder, "checkout");
    clone.checkout(commit, checkout);
    await using sandbox = await openSandbox(checkout, provider);
    const { exitCode, stdout, stderr } = await sandbox.exec(gate);
    return { exitCode, output: stdout + stderr };
  } finally {
    remove(folder);
  }
}
