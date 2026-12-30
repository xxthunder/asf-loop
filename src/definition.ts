// What the script itself has to know about the definition of a dev container.
import { realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";

const FOLDER = ".devcontainer";
const FILES = [`${FOLDER}/devcontainer.json`, ".devcontainer.json"];

/** Where the definition of a dev container and what belongs to it can stand. */
export const DEFINITION_PLACES = [FOLDER, ".devcontainer.json"];

/** What the tool for dev containers says about a definition, as far as it is needed here. */
export interface Configuration {
  readonly mounts?: readonly unknown[];
  readonly privileged?: boolean;
  readonly capAdd?: readonly string[];
  readonly dockerComposeFile?: unknown;
  readonly runArgs?: readonly string[];
  readonly build?: { readonly dockerfile?: string; readonly context?: string; readonly options?: readonly string[] };
  /** Older forms of the two in `build`. */
  readonly dockerFile?: string;
  readonly context?: string;
  readonly workspaceFolder?: string;
  readonly workspaceMount?: string;
}

/**
 * Options of Docker and Podman that show a container more of this machine, or give it rights over it. Short ones
 * can stand together behind one dash, those without a value first.
 */
const SHOWS_MORE = [
  /^--privileged(?:=(?!false$)|$)/,
  /^-[ditPq]*v/,
  /^--(?:volume|volumes-from|mount|device|device-cgroup-rule|rootfs|init-path|pod|pod-id-file)(?:=|$)/,
  /^--(?:pid|ipc|env-file|env-host|use-api-socket|secret|ssh|build-context)(?:=|$)/,
  /^--net(?:work)?=(?:container|ns):/,
];

/** Capabilities with which root in a container gets at the files or the kernel of this machine. */
const REACHES_OUT = /^(?:CAP_)?(?:ALL|SYS_ADMIN|SYS_MODULE|SYS_RAWIO|DAC_READ_SEARCH|MKNOD|BPF)$/i;

/**
 * The definition among the files of a commit: the usual one, else the only one in a folder of its own. Throws when
 * there are several of those, because nobody is there to choose.
 */
export function findDefinition(files: readonly string[]): string | undefined {
  const usual = FILES.find((file) => files.includes(file));
  if (usual !== undefined) return usual;
  const named = files.filter((file) => /^\.devcontainer\/[^/]+\/devcontainer\.json$/.test(file));
  if (named.length > 1) {
    throw new Error(`the repository has several dev containers and no usual one: ${named.join(", ")}`);
  }
  return named[0];
}

/**
 * Throws when a container of this definition, a file in the worktree, could see the author's keys, or needs more
 * than one container.
 */
export function refuseWhatShowsMore(
  { mounts = [], privileged, capAdd = [], dockerComposeFile, runArgs = [], build, context }: Configuration,
  worktree: string,
  definition: string,
  workspaceMount?: string,
): void {
  const refuse = (what: string): never => {
    throw new Error(`the dev container ${what}, which a run does not allow`);
  };
  if (dockerComposeFile !== undefined) refuse("uses Docker Compose");
  if (privileged === true) refuse("asks to be privileged");
  if (mounts.length > 0) refuse(`asks for the mount ${JSON.stringify(mounts[0])}`);
  const capability = capAdd.find((name) => REACHES_OUT.test(name));
  if (capability !== undefined) refuse(`asks for the capability ${capability}`);
  for (const [where, words] of [["runArgs", runArgs], ["build.options", build?.options ?? []]] as const) {
    const options = withValues(words);
    const option = options.find((candidate) => {
      return SHOWS_MORE.some((pattern) => pattern.test(candidate)) || addsCapability(candidate);
    });
    if (option !== undefined) refuse(`asks in ${where} for ${option}`);
  }
  const folder = build?.context ?? context ?? ".";
  if (!isInside(resolve(worktree, dirname(definition), folder), worktree)) {
    refuse(`takes files from outside the repository into its image with build.context ${folder}`);
  }
  if (workspaceMount !== undefined && !isWorktree(workspaceMount, worktree)) {
    refuse("mounts something else than the repository with workspaceMount");
  }
}

/** The words with the value of an option that stands in a word of its own put behind a `=`. */
function withValues(words: readonly string[]): string[] {
  return words.map((word, index) => {
    return /^--(?:net|network|cap-add)$/.test(word) ? `${word}=${words[index + 1]}` : word;
  });
}

function addsCapability(option: string): boolean {
  const names = /^--cap-add=(.*)$/.exec(option)?.[1]?.split(",") ?? [];
  return names.some((name) => REACHES_OUT.test(name.trim()));
}

function isWorktree(mount: string, worktree: string): boolean {
  const source = /(?:^|,)(?:source|src)=([^,]+)/.exec(mount)?.[1];
  if (source === undefined || !/(?:^|,)type=bind(?:,|$)/.test(mount)) return false;
  return isInside(source, worktree) && isInside(worktree, source);
}

/** With links followed; a path that is not there is not inside. */
function isInside(path: string, folder: string): boolean {
  try {
    const way = relative(realpathSync(folder), realpathSync(path));
    return way !== ".." && !way.startsWith("../") && !isAbsolute(way);
  } catch {
    return false;
  }
}
