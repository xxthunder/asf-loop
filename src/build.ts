import type { SandboxProvider } from "@ai-hero/sandcastle";
import { runAgent } from "./agent.ts";
import type { DeliveryClone } from "./clone.ts";
import { type GateResult, runGate } from "./gate.ts";
import { openSandbox } from "./sandbox.ts";
import type { Run } from "./start.ts";
import { masked } from "./token.ts";

/** Work the gate was green on. */
export interface Built {
  /** Tests and code as one commit on top of the base. */
  readonly commit: string;
  readonly message: string;
  /** What the implementer is not sure about; empty when there is nothing. */
  readonly doubts: string;
  /** The gate after the tester. */
  readonly red: GateResult;
  /** The gate on the commit. */
  readonly green: GateResult;
}

/**
 * The steps from the gate on the base to the gate on the finished commit. Throws the reason of a
 * stop. How the commit is delivered is not known here.
 */
export async function build(
  run: Run,
  clone: DeliveryClone,
  logs: string,
  provider: SandboxProvider,
  tokens: Record<string, string>,
): Promise<Built> {
  const gate = (commit: string): Promise<GateResult> => runGate(run.gate, clone, commit, provider);

  // On the untouched base, so that a later red comes from the work.
  requireGreen(await gate(run.base), "on the base", tokens);
  // One sandbox for both agents, opened before the first one starts: Sandcastle reads settings from
  // the worktree when it opens one.
  await using sandbox = await openSandbox(run.worktree, provider);
  await runAgent("tester", run, sandbox, logs, tokens);
  const red = await gate(clone.fetchWork());
  if (red.exitCode === 0) throw new Error("the gate is not red after the tester");
  const { answer: message, doubts } = await runAgent("implementer", run, sandbox, logs, tokens);
  const commit = clone.fold(clone.fetchWork(), message);
  const green = await gate(commit);
  requireGreen(green, "after the implementer", tokens);
  return { commit, message, doubts, red, green };
}

function requireGreen({ exitCode, output }: GateResult, when: string, tokens: Record<string, string>): void {
  if (exitCode === 0) return;
  // The gate runs what the agents wrote, so it can print what they know.
  process.stderr.write(masked(output, tokens));
  throw new Error(`the gate is red ${when} (exit code ${exitCode})`);
}
