import { appendFileSync, existsSync } from "node:fs";
import type { GateResult } from "./gate.ts";
import { pathList, quote, quotedEnd } from "./text.ts";
import { masked } from "./token.ts";

/** The name of the review log in the folder of a run. */
export const REVIEW_LOG = "review-log.md";

/** What came of one turn of the implementer. */
export interface Entry {
  readonly title: string;
  /** The red gate a fix round is for. */
  readonly red?: GateResult | undefined;
  /** The paths whose change was undone. */
  undone: readonly string[];
  /** The paths whose change could not be undone. */
  left: readonly string[];
  /** The gate's verdict, or why the run stopped before there was one. */
  verdict: GateResult | string;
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

  append({ title, red, undone, left, verdict }: Entry): void {
    const parts = [
      ...(existsSync(this.#file) ? [] : [`# Review log of ${this.#itemId}`]),
      `## ${title}`,
      ...(red === undefined ? [] : [`The gate was red before (exit code ${red.exitCode}):`, quotedEnd(red.output)]),
      ...(undone.length === 0 ? [] : ["The script undid the implementer's changes to:", pathList(undone)]),
      ...(left.length === 0 ? [] : ["The script could not undo the implementer's changes to:", pathList(left)]),
      ...(undone.length + left.length === 0 ? ["Nothing was undone."] : []),
      verdictText(verdict),
    ];
    appendFileSync(this.#file, masked(`${parts.join("\n\n")}\n\n`, this.#tokens));
  }
}

function verdictText(verdict: GateResult | string): string {
  if (typeof verdict === "string") return `The run stopped before the gate gave a verdict:\n\n${quote(verdict)}`;
  const { exitCode } = verdict;
  return `The gate was ${exitCode === 0 ? "green" : "red"} (exit code ${exitCode}).`;
}
