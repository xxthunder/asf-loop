import type { Sandbox } from "@ai-hero/sandcastle";
import { findDefinition, type Entry } from "./definition.ts";
import { openDevContainer, type Programs } from "./dev-container.ts";
import { isSwitchedOff, openSandbox, sandboxProvider } from "./sandbox.ts";
import type { Write } from "./steps.ts";

export interface Opened {
  readonly sandbox: Sandbox;
  /** The files that say what the dev container is; none where the repository has no dev container. */
  readonly containerFiles: readonly string[];
}

/**
 * Chooses the sandbox of a repository by the entries of the commit in `checkout`: its dev container, or Bubblewrap
 * where it has none. Throws at once where there can be none; the checkout need not be there before the returned
 * function opens the sandbox, which writes down which one it is.
 */
export function chooseSandbox(
  checkout: string,
  entries: readonly Entry[],
  programs: () => Programs,
  signal: AbortSignal,
): (write: Write) => Promise<Opened> {
  const definition = isSwitchedOff() ? undefined : findDefinition(entries);
  if (definition === undefined) {
    const provider = sandboxProvider();
    return async (write) => {
      write(`sandbox: ${isSwitchedOff() ? "none" : "Bubblewrap"}\n`);
      return { sandbox: await openSandbox(checkout, provider), containerFiles: [] };
    };
  }
  const shown = programs();
  return async (write) => {
    write(`sandbox: the dev container of ${definition}\n`);
    const { sandbox, files: containerFiles } = await openDevContainer(checkout, definition, shown, signal);
    return { sandbox, containerFiles };
  };
}
