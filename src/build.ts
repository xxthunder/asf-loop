import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Sandbox, SandboxProvider } from "@ai-hero/sandcastle";
import { type Fix, restore, runAgent } from "./agent.ts";
import type { DeliveryClone } from "./clone.ts";
import { reason } from "./exec.ts";
import { type GateResult, runGate } from "./gate.ts";
import { protectedChanges } from "./protection.ts";
import { type Entry, REVIEW_LOG, ReviewLog } from "./review-log.ts";
import { openSandbox } from "./sandbox.ts";
import type { Run } from "./start.ts";
import { shortPathLine } from "./text.ts";
import { masked } from "./token.ts";

/** How often a red gate goes back to the implementer. The message of the stop says it in words. */
const FIX_ROUNDS = 2;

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
  // The gate runs what the agents wrote, so it can print what they know.
  const gate = async (commit: string): Promise<GateResult> => {
    const { exitCode, output } = await runGate(run.gate, clone, commit, provider);
    return { exitCode, output: masked(output, tokens) };
  };

  // On the untouched base, so that a later red comes from the work.
  requireGreen(await gate(run.base), "on the base");
  // One sandbox for all turns of the agents, opened before the first one starts: Sandcastle reads
  // settings from the worktree when it opens one, and a fix round needs the session of the turn before.
  await using sandbox = await openSandbox(run.worktree, provider);
  await runAgent({ role: "tester", session: randomUUID() }, run, sandbox, logs, tokens);
  const tests = clone.fetchWork();
  const red = await gate(tests);
  if (red.exitCode === 0) throw new Error("the gate is not red after the tester");

  const log = new ReviewLog(join(logs, REVIEW_LOG), run.item.id, tokens);
  const session = randomUUID();
  const implement = async (fix?: Fix) => {
    const title = fix === undefined ? "First turn of the implementer" : `Fix round ${fix.round}`;
    const entry: Entry = { title, red: fix?.red, undone: [], left: [], verdict: "" };
    try {
      const turn = { role: "implementer", session, fix } as const;
      const { answer: message, doubts } = await runAgent(turn, run, sandbox, logs, tokens);
      const { work, undone, left, why } = await undo(run, clone, sandbox, tests);
      Object.assign(entry, { undone, left });
      if (left.length > 0) {
        throw new Error(`the implementer's changes to ${shortPathLine(left)} could not be undone${why}`);
      }
      const commit = clone.fold(work, message);
      const verdict = await gate(commit);
      entry.verdict = verdict;
      return { commit, message, doubts, undone, verdict };
    } catch (error) {
      entry.verdict = reason(error);
      throw error;
    } finally {
      log.append(entry);
    }
  };
  let last = await implement();
  for (let round = 1; round <= FIX_ROUNDS && last.verdict.exitCode !== 0; round++) {
    last = await implement({ round, red: last.verdict, undone: last.undone });
  }
  requireGreen(last.verdict, "after two fix rounds");
  const { commit, message, doubts, verdict: green } = last;
  return { commit, message, doubts, red, green };
}

interface Undo {
  /** The implementer's commit without the changes that were undone. */
  readonly work: string;
  readonly undone: readonly string[];
  /** The paths whose change is still there. */
  readonly left: readonly string[];
  /** What git said about those, to go on a sentence with; empty when it said nothing. */
  readonly why: string;
}

/** Undoes what the implementer changed in protected files since the tester's commit. */
async function undo(run: Run, clone: DeliveryClone, sandbox: Sandbox, tests: string): Promise<Undo> {
  const changed = protectedChanges(run, clone, tests, clone.fetchWork());
  let why = "";
  if (changed.length > 0) {
    // Whether it worked is decided by the comparison below, not by what happened in the sandbox.
    await restore(run, sandbox, tests, changed).catch((error: unknown) => {
      why = `: ${reason(error)}`;
    });
  }
  const work = clone.fetchWork();
  const left = protectedChanges(run, clone, tests, work);
  return { work, undone: changed.filter((path) => !left.includes(path)), left, why };
}

function requireGreen({ exitCode, output }: GateResult, when: string): void {
  if (exitCode === 0) return;
  process.stderr.write(output);
  throw new Error(`the gate is red ${when} (exit code ${exitCode})`);
}
