import type { Sandbox } from "@ai-hero/sandcastle";
import { findDefinition, type Entry } from "./definition.ts";
import { openDevContainer, type Programs } from "./dev-container.ts";
import { quoted } from "./exec.ts";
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
 * function opens the sandbox, which writes down which one it is and how it is created.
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
    const { sandbox, files: containerFiles } = await openDevContainer(checkout, definition, shown, signal, write);
    return { sandbox, containerFiles };
  };
}

/**
 * Throws when the sandbox shows the folder of the run: an agent could read or change the logs there. A folder on PATH or
 * one that the author's settings name can hold the checkout. Without a sandbox there is nothing to ask.
 */
export async function refuseShownLogs(sandbox: Sandbox, folder: string, signal: AbortSignal): Promise<void> {
  if (isSwitchedOff()) return;
  // In words, because Bubblewrap that cannot start has the exit code of a test that fails.
  const look = `if test -e ${quoted(folder)}; then echo shown; else echo hidden; fi`;
  const { exitCode, stdout, stderr } = await sandbox.exec(look, { signal });
  // Ctrl+C in a terminal ends the question too, and its failure would hide that.
  signal.throwIfAborted();
  const answer = stdout.trim();
  if (answer === "shown") {
    throw new Error(
      `the sandbox shows ${folder}, where an agent could read the logs: take the checkout and the folders above it ` +
        "off PATH, or move the checkout out of what the sandbox shows",
    );
  }
  if (exitCode !== 0 || answer !== "hidden") {
    const why = stderr.trim() || `exit code ${exitCode}`;
    throw new Error(`it cannot be found out whether the sandbox shows the logs: ${why}`);
  }
}
