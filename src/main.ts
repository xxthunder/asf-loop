#!/usr/bin/env node
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Sandbox } from "@ai-hero/sandcastle";
import { maskLog } from "./agent.ts";
import { build } from "./build.ts";
import { DeliveryClone } from "./clone.ts";
import { evidence } from "./evidence.ts";
import { reason } from "./exec.ts";
import { remove, removeIfEmpty } from "./files.ts";
import { deliver } from "./pull-request.ts";
import { REVIEW_LOG } from "./review-log.ts";
import { networkSettings } from "./network.ts";
import { type Run, start, type Started } from "./start.ts";
import { masked, readTokens } from "./token.ts";

const EXIT_DELIVERED = 0;
const EXIT_STOPPED = 1;
const EXIT_NOT_STARTED = 2;

/** The delivery clone, in the folder of the run. */
const CLONE = "clone";

// Standard output is for the link to the result alone, and Sandcastle announces each agent there.
console.log = console.error;
// At once, because without the sandbox an agent that hangs would keep this process waiting for it.
process.exit(await main(process.argv.slice(2)));

async function main(args: readonly string[]): Promise<number> {
  const [itemId, repoPath] = args;
  if (itemId === undefined || repoPath === undefined || args.length > 2) {
    console.error("usage: asf-loop <item-id> <path of its repository>");
    return EXIT_NOT_STARTED;
  }
  const interrupt = new AbortController();
  let interrupted = (): void => interrupt.abort(new Error("it was interrupted"));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => interrupted());
  let started: Started;
  let tokens: Record<string, string>;
  try {
    // Before the start, so that a run without a token or with refused settings changes nothing.
    networkSettings();
    tokens = readTokens();
    started = await start(itemId, repoPath, interrupt.signal);
  } catch (error) {
    console.error(`not started: ${reason(error)}`);
    return EXIT_NOT_STARTED;
  }
  const { run, sandbox } = started;
  console.error(`${run.item.id}: ${run.item.title}`);
  console.error(`gate: ${run.gate}, delivery: ${run.delivery}`);
  const folder = join(`${run.worktree}.runs`, new Date().toISOString().replaceAll(/[:.]/g, "-"));
  const stay = `branch ${run.branch} and worktree ${run.worktree} stay`;
  interrupted = () => {
    console.error("stopped: the run was interrupted");
    remove(join(folder, CLONE));
    const logs = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".log")) : [];
    for (const log of logs) maskLog(join(folder, log), tokens);
    sayWhatStays(folder, stay);
    // This ends the sandbox too.
    process.exit(EXIT_STOPPED);
  };
  let exitCode = EXIT_STOPPED;
  try {
    // An interrupt during the last step of the start, which could not be given up any more.
    interrupt.signal.throwIfAborted();
    const url = await buildAndDeliver(run, sandbox, tokens, folder);
    process.stdout.write(`${url}\n`);
    exitCode = EXIT_DELIVERED;
  } catch (error) {
    // A reason can quote what an agent wrote or printed.
    console.error(`stopped: ${masked(reason(error), tokens)}`);
  }
  sayWhatStays(folder, stay);
  return exitCode;
}

function sayWhatStays(folder: string, stay: string): void {
  if (existsSync(join(folder, "tester.log"))) {
    console.error(`logs: ${folder}`);
    const reviewLog = join(folder, REVIEW_LOG);
    if (existsSync(reviewLog)) console.error(`review log: ${reviewLog}`);
  } else {
    remove(folder);
    removeIfEmpty(dirname(folder));
  }
  console.error(stay);
}

/** Returns the link to the result. The folder keeps the logs, and after a refused delivery what is left to deliver. */
async function buildAndDeliver(
  run: Run,
  sandbox: Sandbox,
  tokens: Record<string, string>,
  folder: string,
): Promise<string> {
  const cloneDir = join(folder, CLONE);
  const bodyFile = join(folder, "body.md");
  let built;
  try {
    const clone = new DeliveryClone(run, cloneDir);
    built = await build(run, clone, folder, sandbox, tokens);
    writeFileSync(bodyFile, evidence(run, built, clone));
  } catch (error) {
    remove(cloneDir);
    throw error;
  } finally {
    // Before the delivery, so that nothing an agent left can go on meanwhile.
    await sandbox.close();
  }
  const url = deliver(run, cloneDir, built.commit, bodyFile);
  remove(cloneDir);
  remove(bodyFile);
  return url;
}
