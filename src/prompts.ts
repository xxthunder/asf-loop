import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "./gate.ts";
import type { Run } from "./start.ts";
import { quote, quotedEnd, shortPathList } from "./text.ts";

const PROMPTS = join(import.meta.dirname, "../prompts");

/**
 * What an agent is told in one turn. What an agent or a program said goes in as an argument: Sandcastle
 * runs commands in the prompt file, but not in those.
 */
export interface Prompt {
  readonly promptFile: string;
  readonly promptArgs: Record<string, string | number>;
}

/** The implementer's work as the reviewer gets it. */
export interface WorkToReview {
  /** Its last commit in the worktree. */
  readonly tip: string;
  readonly message: string;
  /** Empty when there are none. */
  readonly doubts: string;
}

export function testerPrompt(run: Run): Prompt {
  return firstPrompt("tester.md", run);
}

export function implementerPrompt(run: Run): Prompt {
  return firstPrompt("implementer.md", run);
}

export function reviewerPrompt(run: Run, work: WorkToReview): Prompt {
  return firstPrompt("reviewer.md", run, {
    ...workArgs(run, work),
    REPOSITORY_RUBRIC:
      run.rubricFile === undefined
        ? "The repository has no rubric of its own."
        : `The rubric of the repository: \`${run.rubricFile}\``,
    GENERAL_RUBRIC: run.generalRubric,
  });
}

/** For the implementer's work after a review round; `lastTip` is the commit the review before it read. */
export function reviewAgainPrompt(run: Run, work: WorkToReview, lastTip: string): Prompt {
  return {
    promptFile: join(PROMPTS, "review-again.md"),
    promptArgs: { ...workArgs(run, work), DIFF_SINCE: `git diff ${lastTip} ${work.tip}` },
  };
}

function workArgs(run: Run, { tip, message, doubts }: WorkToReview): Prompt["promptArgs"] {
  return {
    DIFF: `git diff ${run.base} ${tip}`,
    MESSAGE: quote(message),
    DOUBTS: doubts === "" ? "It reports no doubts." : quote(doubts),
  };
}

/** For what a review found and the paths whose change in the turn before was undone. */
export function findingsPrompt(run: Run, findings: string, undone: readonly string[]): Prompt {
  return {
    promptFile: join(PROMPTS, "findings.md"),
    promptArgs: { GATE: run.gate, FINDINGS: quote(findings), UNDONE: undoneText(undone) },
  };
}

/** For a red gate and the paths whose change in the turn before was undone. */
export function fixPrompt(run: Run, red: GateResult, undone: readonly string[]): Prompt {
  return {
    promptFile: join(PROMPTS, "fix.md"),
    promptArgs: {
      GATE: run.gate,
      EXIT_CODE: red.exitCode,
      OUTPUT: quotedEnd(red.output),
      UNDONE: undoneText(undone),
    },
  };
}

function undoneText(undone: readonly string[]): string {
  if (undone.length === 0) return "The script undid none of your changes.";
  return `After your last turn, the script undid your changes to these files:\n\n${shortPathList(undone)}`;
}

function firstPrompt(file: string, run: Run, more: Prompt["promptArgs"] = {}): Prompt {
  return {
    promptFile: join(PROMPTS, file),
    promptArgs: {
      ITEM_ID: run.item.id,
      ITEM_FILE: run.item.file,
      GATE: run.gate,
      RULES: readFileSync(join(PROMPTS, "rules.md"), "utf8").trim(),
      ...more,
    },
  };
}
