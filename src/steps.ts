import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { quoted, reason } from "./exec.ts";
import { masked } from "./token.ts";

/** The folder for the logs of all runs, at the top of the author's checkout. */
const LOGS = ".asf-loop";
/** The lines of all steps, in the folder of a run. */
const RUN_LOG = "run.log";

/** What a step writes into its log, whole lines or parts of them. */
export type Write = (text: string) => void;

interface Step {
  /** What its first and its last line call it. */
  readonly label: string;
  /** Its log, open until it ends, or nothing when that failed. */
  readonly log: number | undefined;
  /** When it began, in milliseconds. */
  readonly began: number;
  /** The last line, as long as it is not complete: only in a whole line every token can be masked. */
  rest: string;
}

/**
 * The steps of a run: numbers them, says on the terminal when each one begins and ends, and keeps a log of each and
 * one of them all. One step runs at a time.
 */
export class Steps {
  readonly #tokens: Record<string, string>;
  #place: { readonly logs: string; readonly folder: string } | undefined;
  #count = 0;
  #running: Step | undefined;
  /** The log of the whole run, open until the command ends. */
  #runLog: number | undefined;
  #lastLog: string | undefined;
  #failed = false;
  #warned = false;

  constructor(tokens: Record<string, string>) {
    this.#tokens = tokens;
  }

  /** Says where the logs go. Creates nothing; the first step does, so that a refused run leaves nothing. */
  place(repo: string, itemId: string): void {
    const logs = join(repo, LOGS);
    const time = new Date().toISOString().replaceAll(/[:.]/g, "-");
    this.#place = { logs, folder: join(logs, itemId.toLowerCase(), time) };
  }

  /** The folder of the run. */
  get folder(): string {
    return this.#placed().folder;
  }

  /** The log of the last step that began. */
  get lastLog(): string | undefined {
    return this.#lastLog;
  }

  /** Whether that step failed or was interrupted. */
  get failed(): boolean {
    return this.#failed;
  }

  /** Carries out a step; `result` turns what it returns into the word for its end. */
  async run<T>(name: string, step: (write: Write) => Promise<T>, result: (value: T) => string): Promise<T> {
    const running = this.#begin(name);
    try {
      const value = await step((text) => this.#write(running, text));
      this.#end(result(value));
      return value;
    } catch (error) {
      this.#failed = true;
      this.#end("failed", reason(error).split("\n"));
      throw error;
    }
  }

  /** Ends the step that runs as interrupted. What it still does is not logged. */
  interrupt(): void {
    if (this.#running === undefined) return;
    this.#failed = true;
    this.#end("interrupted");
  }

  #placed(): { readonly logs: string; readonly folder: string } {
    if (this.#place === undefined) throw new Error("nothing says yet where the logs go");
    return this.#place;
  }

  #begin(name: string): Step {
    const { logs, folder } = this.#placed();
    if (this.#count === 0) {
      mkdirSync(folder, { recursive: true });
      const ignore = join(logs, ".gitignore");
      if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
      const runLog = join(folder, RUN_LOG);
      // Before the command is shown, because `tail` takes only a file that is there.
      this.#runLog = this.#tried(() => openSync(runLog, "a"));
      console.error(`logs: ${folder}`);
      console.error(`follow: tail -n +1 -f --pid=${process.pid} ${quoted(runLog)}`);
    }
    const number = ++this.#count;
    const path = join(folder, `${String(number).padStart(2, "0")}-${name}.log`);
    // Kept open, because a gate can print very many lines and each one is written as it comes.
    const log = this.#tried(() => openSync(path, "a"));
    const step = { label: `step ${number}, ${name}`, log, began: Date.now(), rest: "" };
    this.#running = step;
    this.#lastLog = path;
    this.#failed = false;
    this.#say(step, `${step.label}: begins`);
    return step;
  }

  /** Ends the step that runs, if it was not interrupted before; `why` are the last lines before its result. */
  #end(result: string, why: readonly string[] = []): void {
    const step = this.#running;
    if (step === undefined) return;
    this.#running = undefined;
    this.#append(step, [...(step.rest === "" ? [] : [step.rest]), ...why]);
    this.#say(step, `${step.label}: ${result} after ${Math.round((Date.now() - step.began) / 1000)} s`);
    const { log } = step;
    if (log !== undefined) this.#tried(() => closeSync(log));
  }

  #write(step: Step, text: string): void {
    // What a step left running can still say something after its end.
    if (step !== this.#running) return;
    const lines = (step.rest + text).split("\n");
    step.rest = lines.pop() ?? "";
    this.#append(step, lines);
  }

  /** A line for the log and the terminal. */
  #say(step: Step, line: string): void {
    this.#append(step, [line]);
    console.error(line);
  }

  /** All lines get into the logs here, and at once, so that the author can follow them and an interrupt loses none. */
  #append({ log }: Step, lines: readonly string[]): void {
    const time = new Date().toISOString();
    const text = lines.map((line) => `${time} ${masked(line, this.#tokens)}\n`).join("");
    for (const file of [log, this.#runLog]) {
      if (file !== undefined) this.#tried(() => appendFileSync(file, text));
    }
  }

  /** Does something with a log. A failure is worth a warning, not the result of the run. */
  #tried<T>(action: () => T): T | undefined {
    try {
      return action();
    } catch (error) {
      if (!this.#warned) console.error(`warning: a log is not complete: ${reason(error)}`);
      this.#warned = true;
      return undefined;
    }
  }
}
