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

/** Removes a folder that other runs or items may still use. */
export function removeIfEmpty(folder: string): void {
  if (existsSync(folder) && readdirSync(folder).length === 0) remove(folder);
}

/** The folders a relative path lies in, without the root. */
export function foldersOf(path: string): string[] {
  const folder = dirname(path);
  return folder === "." ? [] : [folder, ...foldersOf(folder)];
}
