import type { Sandbox } from "@ai-hero/sandcastle";
import { findDefinition, type Entry } from "./definition.ts";
import { openDevContainer, type Programs } from "./dev-container.ts";
import { isSwitchedOff, openSandbox, sandboxProvider } from "./sandbox.ts";

export interface Opened {
  readonly sandbox: Sandbox;
  /** The files that say what the dev container is; none where the repository has no dev container. */
  readonly containerFiles: readonly string[];
}

/**
 * Chooses the sandbox of a repository by the entries of the commit in `checkout`: its dev container, or Bubblewrap
 * where it has none. Throws at once where there can be none; the checkout need not be there before the returned
 * function opens the sandbox.
 */
export function chooseSandbox(
  checkout: string,
  entries: readonly Entry[],
  programs: () => Programs,
  signal: AbortSignal,
): () => Promise<Opened> {
  const definition = isSwitchedOff() ? undefined : findDefinition(entries);
  if (definition === undefined) {
    const provider = sandboxProvider();
    return async () => ({ sandbox: await openSandbox(checkout, provider), containerFiles: [] });
  }
  const shown = programs();
  return async () => {
    console.error(`creating the dev container of ${definition}`);
    const began = Date.now();
    const { sandbox, files: containerFiles } = await openDevContainer(checkout, definition, shown, signal);
    console.error(`the dev container is ready after ${Math.round((Date.now() - began) / 1000)} s`);
    return { sandbox, containerFiles };
  };
}
