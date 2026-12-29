import { posix } from "node:path";
import type { DeliveryClone } from "./clone.ts";
import { git } from "./exec.ts";
import { foldersOf } from "./files.ts";
import type { Run } from "./start.ts";

/** The files the CI systems read that the command knows. A name that ends in `/` is a folder. */
export const CI_FILES = [
  ".github/workflows/",
  ".gitea/workflows/",
  ".forgejo/workflows/",
  "Jenkinsfile",
  "pypeline.yaml",
];

/**
 * The paths to restore from the tester's commit `tests`, because the implementer's commit `work`
 * changes what is not the implementer's: a file the tester changed, one the gate command names, or a
 * CI file. A rename counts as one change, so both of its sides are in the list. Read in the delivery
 * clone, where no agent can influence the answer.
 */
export function protectedChanges(run: Run, clone: DeliveryClone, tests: string, work: string): string[] {
  const fromTester = paths(git(clone.dir, "diff", "--name-only", "--no-renames", "-z", run.base, tests));
  const inGate = new Set(gateWords(run.gate));
  const gateFiles = paths(git(clone.dir, "ls-tree", "-r", "--name-only", "-z", tests)).filter((path) =>
    inGate.has(path),
  );
  const kept = new Set([...fromTester, ...gateFiles]);
  const changes = readChanges(git(clone.dir, "diff", "--name-status", "-z", "--find-renames", tests, work));
  return withCollisions(
    changes.filter((change) => change.some((path) => kept.has(path) || isCiFile(path))),
    changes,
  );
}

/** The words of the command without quotes and shell operators, as paths from the root of the repository. */
function gateWords(gate: string): string[] {
  return gate.split(/[\s"'`;&|()<>]+/).map((word) => posix.normalize(word));
}

function isCiFile(path: string): boolean {
  // With the slash, a file or link in the place of the folder counts too.
  return CI_FILES.some((name) => (name.endsWith("/") ? `${path}/`.startsWith(name) : path === name));
}

/**
 * The paths of the changes to undo, and of each change that goes with them because there cannot be a file
 * and a folder at the same path. Such a change can stand in the way of yet another one.
 */
function withCollisions(toUndo: readonly string[][], changes: readonly string[][]): string[] {
  const files = new Set(toUndo.flat());
  const folders = new Set([...files].flatMap(foldersOf));
  const grown = changes.filter((change) =>
    change.some((path) => files.has(path) || folders.has(path) || foldersOf(path).some((folder) => files.has(folder))),
  );
  return grown.length === toUndo.length ? [...files].sort() : withCollisions(grown, changes);
}

/** The paths of each change: two for a rename, else one. */
function readChanges(nameStatus: string): string[][] {
  const fields = paths(nameStatus);
  const changes: string[][] = [];
  while (fields.length > 0) {
    const [status = ""] = fields.splice(0, 1);
    changes.push(fields.splice(0, status.startsWith("R") ? 2 : 1));
  }
  return changes;
}

/** The fields of what git prints with `-z`, which ends each one with a NUL and quotes nothing. */
function paths(output: string): string[] {
  return output.split("\0").slice(0, -1);
}
