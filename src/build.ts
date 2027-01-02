import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Sandbox } from "@ai-hero/sandcastle";
import { reset, restore, runAgent, stepName, type Turn } from "./agent.ts";
import type { DeliveryClone } from "./clone.ts";
import { reason } from "./exec.ts";
import { type GateResult, runGate } from "./gate.ts";
import {
  findingsPrompt,
  fixPrompt,
  implementerPrompt,
  reviewAgainPrompt,
  reviewerPrompt,
  testerPrompt,
} from "./prompts.ts";
import { protectedChanges } from "./protection.ts";
import { type Entry, REVIEW_LOG, ReviewLog } from "./review-log.ts";
import type { Run } from "./start.ts";
import type { Steps, Write } from "./steps.ts";
import { shortPathLine } from "./text.ts";
import { masked } from "./token.ts";

/** How often a red gate goes back to the implementer. The message of the stop says it in words. */
const FIX_ROUNDS = 2;
/** How often findings of the reviewer go back to the implementer. */
const REVIEW_ROUNDS = 2;

/** What a review leaves. */
interface Review {
  /** What the reviewer found; empty when it found nothing. */
  readonly findings: string;
  /** The doubts it leaves for the author; empty when there are none. */
  readonly doubts: string;
}

/** Work the gate was green on, with what the last review left. */
export interface Built extends Review {
  /** Tests and code as one commit on top of the base. */
  readonly commit: string;
  readonly message: string;
  /** The doubts of the implementer from its last fix round, which no reviewer has read; empty when there are none. */
  readonly unreadDoubts: string;
  /** The gate after the tester. */
  readonly red: GateResult;
  /** The gate on the files of the commit. */
  readonly green: GateResult;
}

/**
 * All steps from the gate on the base to the gate on the finished work. Throws the reason of a
 * stop. How the commit is delivered is not known here.
 */
export async function build(
  run: Run,
  clone: DeliveryClone,
  steps: Steps,
  sandbox: Sandbox,
  tokens: Record<string, string>,
): Promise<Built> {
  // One sandbox for all agents and gates: a further turn needs the session of the turn before, and what the
  // first gate installs is there for everything after it.
  const gate = (name: string, commit: string): Promise<GateResult> => {
    const judge = async (write: Write): Promise<GateResult> => {
      // Before, so that nothing uncommitted makes it green; after, so that no agent takes over what it left.
      await putOn(commit, run, clone, sandbox, "the worktree could not be prepared for the gate");
      const { exitCode, output } = await runGate(run.gate, sandbox, write);
      await putOn(commit, run, clone, sandbox, "what the gate changed could not be undone");
      // It runs what the agents wrote, so it can print what they know.
      return { exitCode, output: masked(output, tokens) };
    };
    const colour = ({ exitCode }: GateResult) => (exitCode === 0 ? "green" : `red (exit code ${exitCode})`);
    return steps.run(`gate-${name}`, judge, colour);
  };

  // On the untouched base, so that a later red comes from the work.
  requireGreen(await gate("base", run.base), "on the base");
  const work = (turn: Turn, write: Write) => runAgent(turn, run, sandbox, write, tokens);
  const tester = { role: "tester", session: randomUUID(), prompt: testerPrompt(run) } as const;
  const writeTests = async (write: Write): Promise<string> => {
    await work(tester, write);
    return clone.fetchWork();
  };
  const tests = await steps.run(stepName(tester), writeTests, () => "done");
  const red = await gate("tests", tests);
  if (red.exitCode === 0) throw new Error("the gate is not red after the tester");

  const log = new ReviewLog(join(steps.folder, REVIEW_LOG), run.item.id, tokens);
  const implementer = { role: "implementer", session: randomUUID() } as const;
  const reviewer = { role: "reviewer", session: randomUUID() } as const;
  const implement = (entry: Entry, turn: Turn): Promise<Work> => {
    const step = async (write: Write): Promise<Work> => {
      const { answer: message, doubts } = await work(turn, write);
      const { tip, undone, left, why } = await undo(run, clone, sandbox, tests);
      entry.changes = { undone, left };
      if (undone.length > 0) write(`the implementer's changes to ${shortPathLine(undone)} were undone\n`);
      if (left.length > 0) {
        throw new Error(`the implementer's changes to ${shortPathLine(left)} could not be undone${why}`);
      }
      return { tip, commit: clone.fold(tip, message), message, doubts, undone };
    };
    return steps.run(stepName(turn), step, () => "done");
  };
  const review = (entry: Entry, turn: Turn, tip: string): Promise<Review> => {
    const putBack = () => putOn(tip, run, clone, sandbox, "the changes of the reviewer could not be undone");
    const step = async (write: Write): Promise<Review> => {
      const { answer: findings, doubts, resolved } = await work(turn, write).catch(async (error: unknown) => {
        // Why the reviewer failed is the reason of the stop, also when this fails too.
        await putBack().catch((second: unknown) => {
          const warning = `warning: ${masked(reason(second), tokens)}`;
          console.error(warning);
          write(`${warning}\n`);
        });
        throw error;
      });
      Object.assign(entry, { findings, doubts, resolved });
      await putBack();
      return { findings, doubts };
    };
    return steps.run(stepName(turn), step, ({ findings }) => (findings === "" ? "no findings" : "findings"));
  };

  let last = await log.record("First turn of the implementer", (entry) =>
    implement(entry, { ...implementer, prompt: implementerPrompt(run) }),
  );
  let lastReview = await log.record("Review", (entry) =>
    review(entry, { ...reviewer, prompt: reviewerPrompt(run, last) }, last.tip),
  );
  /** The work the last review read. */
  let reviewed = last;
  for (let round = 1; round <= REVIEW_ROUNDS && lastReview.findings !== ""; round++) {
    lastReview = await log.record(`Review round ${round}`, async (entry) => {
      entry.start = lastReview.findings;
      const toFix = findingsPrompt(run, lastReview.findings, last.undone);
      last = await implement(entry, { ...implementer, prompt: toFix, further: `review-${round}` });
      const toReview = reviewAgainPrompt(run, last, reviewed.tip);
      reviewed = last;
      return review(entry, { ...reviewer, prompt: toReview, further: `review-${round}` }, last.tip);
    });
  }
  let verdict = await log.record("Verdict after the review", async (entry) => {
    return (entry.verdict = await gate("final", last.tip));
  });
  for (let round = 1; round <= FIX_ROUNDS && verdict.exitCode !== 0; round++) {
    verdict = await log.record(`Fix round ${round}`, async (entry) => {
      entry.red = verdict;
      const prompt = fixPrompt(run, verdict, last.undone);
      last = await implement(entry, { ...implementer, prompt, further: `fix-${round}` });
      return (entry.verdict = await gate(`fix-${round}`, last.tip));
    });
  }
  requireGreen(verdict, "after two fix rounds");
  const { commit, message, doubts } = last;
  return { commit, message, ...lastReview, unreadDoubts: last === reviewed ? "" : doubts, red, green: verdict };
}

/** What a turn of the implementer came to. */
interface Work {
  /** Its last commit in the worktree, without the changes that were undone. */
  readonly tip: string;
  /** Tests and code as one commit on top of the base, with exactly the files of `tip`. */
  readonly commit: string;
  readonly message: string;
  readonly doubts: string;
  /** The paths whose change was undone. */
  readonly undone: readonly string[];
}

/** Puts branch and worktree on a commit, whatever was done there. Throws `what` with the reason when it cannot. */
async function putOn(
  commit: string,
  run: Run,
  clone: DeliveryClone,
  sandbox: Sandbox,
  what: string,
): Promise<void> {
  await reset(run, sandbox, commit).catch((error: unknown) => {
    throw new Error(`${what}: ${reason(error)}`);
  });
  const now = clone.fetchWork();
  if (now !== commit) throw new Error(`${what}: the branch ${run.branch} is at ${now} instead of ${commit}`);
}

interface Undo {
  /** The implementer's commit without the changes that were undone. */
  readonly tip: string;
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
  const tip = clone.fetchWork();
  const left = protectedChanges(run, clone, tests, tip);
  return { tip, undone: changed.filter((path) => !left.includes(path)), left, why };
}

function requireGreen({ exitCode, output }: GateResult, when: string): void {
  if (exitCode === 0) return;
  process.stderr.write(output);
  throw new Error(`the gate is red ${when} (exit code ${exitCode})`);
}
