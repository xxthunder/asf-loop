import type { SandboxProvider } from "@ai-hero/sandcastle";
import { bwrap } from "@ai-hero/sandcastle/sandboxes/bwrap";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";

/** The sandbox agents and the gate run in. Throws where Bubblewrap cannot run. */
export function sandboxProvider(): SandboxProvider {
  // For the tests of this repository only.
  return process.env["ASF_LOOP_SANDBOX"] === "off" ? noSandbox() : bwrap();
}
