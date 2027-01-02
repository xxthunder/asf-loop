import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import {
  type BindMountCreateOptions,
  createBindMountSandboxProvider,
  type ExecResult,
  type Sandbox,
} from "@ai-hero/sandcastle";
import { type Configuration, refuseWhatShowsMore } from "./definition.ts";
import { quoted, reason } from "./exec.ts";
import { CERTIFICATE_PATHS, hasLocalProxy, networkSettings } from "./network.ts";
import { openSandbox } from "./sandbox.ts";
import { withoutSecrets } from "./secrets.ts";
import type { Write } from "./steps.ts";

/** The official tool for dev containers. It reads the definition; nothing here interprets more of it than it must. */
const TOOL = createRequire(import.meta.url).resolve("@devcontainers/cli/devcontainer.js");
/** Where the container shows what the script adds, away from everything an image or a definition uses. */
const ADDED = "/opt/asf-loop";
/** Set for a command and all it starts, to find what it leaves running. */
const MARK = "ASF_LOOP_COMMAND";
/** The variables of a shell that say something about that shell alone. */
const OF_THE_SHELL = ["_", "PWD", "OLDPWD", "SHLVL"];

/** How long the tool may say nothing, on a machine under load too, and how often it is tried. */
const SILENCE_MS = 60_000;
const SILENT_TRIES = 3;
/** What the tool says right before it pulls an image to read it. */
const PULLS_NEXT = "Error fetching image details: ";

/** How often the container is asked for and removed until it is gone: Podman can fail on a machine under load. */
const REMOVE_TRIES = 60;

/** How often it is tried to give files back, and how long one try may take: it goes through whole folders. */
const GIVE_BACK_TRIES = 3;
const GIVE_BACK_SECONDS = 120;
/** Says in the run's temporary folder how it is done, as functions for the remover; there before a container is. */
const GIVE_BACK = "give-back";

/**
 * Takes over the run's temporary folder and its container: when standard input ends, however the command
 * ended, both go. The tool can still be creating the container then, so it is ended first. Once nothing can write
 * any more, the files of other users are given back, with the image the container had. It prints the folders in
 * which some are left.
 */
const REMOVER = `
engine=$1 label=$2 folder=$3
while read -r line; do tool=$line; done
remove() {
  found=$("$engine" ps --all --quiet --filter "label=$label") || return 1
  test -n "$found" || return 0
  seen=$("$engine" container inspect --format '{{.Image}}' $found | head -n 1)
  image=\${seen:-$image}
  "$engine" rm --force --volumes $found
  return 1
}
remove_all() {
  for i in $(seq ${REMOVE_TRIES}); do
    remove && return
    test "$i" -le 2 || sleep 1
  done
  return 1
}
image=
left() { :; }
{
if test "\${tool:-0}" -gt 0; then
  kill -s TERM -- "-$tool"
  for i in 1 2 3 4 5 6 7 8 9 10; do kill -s 0 -- "-$tool" || break; remove; sleep 0.3; done
  kill -s KILL -- "-$tool"
  sleep 1
fi 2> /dev/null
remove_all
result=$?
test ! -e "$folder/${GIVE_BACK}" || . "$folder/${GIVE_BACK}"
for try in $(seq ${GIVE_BACK_TRIES}); do
  test "$result" -eq 0 && test -n "$(left)" || break
  give_back
  # The container that gives back has the label too, and goes on when its time is over.
  remove_all
  result=$?
done
left=$(left)
rm -rf -- "$folder"
} > /dev/null
printf '%s' "$left"
exit $result`;

/** Runs a command, ends what it left running, and says last with which exit code it ended. */
const COMMAND = `
${MARK}=$1 sh -c "$2"
status=$?
for i in 1 2 3 4 5 6 7 8 9 10; do
  left=$(grep -lF "${MARK}=$1" /proc/[0-9]*/environ 2> /dev/null | cut -d / -f 3)
  test -n "$left" || break
  kill -9 $left 2> /dev/null
done
printf '\\n%s %s\\n' "$1" "$status" >&2
exit "$status"`;

/** Ends a command and all it started. */
const END = `kill -9 $(grep -lF "${MARK}=$1" /proc/[0-9]*/environ 2> /dev/null | cut -d / -f 3)`;

/** A program of this machine that the container shows, read-only, first on PATH. */
export type Programs = Readonly<Record<string, string>>;

export interface DevContainer {
  readonly sandbox: Sandbox;
  /** The files of the repository that say what the container is, as far as the definition names them. */
  readonly files: readonly string[];
}

/** The tool ended with an error. */
export class ToolError extends Error {
  /** What it said, which can hold a token. */
  readonly said: string;

  constructor(why: string, said: string) {
    super(`the dev container cannot be created: ${why}`);
    this.said = said;
  }
}

/** The path of a program on PATH, with links followed. */
export function findProgram(name: string): string {
  const folders = (process.env["PATH"] ?? "").split(":");
  const path = folders.map((folder) => join(folder, name)).find((file) => existsSync(file));
  if (path === undefined) throw new Error(`${name} is not on PATH`);
  return realpathSync(path);
}

/**
 * Creates a container of its own from a definition, on a worktree that has the commit to read it from. Throws
 * when the definition could show the container the author's keys, and when the container cannot be created or
 * cannot do the work; there is no container then. Closing the sandbox removes it, and so does the end of this
 * process, whatever ends it. What the tool says is written down as it comes, and what the commands of the
 * definition print is in it.
 */
export async function openDevContainer(
  worktree: string,
  definition: string,
  programs: Programs,
  signal: AbortSignal,
  write: Write,
): Promise<DevContainer> {
  const engine = findEngine();
  const network = networkSettings();
  const label = `asf-loop.run=${randomUUID()}`;
  const folder = mkdtempSync(join(tmpdir(), "asf-loop-"));
  const remover = startRemover(engine, label, folder);
  let sandbox: Sandbox | undefined;
  try {
    const where = ["--workspace-folder", worktree, "--config", join(worktree, definition), "--id-label", label];
    const read = async (...args: string[]): Promise<Record<string, Configuration>> => {
      const all = ["read-configuration", ...where, "--docker-path", engine, ...args];
      return JSON.parse(await runWithoutSilence(all, signal, write));
    };

    // First the definition alone, because the tool cannot merge every one that has to be refused.
    const { configuration = {}, workspace = {} } = await read();
    refuseWhatShowsMore(configuration, worktree, definition, workspace.workspaceMount);
    // What the image and the features ask for on top.
    const { mergedConfiguration = {} } = await read("--include-merged-configuration");
    refuseWhatShowsMore(mergedConfiguration, worktree, definition);

    const root = targetOf(workspace.workspaceMount) ?? workspace.workspaceFolder ?? "";
    let given: BindMountCreateOptions | undefined;
    let container: Container | undefined;
    const provider = createBindMountSandboxProvider({
      name: "dev container",
      // Sandcastle gives a provider two minutes, too little for a build. So it only learns here where the
      // worktree will be, and the container follows below.
      create: async (options) => {
        given = options;
        const run: Container["run"] = (command, how) => {
          if (container === undefined) throw new Error("the dev container is not there yet");
          return container.run(command, how);
        };
        const unused = (): never => {
          throw new Error("no file is copied into the dev container or out of it");
        };
        return { worktreePath: root, exec: run, copyFileIn: unused, copyFileOut: unused, close: remover.remove };
      },
    });
    sandbox = await openSandbox(worktree, provider);
    if (given === undefined) throw new Error("Sandcastle did not ask for the sandbox");

    remover.givesBack(given);
    const certificates = copyCertificates(network, join(folder, "certificates"));
    const engineFile = join(folder, "engine");
    writeFileSync(
      engineFile,
      engineScript(engine, {
        mounts: [
          ...gitMounts(given, root),
          ...Object.entries(programs).map(([name, path]) => added(path, `${ADDED}/bin/${name}`)),
          ...certificates.mounts,
        ],
        env: certificates.env,
        hostNetwork: hasLocalProxy(network.env),
      }),
      { mode: 0o755 },
    );
    const up = ["up", ...where, "--docker-path", engineFile, "--skip-post-attach"];
    const { containerId, remoteUser } = JSON.parse(await runWithoutSilence(up, signal, write, remover));
    remover.created();
    // The variables as the definition wants them, asked for before an agent can change anything the tool reads.
    const inside = ["--docker-path", engine, "--container-id", containerId];
    const env = await runTool(["exec", ...where, ...inside, "cat", "/proc/self/environ"], signal, write);
    const defined = variables(env);
    container = new Container(engine, containerId, remoteUser, root, {
      ...defined,
      ...trustEveryRepository(defined),
      ...given.env,
      // Claude Code refuses to work without questions as root, unless this says that it is in a sandbox.
      ...(remoteUser === "root" ? { IS_SANDBOX: "1" } : {}),
    });
    await requireProgram(container, "git", "git");
    if (programs["claude"] !== undefined) {
      await requireProgram(container, "claude", "the Claude Code of this machine");
    }
    signal.throwIfAborted();
    return { sandbox, files: definitionFiles(worktree, definition, configuration) };
  } catch (error) {
    // Sandcastle has files of its own to remove, but what counts is that the container is gone.
    await sandbox?.close();
    await remover.remove();
    signal.throwIfAborted();
    throw error;
  }
}

/** Git refuses a repository of another user, and with Docker the worktree can belong to one. */
function trustEveryRepository(env: Readonly<Record<string, string>>): Record<string, string> {
  const count = Number(env["GIT_CONFIG_COUNT"] ?? 0);
  return {
    GIT_CONFIG_COUNT: String(count + 1),
    [`GIT_CONFIG_KEY_${count}`]: "safe.directory",
    [`GIT_CONFIG_VALUE_${count}`]: "*",
  };
}

/** Docker or Podman; the tool takes `docker` too, which can stand for Podman. */
function findEngine(): string {
  const found = ["docker", "podman"].find((name) => spawnSync(name, ["info"]).status === 0);
  if (found === undefined) throw new Error("the repository has a dev container, which needs Docker or Podman");
  return found;
}

interface Remover {
  /** The tool creates the container, in a process group with this number. */
  readonly creating: (group: number) => void;
  readonly created: () => void;
  /** After the container is gone, the author gets what it left of another user in what it could write to. */
  readonly givesBack: (given: BindMountCreateOptions) => void;
  readonly remove: () => Promise<void>;
}

function startRemover(engine: string, label: string, folder: string): Remover {
  const child = spawn("sh", ["-c", REMOVER, "sh", engine, label, folder], {
    // A process group of its own, so that an interrupt in the terminal does not end it.
    detached: true,
    // The folder the command was started in can go away, and Podman does not work in one that is gone.
    cwd: "/",
    stdio: ["pipe", "pipe", "ignore"],
  });
  let left = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (left += chunk));
  const ended = new Promise<number | null>((resolve) => child.once("close", resolve).once("error", () => resolve(1)));
  child.stdin.on("error", () => {});
  let removed: Promise<void> | undefined;
  const remove = async (): Promise<void> => {
    child.stdin.end();
    if ((await ended) !== 0) {
      console.error(`warning: the dev container may be left; find it with \`${engine} ps --all --filter label=${label}\``);
    }
    if (left !== "") console.error(`warning: files of another user are left in ${left.replaceAll("\n", ", ")}`);
  };
  return {
    creating: (group) => child.stdin.write(`${group}\n`),
    created: () => child.stdin.write("0\n"),
    givesBack: (given) => {
      const script = join(folder, GIVE_BACK);
      writeFileSync(script, giveBackScript(engine, label, given, script));
    },
    remove: () => (removed ??= remove()),
  };
}

/**
 * What root in a container of Docker creates belongs to root on this machine too, and the author could neither
 * change nor remove it. Only a container has the rights to change that, so a short one does it, from the image of the
 * first one: that one is there, but need not have more than a shell, `stat` and `chown`. The image is not trusted, so
 * the folders have the same mounts in them as in the first one: read-only where that one could only read, and
 * writable above that, because a folder that is no mount could be renamed with all that is protected in it. It shows a
 * file of the author, whose owner as seen inside is the right one with rootless Docker or Podman too. The group
 * stays, because a repository can be shared by one.
 *
 * The file is this script itself. It is written before the container is created, so what changed after it is of
 * this run, and older files of others are no reason to start.
 */
function giveBackScript(engine: string, label: string, { mounts }: BindMountCreateOptions, script: string): string {
  const writable = mounts.filter(({ readonly }) => readonly !== true).map(({ hostPath }) => hostPath);
  const isInside = (path: string): boolean => writable.some((folder) => path.startsWith(`${folder}/`));
  const folders = writable.filter((folder) => !isInside(folder));
  const shown = new Map<string, Mount>();
  for (const { hostPath, sandboxPath, readonly = false } of mounts) {
    // Both paths, because for some files Sandcastle shows a copy of its own from elsewhere.
    for (const path of [hostPath, sandboxPath]) {
      if (folders.includes(path) || isInside(path)) shown.set(path, { source: path, target: path, readonly });
    }
  }
  // The outer ones first.
  const inOrder = [...shown.values()].sort((one, other) => one.target.length - other.target.length);

  const author = `${ADDED}/author`;
  const container = [
    ...["--rm", "--label", label, "--pull", "never", "--network", "none", "--user", "0", "--entrypoint", "sh"],
    // As the tool does it for Podman: SELinux would hide the folders otherwise.
    ...["--security-opt", "label=disable"],
    ...["--mount", mountValue(added(script, author))],
  ];
  // Never what a link points to: what wrote the files is not trusted.
  const chown = 'owner=$(stat -c %u "$1") || exit 2; shift; chown -R -h "$owner" "$@"';
  const show = (mount: Mount): string => {
    const check = mount.readonly ? "is_protected" : "is_there";
    return `  ! ${check} ${quoted(mount.source)} || set -- "$@" --mount ${quoted(mountValue(mount))}`;
  };
  const words = (all: readonly string[]): string => all.map(quoted).join(" ");
  const changed = `-cnewer ${quoted(script)}`;
  const ofOthers = `! -user ${process.getuid?.()}`;
  return `# A folder that cannot be looked into can hide files of others, until the container has gone through it.
closed='-o -type d ( ! -readable -o ! -executable )'
left() {
  for path in ${words(folders)}; do
    found=$(find "$path" ${changed} \\( ${ofOthers} $closed \\) -print -quit)
    test -z "$found" || printf '%s\\n' "$path"
  done
}
# What is gone cannot be shown, and a link that the first container has put there could lead anywhere.
is_there() {
  test -e "$1" && test ! -L "$1"
}
# What the first container has put there it could write to, and a file of root has to be given back.
is_protected() {
  is_there "$1" && test -z "$(find "$1" -maxdepth 0 ${changed} ${ofOthers})"
}
give_back() {
  set --
${inOrder.map(show).join("\n")}
  timeout -s KILL ${GIVE_BACK_SECONDS} ${engine} run ${words(container)} "$@" "$image" \\
    -c ${words([chown, "sh", author, ...folders])}
  # With 1 it has gone through everything and could not change what it can only read.
  test $? -gt 1 || closed=
}
`;
}

/**
 * Runs the tool to its end, and starts it again when it is silent. It first downloads a list from containers.dev, and
 * asks the registry of each feature, without a time limit, so a proxy that holds this up once would hold up the
 * run for ever. Creating, only the silence at the start counts, because a build can be silent for long, and
 * until then the tool has created nothing. Reading, any minute of silence counts: the tool says a line for each
 * feature before it asks the registry. That ends when the tool cannot read the image at its registry: it then pulls
 * the image and keeps that output to itself, and a limit would end a pull that goes on. The remover is for creating:
 * it ends the tool when the run ends.
 */
async function runWithoutSilence(
  args: readonly string[],
  signal: AbortSignal,
  write: Write,
  remover?: Remover,
): Promise<string> {
  for (let tries = 1; ; tries++) {
    const silence = new AbortController();
    let timer = setTimeout(() => silence.abort(), SILENCE_MS);
    // Output can still arrive after the try is over; it must not arm the timer again.
    let over = false;
    let group: number | undefined;
    try {
      return await runTool(args, AbortSignal.any([signal, silence.signal]), write, {
        // Without a remover the tool is ended by runTool, whatever ends it.
        started: remover && ((pid) => remover.creating((group = pid))),
        said: (text) => {
          if (over) return;
          if (remover === undefined) {
            clearTimeout(timer);
            if (!text.includes(PULLS_NEXT)) timer = setTimeout(() => silence.abort(), SILENCE_MS);
          } else if (text.trimEnd().includes("\n")) clearTimeout(timer);
        },
      });
    } catch (error) {
      if (signal.aborted || !silence.signal.aborted) throw error;
      if (group !== undefined) process.kill(-group, "SIGKILL");
      const given = `try ${tries} of ${SILENT_TRIES} is given up`;
      write(`the tool for dev containers said nothing for ${SILENCE_MS / 1000} s: ${given}\n`);
      if (tries === SILENT_TRIES) {
        throw new Error(
          "the tool for dev containers does not go on: " +
            "does the proxy let it reach containers.dev and the registries of the features?",
        );
      }
    } finally {
      over = true;
      clearTimeout(timer);
    }
  }
}

interface Progress {
  /** Gets the number of the process group, whose end is up to the caller then. */
  readonly started?: (group: number) => void;
  /** Gets everything the tool has said so far, each time it says more. */
  readonly said?: (text: string) => void;
}

/**
 * Runs the tool in a process group of its own and returns what it printed for programs. That is not written down: it
 * can hold the variables of the container.
 */
async function runTool(
  args: readonly string[],
  signal: AbortSignal,
  write: Write,
  { started, said: heard }: Progress = {},
): Promise<string> {
  signal.throwIfAborted();
  const child = spawn(process.execPath, [TOOL, ...args], {
    detached: true,
    // The definition can take over any variable by its name.
    env: withoutSecrets(process.env),
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (child.pid !== undefined) started?.(child.pid);
  let stdout = "";
  let said = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    said += chunk;
    write(chunk);
    heard?.(said);
  });
  // Not `close`: what the tool started can hold its output open.
  const exited = once(child, "exit", { signal }).catch((error: unknown) => {
    if (child.pid !== undefined && started === undefined) process.kill(-child.pid, "SIGKILL");
    signal.throwIfAborted();
    throw error;
  });
  const [exitCode] = await exited;
  await new Promise((resolve) => setImmediate(resolve));
  if (exitCode === 0) return stdout;
  throw new ToolError(toolReason(stdout) ?? `exit code ${exitCode}`, said);
}

function toolReason(stdout: string): string | undefined {
  try {
    return JSON.parse(stdout).message;
  } catch {
    return undefined;
  }
}

interface Mount {
  readonly source: string;
  readonly target: string;
  readonly readonly: boolean;
  /** Whether it can be gone before the container is there. */
  readonly optional?: boolean;
}

function added(source: string, target: string): Mount {
  return { source, target, readonly: true };
}

/**
 * The git directory of the worktree, with what Sandcastle protects in it. Sandcastle takes for granted that the
 * worktree has its own place inside; here it is where the definition says, and the tool mounts it there.
 */
function gitMounts({ mounts, worktreePath }: BindMountCreateOptions, root: string): Mount[] {
  const assumed = mounts.find(({ hostPath }) => hostPath === worktreePath)?.sandboxPath ?? "";
  return mounts.flatMap(({ hostPath, sandboxPath, readonly = false, optional = false }) => {
    if (sandboxPath === assumed) return [];
    // Sandcastle's copy of git's note where the worktree is.
    if (basename(sandboxPath) === "gitdir" && readFileSync(hostPath, "utf8") === `${assumed}/.git\n`) {
      writeFileSync(hostPath, `${root}/.git\n`);
    }
    const target = sandboxPath.startsWith(`${assumed}/`) ? root + sandboxPath.slice(assumed.length) : sandboxPath;
    return [{ source: hostPath, target, readonly, optional }];
  });
}

/** Copies, because a folder of certificates can consist of links that lead nowhere in the container. */
function copyCertificates(
  { env, files }: ReturnType<typeof networkSettings>,
  folder: string,
): { env: Record<string, string>; mounts: Mount[] } {
  if (files.length === 0) return { env, mounts: [] };
  mkdirSync(folder);
  files.forEach((file, index) => copyResolved(file, join(folder, String(index))));
  const inside = Object.entries(env).map(([name, value]) => {
    return [name, CERTIFICATE_PATHS.includes(name) ? `${ADDED}/certificates/${files.indexOf(value)}` : value];
  });
  return { env: Object.fromEntries(inside), mounts: [added(folder, `${ADDED}/certificates`)] };
}

/** Copies what links lead to in place of the links, and leaves out one that leads nowhere. */
function copyResolved(source: string, target: string, seen: readonly string[] = []): void {
  if (!existsSync(source)) return;
  const real = realpathSync(source);
  if (!statSync(real).isDirectory()) return copyFileSync(real, target);
  if (seen.includes(real)) return;
  mkdirSync(target);
  for (const name of readdirSync(real)) copyResolved(join(real, name), join(target, name), [...seen, real]);
}

interface Additions {
  readonly mounts: readonly Mount[];
  readonly env: Readonly<Record<string, string>>;
  /** Whether the container shares the network of this machine, unless the definition names another one. */
  readonly hostNetwork: boolean;
}

/**
 * The program the tool takes for Docker or Podman: it adds what a run needs when an image is built and when the
 * container is started. It leaves out the name and the published ports of the definition, which only one container
 * on a machine can have.
 */
function engineScript(engine: string, { mounts, env, hostNetwork }: Additions): string {
  const variables = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  const proxies = variables.filter((variable) => /^[^=]*_proxy=/i.test(variable));
  const build = [...(hostNetwork ? ["--network=host"] : []), ...proxies.flatMap((proxy) => ["--build-arg", proxy])];
  const mount = (shown: Mount): string => {
    const condition = shown.optional ? `test ! -e ${quoted(shown.source)} || ` : "";
    return `${condition}set -- --mount ${quoted(mountValue(shown))} "$@"`;
  };
  return `#!/bin/sh
case "$1 $2" in
  'buildx build') shift 2; exec ${engine} buildx build ${build.map(quoted).join(" ")} "$@" ;;
  'build '*) shift; exec ${engine} build ${build.map(quoted).join(" ")} "$@" ;;
  'run '*) shift ;;
  *) exec ${engine} "$@" ;;
esac
network=${hostNetwork ? "--network=host" : ""}
skip=
for argument; do
  shift
  if test -n "$skip"; then skip=; continue; fi
  case "$argument" in
    --name | -p | --publish) skip=1; continue ;;
    --name=* | -p?* | --publish=* | -P | --publish-all) continue ;;
    --network | --network=* | --net | --net=*) network= ;;
  esac
  set -- "$@" "$argument"
done
${mounts.map(mount).join("\n")}
exec ${engine} run $network ${variables.map((variable) => `--env ${quoted(variable)}`).join(" ")} "$@"
`;
}

/** As the value of `--mount`, which is a line of CSV. */
function mountValue({ source, target, readonly }: Mount): string {
  const fields = ["type=bind", `source=${source}`, `target=${target}`, ...(readonly ? ["readonly"] : [])];
  return fields.map((field) => (/[",]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field)).join(",");
}

function targetOf(workspaceMount: string | undefined): string | undefined {
  return /(?:^|,)(?:target|destination|dst)=([^,]+)/.exec(workspaceMount ?? "")?.[1];
}

/** What stands in the `environ` of a process, without what only its shell set. */
function variables(environ: string): Record<string, string> {
  const entries = environ.split("\0").filter((entry) => entry.includes("="));
  const all = entries.map((entry) => [entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1)] as const);
  return Object.fromEntries(all.filter(([name]) => !OF_THE_SHELL.includes(name)));
}

function definitionFiles(worktree: string, definition: string, { build, dockerFile }: Configuration): string[] {
  const image = build?.dockerfile ?? dockerFile;
  const file = image && relative(worktree, resolve(worktree, dirname(definition), image));
  return [...new Set([definition, ...(file && !file.startsWith("..") ? [file] : [])])];
}

async function requireProgram(container: Container, program: string, what: string): Promise<void> {
  const { exitCode, stderr } = await container.run(`${program} --version`);
  if (exitCode !== 0) throw new Error(`${what} does not start in the dev container: ${stderr.trim()}`);
}

interface How {
  readonly onLine?: (line: string) => void;
  readonly cwd?: string;
  readonly sudo?: boolean;
  readonly stdin?: string;
  readonly signal?: AbortSignal;
}

/** The running container of a run. */
class Container {
  readonly #engine: string;
  readonly #id: string;
  readonly #user: string;
  readonly #root: string;
  readonly #env: readonly string[];

  constructor(engine: string, id: string, user: string, root: string, env: Readonly<Record<string, string>>) {
    this.#engine = engine;
    this.#id = id;
    this.#user = user;
    this.#root = root;
    const all = { ...env, PATH: posix.join(ADDED, "bin") + (env["PATH"] ? `:${env["PATH"]}` : "") };
    this.#env = Object.entries(all).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
  }

  /** Runs a command to its end. What it leaves running is ended with it, as in the Bubblewrap sandbox. */
  async run(command: string, { onLine, cwd, sudo, stdin, signal }: How = {}): Promise<ExecResult> {
    signal?.throwIfAborted();
    const mark = randomUUID();
    const user = sudo === true ? "root" : this.#user;
    const place = ["--user", user, "--workdir", cwd ?? this.#root, ...this.#env];
    const child = spawn(this.#engine, ["exec", "--interactive", ...place, this.#id, "sh", "-c", COMMAND, "sh", mark, command]);
    let stdout = "";
    let stderr = "";
    let rest = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      if (onLine === undefined) return;
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      lines.forEach((line) => onLine(line));
    });
    // A command that does not read all of it closes the pipe.
    child.stdin.on("error", () => {});
    child.stdin.end(stdin ?? "");
    const closed = new Promise<number | null>((resolve, reject) => {
      child.once("close", resolve).once("error", reject);
    });
    const end = (): void => void this.#end(mark, user, closed, () => child.kill("SIGKILL"));
    signal?.addEventListener("abort", end, { once: true });
    const exitCode = await closed.finally(() => signal?.removeEventListener("abort", end));
    signal?.throwIfAborted();
    if (rest !== "") onLine?.(rest);
    // Docker and Podman use exit codes of their own, also 0 when the container ends meanwhile, and what runs in
    // the container could write this line. So both have to say how the command ended.
    const said = new RegExp(`\\n${mark} (\\d+)\\n$`).exec(stderr);
    if (said === null || Number(said[1]) !== exitCode) {
      throw new Error(`the dev container did not run a command to its end: ${stderr.trim()}`);
    }
    return { stdout, stderr: stderr.slice(0, said.index), exitCode };
  }

  /** Again and again, because the command can be about to start something. */
  async #end(mark: string, user: string, closed: Promise<unknown>, giveUp: () => void): Promise<void> {
    let ended = false;
    void closed.catch(() => {}).then(() => (ended = true));
    for (let tries = 0; tries < 20 && !ended; tries++) {
      const killer = spawn(this.#engine, ["exec", "--user", user, this.#id, "sh", "-c", END, "sh", mark], { stdio: "ignore" });
      await once(killer, "close").catch((error: unknown) => console.error(`warning: ${reason(error)}`));
    }
    if (!ended) giveUp();
  }
}
