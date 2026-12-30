import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSandbox, type Sandbox, type SandboxProvider } from "@ai-hero/sandcastle";
import { bwrap } from "@ai-hero/sandcastle/sandboxes/bwrap";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { networkSettings } from "./network.ts";

/** Whether there is no sandbox at all, for the tests of this repository only. */
export function isSwitchedOff(): boolean {
  return process.env["ASF_LOOP_SANDBOX"] === "off";
}

/**
 * The sandbox agents and the gate run in where the repository has no dev container. Throws where Bubblewrap
 * cannot run, and on network settings that cannot go in.
 */
export function sandboxProvider(): SandboxProvider {
  // Before the switch, so that a refusal does not depend on the sandbox.
  const { env, files } = networkSettings();
  if (isSwitchedOff()) return noSandbox();
  const mounts = files.map((path) => ({ hostPath: path, sandboxPath: path, readonly: true }));
  return bwrap({ env, mounts });
}

/** A sandbox that works directly in a checkout. */
export async function openSandbox(checkout: string, provider: SandboxProvider): Promise<Sandbox> {
  hideSandcastleFiles(checkout);
  return createSandbox({
    branchStrategy: { type: "head" },
    cwd: checkout,
    // The published types of Sandcastle 0.21 cannot tell the kinds of providers apart, so they
    // refuse every one here; at run time only an isolated one is refused.
    sandbox: provider as never,
  });
}

/** Sandcastle keeps files in the checkout. They are no change to the repository and must not be committed. */
function hideSandcastleFiles(checkout: string): void {
  const folder = join(checkout, ".sandcastle");
  if (existsSync(folder)) return; // The repository uses Sandcastle itself and has its own rules for it.
  mkdirSync(folder);
  writeFileSync(join(folder, ".gitignore"), "*\n");
}
