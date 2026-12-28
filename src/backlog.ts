import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { exec } from "./exec.ts";

/** The scripts of the plugin, from a copy no agent works in. */
export const SCRIPTS = join(
  import.meta.dirname,
  "../vendor/xxthunder-agentic-skills/plugins/xxthunder-dev-skills/scripts",
);

export const BACKLOG = "docs/backlog";

export interface Item {
  readonly id: string;
  /** Its path in the repository. */
  readonly file: string;
  readonly status: string;
  readonly title: string;
}

/** An item the loop can build, as the checkout has it; throws the reason for any other. */
export function readItem(checkout: string, id: string): Item {
  if (!/^[a-z]+-\d{3}[a-z]?$/i.test(id)) throw new Error(`${JSON.stringify(id)} is not an item ID`);
  const [line = ""] = backlog(checkout, "show", id).split("\n");
  const [found = id, status = "", , title = ""] = line.split("\t");
  if (isEpic(checkout, found)) throw new Error(`${found} is an epic; name one of its substories`);
  if (status !== "Open" && status !== "In Progress") {
    throw new Error(`${found} is ${status}, neither Open nor In Progress`);
  }
  return { id: found, file: `${BACKLOG}/${found.toLowerCase()}.md`, status, title };
}

/** Read from the file names, because `backlog.py show` does not tell an epic. */
function isEpic(checkout: string, id: string): boolean {
  const substory = new RegExp(`^${id}[a-z]\\.md$`, "i");
  return /\d$/.test(id) && readdirSync(join(checkout, BACKLOG)).some((file) => substory.test(file));
}

/** Sets an item to In Progress in the checkout, and with it an epic that is still Open. */
export function startItem(checkout: string, id: string): void {
  backlog(checkout, "set-status", id, "In Progress");
}

function backlog(checkout: string, ...args: string[]): string {
  if (!existsSync(SCRIPTS)) throw new Error("asf-loop is not set up: run `git submodule update --init` in its checkout");
  // From its own directory, so that no uv settings of the target repository apply.
  return exec("uv", ["run", join(SCRIPTS, "backlog.py"), "--dir", join(checkout, BACKLOG), ...args], SCRIPTS);
}
