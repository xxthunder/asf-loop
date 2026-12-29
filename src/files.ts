import { existsSync, readdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { reason } from "./exec.ts";

/** Clears up as far as it can: what cannot be removed is worth a warning, not the result of the run. */
export function remove(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    console.error(`warning: ${path} cannot be removed: ${reason(error)}`);
  }
}

/** Throws when a path in a submodule of this repository is missing. */
export function requireSubmodule(path: string): void {
  if (!existsSync(path)) throw new Error("asf-loop is not set up: run `git submodule update --init` in its checkout");
}

/** Removes a folder that other runs or items may still use. */
export function removeIfEmpty(folder: string): void {
  if (existsSync(folder) && readdirSync(folder).length === 0) remove(folder);
}

/** The folders a relative path lies in, without the root. */
export function foldersOf(path: string): string[] {
  const folder = dirname(path);
  return folder === "." ? [] : [folder, ...foldersOf(folder)];
}
