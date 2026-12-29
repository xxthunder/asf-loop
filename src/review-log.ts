import { appendFileSync, existsSync } from "node:fs";
import { reason } from "./exec.ts";
import type { GateResult } from "./gate.ts";
import { pathList, quote, quotedEnd } from "./text.ts";
import { masked } from "./token.ts";

/** The name of the review log in the folder of a run. */
export const REVIEW_LOG = "review-log.md";

/** What came of one step of a run. A part that is missing does not belong to the step. */
export interface Entry {
  readonly title: string;
  /** The red gate a fix round is for. */
  red?: GateResult;
  /** The findings a review round is for. */
  start?: string;
  /** The implementer's changes to protected files. */
  changes?: {
    readonly undone: readonly string[];
    /** Those that could not be undone. */
    readonly left: readonly string[];
  };
  /** How the reviewer says findings of the round were resolved; empty when it names none as resolved. */
  resolved?: string;
  /** What the reviewer found, in a review round what is left; empty when there is nothing. */
  findings?: string;
  /** The doubts the reviewer leaves; empty when there are none. */
  doubts?: string;
  /** The gate's verdict at the end of the step. */
  verdict?: GateResult;
  /** Why the run stopped in this step. */
  stopped?: string;
}

/** What happened to the implementer's work in a run, for the author. The first entry creates the file. */
export class ReviewLog {
  readonly #file: string;
  readonly #itemId: string;
  readonly #tokens: Record<string, string>;

  constructor(file: string, itemId: string, tokens: Record<string, string>) {
    this.#file = file;
    this.#itemId = itemId;
    this.#tokens = tokens;
  }

  /** Carries out a step, which fills in its entry, and writes the entry down, also when the step throws. */
  async record<T>(title: string, step: (entry: Entry) => Promise<T>): Promise<T> {
    const entry: Entry = { title };
    try {
      return await step(entry);
    } catch (error) {
      entry.stopped = reason(error);
      throw error;
    } finally {
      this.#append(entry);
    }
  }

  #append({ title, red, start, changes, resolved, findings, doubts, verdict, stopped }: Entry): void {
    const parts = [
      ...(existsSync(this.#file) ? [] : [`# Review log of ${this.#itemId}`]),
      `## ${title}`,
      ...(red === undefined ? [] : [`The gate was red before (exit code ${red.exitCode}):`, quotedEnd(red.output)]),
      ...(start === undefined ? [] : ["The round is for these findings:", quote(start)]),
      ...(changes === undefined ? [] : changesText(changes)),
      ...(findings === undefined ? [] : start === undefined ? foundText(findings) : leftText(findings, resolved)),
      ...(doubts ? ["The doubts the reviewer leaves:", quote(doubts)] : []),
      ...(verdict === undefined ? [] : [verdictText(verdict)]),
      ...(stopped === undefined ? [] : ["The run stopped here:", quote(stopped)]),
    ];
    appendFileSync(this.#file, masked(`${parts.join("\n\n")}\n\n`, this.#tokens));
  }
}

function changesText({ undone, left }: NonNullable<Entry["changes"]>): string[] {
  if (undone.length + left.length === 0) return ["Nothing was undone."];
  return [
    ...(undone.length === 0 ? [] : ["The script undid the implementer's changes to:", pathList(undone)]),
    ...(left.length === 0 ? [] : ["The script could not undo the implementer's changes to:", pathList(left)]),
  ];
}

function foundText(findings: string): string[] {
  return findings === "" ? ["The reviewer found nothing."] : ["The reviewer found:", quote(findings)];
}

function leftText(findings: string, resolved = ""): string[] {
  return [
    ...(resolved === ""
      ? ["The reviewer names no finding as resolved."]
      : ["How the findings were resolved, as the reviewer says:", quote(resolved)]),
    ...(findings === ""
      ? ["The reviewer has no finding any more."]
      : ["The findings after the round:", quote(findings)]),
  ];
}

function verdictText({ exitCode }: GateResult): string {
  return `The gate was ${exitCode === 0 ? "green" : "red"} (exit code ${exitCode}).`;
}
