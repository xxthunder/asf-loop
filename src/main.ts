#!/usr/bin/env node
import { checkBase } from "./base.ts";
import { sandboxProvider } from "./sandbox.ts";
import { type Run, start } from "./start.ts";

const EXIT_STOPPED = 1;
const EXIT_NOT_STARTED = 2;

process.exitCode = await main(process.argv.slice(2));

async function main(args: readonly string[]): Promise<number> {
  const [itemId, repoPath] = args;
  if (itemId === undefined || repoPath === undefined || args.length > 2) {
    console.error("usage: asf-loop <item-id> <path of its repository>");
    return EXIT_NOT_STARTED;
  }
  let run: Run;
  let provider;
  try {
    provider = sandboxProvider();
    run = start(itemId, repoPath);
  } catch (error) {
    console.error(`not started: ${reason(error)}`);
    return EXIT_NOT_STARTED;
  }
  console.error(`${run.item.id}: ${run.item.title}`);
  console.error(`gate: ${run.gate}, delivery: ${run.delivery}`);
  try {
    await checkBase(run, provider);
    console.error(`stopped: the gate is green on the base, but there are no agents yet to build ${run.item.id}`);
  } catch (error) {
    console.error(`stopped: ${reason(error)}`);
  }
  console.error(`branch ${run.branch} and worktree ${run.worktree} stay`);
  return EXIT_STOPPED;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
