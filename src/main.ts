#!/usr/bin/env node
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Sandbox } from "@ai-hero/sandcastle";
import { build } from "./build.ts";
import { DeliveryClone } from "./clone.ts";
import { evidence } from "./evidence.ts";
import { reason } from "./exec.ts";
import { remove } from "./files.ts";
import { deliver } from "./pull-request.ts";
import { REVIEW_LOG } from "./review-log.ts";
import { networkSettings } from "./network.ts";
import { type Run, start, type Started } from "./start.ts";
import { Steps, type Write } from "./steps.ts";
import { masked, readTokens } from "./token.ts";

const EXIT_DELIVERED = 0;
const EXIT_STOPPED = 1;
const EXIT_NOT_STARTED = 2;

const SIGNALS: readonly (string | symbol)[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/** The delivery clone, in the folder of the run. */
const CLONE = "clone";
/** The text of the pull request, next to the clone. */
const BODY = "body.md";

// Sandcastle announces each agent there, with a log that is none. Standard output is for the link to the result.
console.log = () => {};
// At once, because without the sandbox an agent that hangs would keep this process waiting for it.
process.exit(await main(process.argv.slice(2)));

async function main(args: readonly string[]): Promise<number> {
  const [itemId, repoPath] = args;
  if (itemId === undefined || repoPath === undefined || args.length > 2) {
    console.error("usage: asf-loop <item-id> <path of its repository>");
    return EXIT_NOT_STARTED;
  }
  const interrupt = new AbortController();
  let steps: Steps | undefined;
  let interrupted = (): void => {
    steps?.interrupt();
    interrupt.abort(new Error("it was interrupted"));
  };
  for (const signal of SIGNALS) process.on(signal, () => interrupted());
  // Sandcastle listens too while it has something open, and ends the process at once: a start could take nothing
  // back then. It adds its listeners whenever it opens the first thing, so each one goes as it comes. What it cleans
  // up when the process exits stays.
  process.on("newListener", (event, listener) => {
    if (SIGNALS.includes(event)) queueMicrotask(() => process.off(event, listener));
  });
  let started: Started;
  let tokens: Record<string, string> = {};
  try {
    // Before the start, so that a run without a token or with refused settings changes nothing.
    networkSettings();
    tokens = readTokens();
    steps = new Steps(tokens);
    started = await start(itemId, repoPath, steps, interrupt.signal);
  } catch (error) {
    // A reason can quote a command of the dev container.
    console.error(`not started: ${masked(reason(error), tokens)}`);
    if (steps?.failed) sayLastLog(steps);
    return EXIT_NOT_STARTED;
  }
  const { run, sandbox } = started;
  console.error(`${run.item.id}: ${run.item.title}`);
  console.error(`gate: ${run.gate}, delivery: ${run.delivery}`);
  const running = steps;
  const stay = `branch ${run.branch} and worktree ${run.worktree} stay`;
  interrupted = () => {
    running.interrupt();
    console.error("stopped: the run was interrupted");
    sayLastLog(running);
    for (const name of [CLONE, BODY]) remove(join(running.folder, name));
    sayWhatStays(running.folder, stay);
    // This ends the sandbox too.
    process.exit(EXIT_STOPPED);
  };
  let exitCode = EXIT_STOPPED;
  try {
    // An interrupt during the last part of the start, which could not be given up any more.
    interrupt.signal.throwIfAborted();
    const url = await buildAndDeliver(run, sandbox, tokens, running);
    process.stdout.write(`${url}\n`);
    exitCode = EXIT_DELIVERED;
  } catch (error) {
    // A reason can quote what an agent wrote or printed.
    console.error(`stopped: ${masked(reason(error), tokens)}`);
    sayLastLog(running);
  }
  sayWhatStays(running.folder, stay);
  return exitCode;
}

/** The log of the step the run ended in. */
function sayLastLog({ lastLog }: Steps): void {
  console.error(`log: ${lastLog}`);
}

function sayWhatStays(folder: string, stay: string): void {
  console.error(`logs: ${folder}`);
  const reviewLog = join(folder, REVIEW_LOG);
  if (existsSync(reviewLog)) console.error(`review log: ${reviewLog}`);
  console.error(stay);
}

/** Returns the link to the result. The folder keeps the logs, and after a refused delivery what is left to deliver. */
async function buildAndDeliver(
  run: Run,
  sandbox: Sandbox,
  tokens: Record<string, string>,
  steps: Steps,
): Promise<string> {
  const cloneDir = join(steps.folder, CLONE);
  const bodyFile = join(steps.folder, BODY);
  let built;
  try {
    const clone = new DeliveryClone(run, cloneDir);
    built = await build(run, clone, steps, sandbox, tokens);
    writeFileSync(bodyFile, evidence(run, built, clone));
  } catch (error) {
    remove(cloneDir);
    throw error;
  } finally {
    // Before the delivery, so that nothing an agent left can go on meanwhile.
    await sandbox.close();
  }
  const { commit } = built;
  const send = async (write: Write): Promise<string> => deliver(run, cloneDir, commit, bodyFile, write);
  const url = await steps.run("delivery", send, () => "delivered");
  remove(cloneDir);
  remove(bodyFile);
  return url;
}
