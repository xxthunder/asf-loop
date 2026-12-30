import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

const RULE_FILES = ["AGENTS.md", "CLAUDE.md"];
const GATE_SCRIPT = "scripts/gate";
/** The files that can hold the rubric where no line names one, the one that counts first. */
const RUBRICS = ["docs/rubric.md", "CONTRIBUTING.md"];
const PULL_REQUEST = "pull-request";
const FAST_FORWARD = "fast-forward";

/** What the functions below read in a checkout. */
export const RULE_PATHS = [...RULE_FILES, GATE_SCRIPT, ...RUBRICS];

/** The command of the gate: the one the repository names, else its executable `scripts/gate`. */
export function readGate(checkout: string): string {
  const named = declared(checkout, "Closed loop", "Gate");
  if (named !== undefined) return named;
  if (isExecutable(join(checkout, GATE_SCRIPT))) return GATE_SCRIPT;
  throw new Error(
    "the repository names no gate: it needs a line \"- **Gate**: `<command>`\" in the section " +
      `"Closed loop" of its AGENTS.md, or an executable ${GATE_SCRIPT}`,
  );
}

/**
 * The path of the repository's own rubric: the file the repository names, else the first of the usual ones
 * that is there; undefined without any. `bring` puts a file the repository names into the checkout.
 */
export function readRubric(checkout: string, bring: (path: string) => void): string | undefined {
  const named = declared(checkout, "Closed loop", "Rubric");
  if (named !== undefined) bring(named);
  if (named === undefined) return RUBRICS.find((path) => isFileIn(checkout, path));
  if (isFileIn(checkout, named)) return named;
  throw new Error(`the repository names ${JSON.stringify(named)} as its rubric, which is no file in it`);
}

/** The way a change lands: the one the repository names, else a pull request. */
export function readDelivery(checkout: string): typeof PULL_REQUEST {
  const delivery = declared(checkout, "Integration", "Delivery") ?? PULL_REQUEST;
  if (delivery === PULL_REQUEST) return delivery;
  if (delivery === FAST_FORWARD) throw new Error(`the delivery ${FAST_FORWARD} is not supported yet`);
  throw new Error(`unknown delivery ${JSON.stringify(delivery)}; known are ${PULL_REQUEST} and ${FAST_FORWARD}`);
}

/** The first text in backticks on the line `- **<key>**:` of a section; undefined without such a line. */
function declared(checkout: string, section: string, key: string): string | undefined {
  const file = RULE_FILES.find((name) => existsSync(join(checkout, name)));
  if (file === undefined) return undefined;
  const start = `- **${key}**:`;
  const line = sectionLines(readFileSync(join(checkout, file), "utf8"), section).find((l) => l.startsWith(start));
  if (line === undefined) return undefined;
  const value = /`([^`]+)`/.exec(line.slice(start.length))?.[1]?.trim();
  if (!value) throw new Error(`the line ${key} in the section "${section}" of ${file} has no value in backticks`);
  return value;
}

/** The lines under a heading, up to the next one of the same or a higher level. Code blocks do not count. */
function sectionLines(text: string, section: string): string[] {
  const lines: string[] = [];
  let level = 0;
  let inCode = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    if (inCode) continue;
    const heading = /^(#+)\s+(.*?)\s*$/.exec(line);
    if (heading?.[1] !== undefined && (level === 0 || heading[1].length <= level)) {
      if (level > 0) break;
      if (heading[2] === section) level = heading[1].length;
    } else if (level > 0) {
      lines.push(line);
    }
  }
  return lines;
}

/** Whether a path from the root of the checkout is a file or a link to one. One that starts with `..` is not. */
function isFileIn(checkout: string, path: string): boolean {
  if (posix.normalize(path).startsWith("../")) return false;
  return statSync(join(checkout, path), { throwIfNoEntry: false })?.isFile() ?? false;
}

function isExecutable(path: string): boolean {
  const file = statSync(path, { throwIfNoEntry: false });
  return file !== undefined && file.isFile() && (file.mode & 0o111) !== 0;
}
