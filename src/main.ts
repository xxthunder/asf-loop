#!/usr/bin/env node
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SandboxProvider } from "@ai-hero/sandcastle";
import { build } from "./build.ts";
import { DeliveryClone } from "./clone.ts";
import { evidence } from "./evidence.ts";
import { reason } from "./exec.ts";
import { remove, removeIfEmpty } from "./files.ts";
import { deliver } from "./pull-request.ts";
import { REVIEW_LOG } from "./review-log.ts";
import { sandboxProvider } from "./sandbox.ts";
import { type Run, start } from "./start.ts";
import { masked, readTokens } from "./token.ts";

const EXIT_DELIVERED = 0;
const EXIT_STOPPED = 1;
const EXIT_NOT_STARTED = 2;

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
  let run: Run;
  let provider;
  let tokens: Record<string, string>;
  try {
    provider = sandboxProvider();
    // Before the start, so that a run without a token changes nothing.
    tokens = readTokens();
    run = start(itemId, repoPath);
  } catch (error) {
    console.error(`not started: ${reason(error)}`);
    return EXIT_NOT_STARTED;
  }
  console.error(`${run.item.id}: ${run.item.title}`);
  console.error(`gate: ${run.gate}, delivery: ${run.delivery}`);
  const folder = join(`${run.worktree}.runs`, new Date().toISOString().replaceAll(/[:.]/g, "-"));
  let exitCode = EXIT_STOPPED;
  try {
    const url = await buildAndDeliver(run, provider, tokens, folder);
    process.stdout.write(`${url}\n`);
    exitCode = EXIT_DELIVERED;
  } catch (error) {
    // A reason can quote what an agent wrote or printed.
    console.error(`stopped: ${masked(reason(error), tokens)}`);
  }
  if (existsSync(join(folder, "tester.log"))) {
    console.error(`logs: ${folder}`);
    const reviewLog = join(folder, REVIEW_LOG);
    if (existsSync(reviewLog)) console.error(`review log: ${reviewLog}`);
  } else {
    remove(folder);
    removeIfEmpty(dirname(folder));
  }
  console.error(`branch ${run.branch} and worktree ${run.worktree} stay`);
  return exitCode;
}

/** Returns the link to the result. The folder keeps the logs, and after a refused delivery what is left to deliver. */
async function buildAndDeliver(
  run: Run,
  provider: SandboxProvider,
  tokens: Record<string, string>,
  folder: string,
): Promise<string> {
  const cloneDir = join(folder, "clone");
  const bodyFile = join(folder, "body.md");
  let built;
  try {
    const clone = new DeliveryClone(run, cloneDir);
    built = await build(run, clone, folder, provider, tokens);
    writeFileSync(bodyFile, evidence(run, built, clone));
  } catch (error) {
    remove(cloneDir);
    throw error;
  }
  const url = deliver(run, cloneDir, built.commit, bodyFile);
  remove(cloneDir);
  remove(bodyFile);
  return url;
}
