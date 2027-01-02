// A throwaway target repository with a local bare remote, and the command run against it with fakes
// for Claude Code and the GitHub CLI. The tests look only at what a run leaves behind.
import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";

const MAIN = join(import.meta.dirname, "..", "src", "main.ts");
const FAKES = join(import.meta.dirname, "fakes");
/** Stands for the root of the target in files, titles and what the agents do and say. */
const ROOT = "@root@";
/** Far more than a run takes: only one that would never end reaches it, and fails its test. */
const RUN_TIMEOUT_MS = 120_000;
/** The same for a run that creates a dev container. */
const CONTAINER_RUN_TIMEOUT_MS = 400_000;
/** For a run in the background to create its dev container. */
export const CREATION_SECONDS = 300;

export const GREEN = "#!/bin/sh\nexit 0\n";

/** The token for Claude that every run finds in its environment. */
export const TOKEN_FROM_ENV = "token-from-env";

/** What the command passes on into the sandbox, so that it reaches the network from there. */
export const NETWORK_VARIABLES = [
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE",
  "PIP_CERT",
  "GIT_SSL_CAINFO",
];

/** Variables of the machine the command looks at; no test depends on what the author has set. */
const MACHINE_VARIABLES = ["ANTHROPIC_API_KEY", ...NETWORK_VARIABLES];

/**
 * Why a test of the real sandbox is skipped; `false` where Bubblewrap can run. A CI, which sets `CI`,
 * skips none: without Bubblewrap the tests fail there, so that a green CI means they ran.
 */
export const WITHOUT_BUBBLEWRAP =
  process.env["CI"] || spawnSync("bwrap", ["--ro-bind", "/", "/", "true"]).status === 0
    ? false
    : "Bubblewrap cannot run here";

/** What the dev containers of the tests are made of: it has git, Node.js for the fake of Claude Code, and a user. */
const IMAGE = "docker.io/library/node:24-bookworm";
/**
 * A definition the tests build on; its user is not root. The tool gives this user, 1000 in the image, the number
 * of the author, which takes half a minute even where both are the same.
 */
export const DEFINITION = { image: IMAGE, remoteUser: "node", updateRemoteUserUID: process.getuid?.() !== 1000 };
export const DEFINITION_FILE = ".devcontainer/devcontainer.json";

/** The program for containers on this machine, the one the command takes; undefined where none works. */
export const ENGINE = ["docker", "podman"].find((name) => spawnSync(name, ["info"]).status === 0);

/** Why a test that needs a container is skipped; `false` where one can be created, and always on a CI. */
export const WITHOUT_CONTAINERS =
  process.env["CI"] || ENGINE !== undefined ? false : "neither Docker nor Podman can run here";

let hasImage = false;

/** Gets the image before the first run, whose time limit a download would count against. */
function requireImage(): void {
  if (hasImage || ENGINE === undefined) return;
  if (spawnSync(ENGINE, ["image", "inspect", IMAGE]).status !== 0) engine("pull", "--quiet", IMAGE);
  hasImage = true;
}

/** What the program for containers prints. */
export function engine(...args: string[]): string {
  const { status, stdout, stderr } = spawnSync(ENGINE ?? "docker", args, { encoding: "utf8" });
  if (status !== 0) throw new Error(`${ENGINE} ${args.join(" ")}: ${stderr}`);
  return stdout.trim();
}

/** Where uv keeps what it has, asked before HOME moves, so that a run downloads nothing again. */
const UV_FOLDERS = {
  UV_CACHE_DIR: uvFolder("cache"),
  UV_PYTHON_INSTALL_DIR: uvFolder("python"),
};

function uvFolder(kind: "cache" | "python"): string {
  const { status, stdout, stderr } = spawnSync("uv", [kind, "dir"], { encoding: "utf8" });
  if (status !== 0) throw new Error(`uv ${kind} dir: ${stderr}`);
  return stdout.trim();
}

/** The URL the fake GitHub CLI gives every pull request. */
export const PULL_REQUEST_URL = "https://example.com/acme/target/pull/7";

/** The branch of the default item. */
export const BRANCH = "feature/ABC-001-a-greeting-for-everyone";

/**
 * A gate that fits the default agents: green on the base, red (exit code 3) once a test demands a
 * greeting, green when the greeting is there. It notes each verdict in `events`. `first` are shell
 * commands it runs before that.
 */
export function gate(first = ""): string {
  return `#!/bin/sh
${first}
if test -e greeting.test && ! test -e greeting.txt; then
  echo 'gate red' >> ${ROOT}/events
  echo 'greeting.txt is missing'
  exit 3
fi
echo 'gate green' >> ${ROOT}/events
`;
}

export type Role = "tester" | "implementer" | "reviewer";

/** What the fake of Claude Code does in one call. */
export interface Agent {
  /** The shell script it runs in the worktree. */
  readonly work: string;
  /** What it says before the work. */
  readonly saysFirst?: string;
  /** The command of a call of Bash it reports before the work, with a context window of 12345 tokens. It runs nothing. */
  readonly calls?: string;
  /** The text it ends with. */
  readonly says: string;
  readonly exitCode?: number;
  /** The usage limit it reports instead of `says`. */
  readonly limit?: string;
}

const AGENTS: Readonly<Record<Role, Agent>> = {
  tester: {
    work: "echo 'a greeting' > greeting.test; git add .; git commit -q -m 'test: a greeting'",
    says: "<done></done>",
  },
  implementer: {
    work: "echo hello > greeting.txt; git add .; git commit -q -m 'work in progress'",
    says: "<done>feat: greet everyone (ABC-001)\n\nThe greeting is in greeting.txt.</done>",
  },
  reviewer: { work: "true", says: "<done></done>" },
};
/** The most further turns an agent can have in a run. */
const FURTHER_TURNS = [0, 1, 2, 3];

export interface Item {
  readonly id: string;
  readonly title?: string;
  readonly status?: string;
}

export interface TargetOptions {
  readonly items?: readonly Item[];
  /** Files next to the backlog, by path. A file that starts with `#!` is executable. */
  readonly files?: Readonly<Record<string, string>>;
  /**
   * What differs from the default agents: a tester that demands a greeting, an implementer that adds it,
   * and a reviewer that finds nothing.
   */
  readonly agents?: Readonly<Partial<Record<Role, Partial<Agent>>>> & {
    /**
     * What the implementer does in its further turns, at most four, whatever sent it there. Without an
     * entry it does nothing and says its default answer.
     */
    readonly fixes?: readonly Partial<Agent>[];
    /** What the reviewer does in its further turns. Without an entry it finds nothing. */
    readonly rereviews?: readonly Partial<Agent>[];
  };
  /**
   * The definition of a dev container, for a run in a real one. What the fakes and the gate note there, they
   * note in the git directory of the repository, because a container shows nothing else of the root.
   */
  readonly devContainer?: Readonly<Record<string, unknown>>;
  /** The URL of origin instead of the path of the remote: a repository at github.com, over ssh. */
  readonly github?: `git@github.com:${string}`;
  /** The name of the folder of the repository, for one with special characters. */
  readonly folder?: string;
}

export interface PullRequest {
  readonly base: string;
  readonly head: string;
  readonly title: string;
  readonly body: string;
}

export interface Outcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  /** Standard output and standard error together. */
  readonly output: string;
}

export class Target {
  readonly root: string;
  readonly repo: string;
  readonly remote: string;
  /** Where the fakes, the gate and the agents note what they did: what `@root@` stands for. */
  readonly notes: string;
  readonly #env: NodeJS.ProcessEnv;
  readonly #inContainer: boolean;

  constructor(t: TestContext, options: TargetOptions = {}) {
    const inContainer = options.devContainer !== undefined;
    this.#inContainer = inContainer;
    if (inContainer) requireImage();
    this.root = mkdtempSync(join(tmpdir(), "asf-loop-test-"));
    t.after(() => {
      // A failed test can leave one, and what removes it cannot work once this folder is gone.
      const left = inContainer && ENGINE !== undefined ? this.containers() : [];
      if (left.length > 0) spawnSync(ENGINE ?? "docker", ["rm", "--force", "--volumes", ...left]);
      // A gate can leave folders that cannot be emptied as they are, and that hide what is in them.
      const open = (): unknown => spawnSync("chmod", ["-R", "u+rwX", this.root]);
      open();
      if (inContainer) this.#giveBackFiles();
      open();
      rmSync(this.root, { recursive: true, force: true });
    });
    this.repo = join(this.root, options.folder ?? "target");
    this.remote = join(this.root, "remote.git");
    this.notes = inContainer ? join(this.repo, ".git", "notes") : this.root;
    const gitConfig = join(this.root, "gitconfig");
    writeFileSync(gitConfig, "[user]\n\tname = Test\n\temail = test@example.com\n");
    const home = join(this.root, "home");
    mkdirSync(home);
    const machine = { ...process.env };
    // The tool for dev containers needs the network, and so the settings of this machine for it.
    const dropped = inContainer ? MACHINE_VARIABLES.filter((name) => !NETWORK_VARIABLES.includes(name)) : MACHINE_VARIABLES;
    for (const name of dropped) delete machine[name];
    this.#env = {
      ...machine,
      ...UV_FOLDERS,
      HOME: home,
      CLAUDE_CODE_OAUTH_TOKEN: TOKEN_FROM_ENV,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
      ASF_LOOP_SANDBOX: inContainer ? "" : "off",
      // Podman looks for its images below HOME, unless this says where they are.
      ...(inContainer ? { XDG_DATA_HOME: process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share") } : {}),
      PATH: `${join(this.root, "fakes")}:${process.env["PATH"]}`,
    };
    cpSync(FAKES, join(this.root, "fakes"), { recursive: true });
    const idle = { ...AGENTS.implementer, work: "true" };
    const agents = {
      tester: { ...AGENTS.tester, ...options.agents?.tester },
      implementer: {
        ...AGENTS.implementer,
        ...options.agents?.implementer,
        further: FURTHER_TURNS.map((index) => ({ ...idle, ...options.agents?.fixes?.[index] })),
      },
      reviewer: {
        ...AGENTS.reviewer,
        ...options.agents?.reviewer,
        further: FURTHER_TURNS.map((index) => ({ ...AGENTS.reviewer, ...options.agents?.rereviews?.[index] })),
      },
    };
    this.#sh("git", ["init", "-q", "--bare", "-b", "develop", this.remote]);
    this.#sh("git", ["init", "-q", "-b", "develop", this.repo]);
    mkdirSync(this.notes, { recursive: true });
    writeFileSync(join(this.notes, "agents.json"), this.fill(JSON.stringify(agents)));
    if (inContainer) {
      this.write(DEFINITION_FILE, JSON.stringify(options.devContainer));
      // The container shows this program alone, at another path.
      const claude = join(this.root, "fakes", "claude");
      const here = 'join(import.meta.dirname, "..")';
      writeFileSync(claude, read(claude).replace(here, JSON.stringify(this.notes)));
    }
    this.git("remote", "add", "origin", options.github ?? this.remote);
    if (options.github !== undefined) this.#serveAsGithub(options.github);
    this.#writeBacklog(options.items ?? [{ id: "ABC-001" }]);
    for (const [path, content] of Object.entries(options.files ?? { "scripts/gate": gate() })) {
      this.write(path, content);
    }
    this.git("add", ".");
    this.git("commit", "-q", "-m", "start");
    this.git("push", "-q", "-u", "origin", "develop");
  }

  /** Writes the file the command reads the token from when the environment holds none. */
  writeTokenFile(content: string, mode = 0o600): void {
    const file = join(this.root, "home", ".config", "asf-loop", "token");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    // Set apart from the write, which the umask would cut down.
    chmodSync(file, mode);
  }

  /** The worktree a run of the item works in. */
  worktree(id: string): string {
    return join(`${this.repo}.worktrees`, id.toLowerCase());
  }

  /** The text with the path of the notes in place of `@root@`: the root itself without a dev container. */
  fill(text: string): string {
    return text.replaceAll(ROOT, this.notes);
  }

  write(path: string, content: string): void {
    const file = join(this.repo, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, this.fill(content));
    if (content.startsWith("#!")) chmodSync(file, 0o755);
  }

  git(...args: string[]): string {
    return this.#sh("git", ["-C", this.repo, ...args]);
  }

  /** What git prints in the worktree of the default item. */
  inWorktree(...args: string[]): string {
    return this.#sh("git", ["-C", this.worktree("ABC-001"), ...args]).trim();
  }

  /** What git prints in the remote. */
  inRemote(...args: string[]): string {
    return this.#sh("git", ["-C", this.remote, ...args]).trim();
  }

  /** What the default branch on the remote holds at a path. */
  onRemote(path: string): string {
    return this.inRemote("show", `develop:${path}`);
  }

  /** The commit subjects of the default branch on the remote, newest first. */
  remoteLog(): string[] {
    return this.inRemote("log", "--format=%s", "develop").split("\n");
  }

  remoteBranches(): string[] {
    return this.inRemote("for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");
  }

  /** The verdicts of the default gate and the agents that started, in their order. */
  events(): string[] {
    return this.#lines(join(this.notes, "events"));
  }

  /** The prompt an agent got: in its first turn, or in a further one, counted from 1. */
  prompt(role: Role, further?: number): string {
    return read(this.notes, `${further === undefined ? role : `${role}-${further}`}.prompt`);
  }

  /** Who had a turn in the session a further turn of an agent resumed, before that turn. */
  resumedSession(role: Role, further: number): string {
    return read(this.notes, `${role}-${further}.history`);
  }

  /** The pull requests the GitHub CLI was asked to open, the refused ones too. */
  pullRequests(): PullRequest[] {
    return this.#lines(join(this.root, "gh.jsonl"))
      .map((line): { args: string[]; body: string } => JSON.parse(line))
      .filter(({ args }) => args[0] === "pr" && args[1] === "create")
      .map(({ args, body }) => {
        const option = (name: string): string => args[args.indexOf(name) + 1] ?? "";
        return { base: option("--base"), head: option("--head"), title: option("--title"), body };
      });
  }

  localBranches(): string[] {
    return this.git("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n");
  }

  /** Lets the remote refuse every push with a message, as a protected branch does. */
  refusePushes(message: string): void {
    const hook = join(this.remote, "hooks", "pre-receive");
    mkdirSync(dirname(hook), { recursive: true });
    writeFileSync(hook, `#!/bin/sh\necho '${message}' >&2\nexit 1\n`, { mode: 0o755 });
  }

  /** Lets the GitHub CLI refuse every pull request with a message. */
  refusePullRequests(message: string): void {
    writeFileSync(join(this.root, "gh-refuses"), message);
  }

  /** Lifts what `refusePushes` and `refusePullRequests` set up. */
  refuseNothing(): void {
    rmSync(join(this.remote, "hooks", "pre-receive"), { force: true });
    rmSync(join(this.root, "gh-refuses"), { force: true });
  }

  /** The path of a program the tests need. */
  which(program: string): string {
    return this.#sh("sh", ["-c", `command -v ${program}`]).trim();
  }

  /** Everything a run that does not start has to leave as it was. */
  state(): unknown {
    return {
      remote: this.#sh("git", ["-C", this.remote, "for-each-ref"]),
      branches: this.git("for-each-ref", "refs/heads"),
      worktrees: this.git("worktree", "list", "--porcelain"),
      files: this.git("status", "--porcelain"),
      worktreesFolder: existsSync(`${this.repo}.worktrees`),
      containers: this.#inContainer && ENGINE !== undefined ? this.containers() : [],
    };
  }

  run(args: readonly string[], env: NodeJS.ProcessEnv = {}): Outcome {
    return this.#outcome(process.execPath, [MAIN, ...args], env);
  }

  /** Starts the command and does not wait for its end. */
  start(args: readonly string[], env: NodeJS.ProcessEnv = {}, cwd = this.root): ChildProcess {
    return spawn(process.execPath, [MAIN, ...args], {
      cwd,
      env: { ...this.#env, ...env },
      stdio: ["ignore", "ignore", "pipe"],
    });
  }

  /** The containers there are for a worktree of this target, running or not. */
  containers(): string[] {
    const all = engine("ps", "--all", "--quiet", "--no-trunc").split("\n").filter(Boolean);
    if (all.length === 0) return [];
    // Not with `engine`: it fails when one of another test is gone by now, but still prints the others.
    const format = "{{.Id}} {{json .Mounts}} {{json .Config.Labels}}";
    const { stdout } = spawnSync(ENGINE ?? "docker", ["inspect", "--format", format, ...all], { encoding: "utf8" });
    return stdout.split("\n").filter((line) => line.includes(this.root)).map((line) => line.split(" ")[0] ?? "");
  }

  /** What belongs to another user than the author, without what is in such a folder. */
  filesOfOthers(): string[] {
    const others = ["!", "-user", String(process.getuid?.()), "-print", "-prune"];
    const { stdout } = spawnSync("find", [this.root, ...others], { encoding: "utf8" });
    return stdout.split("\n").filter(Boolean);
  }

  /** Puts a shell script in front of a program on the PATH of the command. */
  wrap(program: string, script: string): void {
    writeFileSync(join(this.root, "fakes", program), `#!/bin/sh\n${this.fill(script)}\n`, { mode: 0o755 });
  }

  /** Runs a line the command printed, as the author does: in a shell that is somewhere else. */
  runInShell(line: string): Outcome {
    return this.#outcome("sh", ["-c", line]);
  }

  #outcome(command: string, args: readonly string[], env: NodeJS.ProcessEnv = {}): Outcome {
    const result = spawnSync(command, args, {
      encoding: "utf8",
      cwd: this.root,
      env: { ...this.#env, ...env },
      timeout: this.#inContainer ? CONTAINER_RUN_TIMEOUT_MS : RUN_TIMEOUT_MS,
    });
    return { exitCode: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
  }

  /**
   * Gives the author what a container has left of another user, which can be root: a failed test could not remove
   * it. A container does it, as root and for this folder alone. The folder itself is the author's, so its owner is
   * right with every program for containers. When it fails, the rest of the cleanup goes on and says what stays.
   */
  #giveBackFiles(): void {
    if (this.filesOfOthers().length === 0) return;
    const folder = ["--volume", `${this.root}:${this.root}`];
    const chown = ["chown", "-R", "-h", `--reference=${this.root}`, this.root];
    spawnSync(ENGINE ?? "docker", ["run", "--rm", "--network", "none", ...folder, IMAGE, ...chown]);
  }

  /** The remote at the path of the URL below `github.com`, where the fake of ssh looks for it. */
  #serveAsGithub(url: string): void {
    const link = join(this.root, "github.com", url.replace("git@github.com:", ""));
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(this.remote, link);
  }

  /** The lines of a file the fakes write to; none before their first one. */
  #lines(path: string): string[] {
    return existsSync(path) ? read(path).trimEnd().split("\n") : [];
  }

  #writeBacklog(items: readonly Item[]): void {
    for (const { id, title = "A greeting for everyone", status = "Open" } of items) {
      this.write(
        `docs/backlog/${id.toLowerCase()}.md`,
        `---\nstatus: ${status}\npriority: Medium\n---\n\n# [${id}] ${title}\n`,
      );
    }
    this.write("docs/backlog/README.md", "# Backlog\n\n## Table of Contents\n\n---\n");
  }

  #sh(command: string, args: readonly string[]): string {
    const result = spawnSync(command, args, { encoding: "utf8", env: this.#env });
    if (result.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${result.stderr}`);
    return result.stdout;
  }
}

/** A run that goes on while the test looks at it. */
export interface Background {
  readonly run: ChildProcess;
  /** What it has said on standard error so far. */
  readonly said: () => string;
}

/** Starts a run in the background and gathers what it says. */
export function inBackground(
  t: TestContext,
  target: Target,
  { env, cwd }: { readonly env?: NodeJS.ProcessEnv; readonly cwd?: string } = {},
): Background {
  const run = target.start(["ABC-001", target.repo], env, cwd);
  t.after(() => run.kill("SIGKILL"));
  let said = "";
  run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  return { run, said: () => said };
}

/** Waits until a run in the background has got somewhere. The creation of a dev container needs more time. */
export async function until(
  what: string,
  { run, said }: Background,
  there: () => boolean,
  seconds = 30,
): Promise<void> {
  for (const end = Date.now() + seconds * 1000; !there(); ) {
    if (Date.now() > end || run.exitCode !== null) throw new Error(`the run ended or hangs before ${what}: ${said()}`);
    await setTimeout(50);
  }
}

interface Refusal extends TargetOptions {
  /** Prepares the target further; returns what differs in the environment of the run. */
  readonly arrange?: (target: Target) => NodeJS.ProcessEnv | void;
  /** What no message may repeat. */
  readonly unsaid?: string | readonly string[];
}

/** A run that does not start: exit 2, the reason, and nothing changed. */
export function refuses(name: string, refusal: Refusal, id: string, ...reasons: readonly RegExp[]): void {
  test(`a run does not start ${name}`, (t) => {
    // Arrange
    const target = new Target(t, refusal);
    const env = refusal.arrange?.(target) ?? {};
    const before = target.state();

    // Act
    const { exitCode, output } = target.run([id, target.repo], env);

    // Assert
    assert.equal(exitCode, 2, output);
    for (const reason of reasons) assert.match(output, reason);
    for (const text of [refusal.unsaid ?? []].flat()) assert.ok(!output.includes(text), output);
    assert.deepEqual(target.state(), before);
  });
}

export function read(...path: string[]): string {
  return readFileSync(join(...path), "utf8");
}

/** The run stopped for a reason, and its work, the item and the log of each agent that ran stay. */
export function assertStopped(target: Target, outcome: Outcome, reason: RegExp, agents: readonly Role[]): void {
  const { exitCode, stdout, output } = outcome;
  assert.equal(exitCode, 1, output);
  assert.equal(stdout, "");
  assert.match(output, reason);
  const branch = target.localBranches().find((name) => name.startsWith("feature/ABC-001-"));
  const worktree = target.worktree("ABC-001");
  assert.ok(output.includes(`branch ${branch} and worktree ${worktree} stay\n`), output);
  assert.ok(existsSync(worktree));
  assert.match(target.onRemote("docs/backlog/abc-001.md"), /^status: In Progress$/m);
  assert.deepEqual(target.events().filter((event) => !event.startsWith("gate")), agents);
  assertLogs(target, output, agents);
}

/** What a run has printed, also while it goes on. */
type Printed = Pick<Outcome, "output">;

/** The folder of the run, as the command names it: each time the same one. */
export function logFolder({ output }: Printed): string {
  const [folder, ...others] = new Set([...output.matchAll(/^logs: (.+)$/gm)].map(([, path = ""]) => path));
  assert.ok(folder !== undefined, `no line says where the logs are: ${output}`);
  assert.deepEqual(others, [], output);
  return folder;
}

/**
 * What is in the folder of a run. Without the file that can hold the lines of all steps again: only the command
 * that follows a run needs it, and the tests look at what that command prints.
 */
export function filesOfRun(outcome: Printed): string[] {
  return readdirSync(logFolder(outcome)).filter((name) => name !== "run.log").sort();
}

/** The names of the logs of the steps, in the order of their numbers. */
export function stepLogs(outcome: Printed): string[] {
  return readdirSync(logFolder(outcome)).filter((name) => /^\d\d-.+\.log$/.test(name)).sort();
}

/** The log of the step with this name, whatever its number is. */
export function stepLog(outcome: Printed, step: string): string {
  const [file, ...others] = stepLogs(outcome).filter((name) => name.slice(3) === `${step}.log`);
  assert.ok(file !== undefined, `no log of ${step}: ${readdirSync(logFolder(outcome)).join(", ")}`);
  assert.deepEqual(others, []);
  return read(logFolder(outcome), file);
}

/** The path of the log the command names for the step it ended in. */
export function namedLog({ output }: Printed): string | undefined {
  return /^log: (.+)$/m.exec(output)?.[1];
}

/** The command said where the logs are, in the author's checkout, and each agent that ran has one there. */
export function assertLogs(target: Target, output: string, agents: readonly Role[]): void {
  const folder = logFolder({ output });
  assert.equal(dirname(folder), join(target.repo, ".asf-loop", "abc-001"));
  assert.match(basename(folder), /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/);
  for (const role of agents) assert.match(stepLog({ output }, role), new RegExp(`I am the ${role}\\.`));
}

/** The review log at the path the command printed, which is in the folder of the run. */
export function reviewLog(outcome: Outcome): { path: string; text: string } {
  const path = /^review log: (.+)$/m.exec(outcome.output)?.[1];
  assert.ok(path !== undefined, outcome.output);
  assert.equal(path, join(logFolder(outcome), "review.md"));
  return { path, text: read(path) };
}

/** The sections of the review log whose heading matches, each with its heading. */
export function reviewLogSections(outcome: Outcome, heading: RegExp): string[] {
  const sections = reviewLog(outcome).text.split(/^## /m).slice(1);
  return sections.filter((section) => heading.test(section.split("\n")[0] ?? ""));
}

export function assertNothingDelivered(target: Target): void {
  assert.deepEqual(target.remoteBranches(), ["develop"]);
  assert.deepEqual(target.pullRequests(), []);
}

/** A run that does not start because of its dev container. */
export function refusesDefinition(
  name: string,
  devContainer: Readonly<Record<string, unknown>>,
  reason: RegExp,
  files: Readonly<Record<string, string>> = {},
): void {
  if (WITHOUT_CONTAINERS) {
    test(`a run does not start ${name}`, { skip: WITHOUT_CONTAINERS }, () => {});
    return;
  }
  const options = { devContainer, files: { "scripts/gate": gate(), ...files } };
  refuses(name, options, "ABC-001", new RegExp(`^not started: .*${reason.source}`, "m"));
}
