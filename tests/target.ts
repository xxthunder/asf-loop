// A throwaway target repository with a local bare remote, and the command run against it with fakes
// for Claude Code and the GitHub CLI. The tests look only at what a run leaves behind.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

const MAIN = join(import.meta.dirname, "..", "src", "main.ts");
const FAKES = join(import.meta.dirname, "fakes");
/** Stands for the root of the target in files, titles and what the agents do and say. */
const ROOT = "@root@";
/** Far more than a run takes: only one that would never end reaches it, and fails its test. */
const RUN_TIMEOUT_MS = 120_000;

export const GREEN = "#!/bin/sh\nexit 0\n";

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

export type Role = "tester" | "implementer";

/** What the fake of Claude Code does in one call. */
export interface Agent {
  /** The shell script it runs in the worktree. */
  readonly work: string;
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
};

export interface Item {
  readonly id: string;
  readonly title?: string;
  readonly status?: string;
}

export interface TargetOptions {
  readonly items?: readonly Item[];
  /** Files next to the backlog, by path. A file that starts with `#!` is executable. */
  readonly files?: Readonly<Record<string, string>>;
  /** What differs from the default agents: a tester that demands a greeting, an implementer that adds it. */
  readonly agents?: Readonly<Partial<Record<Role, Partial<Agent>>>>;
  /** The URL of origin instead of the path of the remote: a repository at github.com, over ssh. */
  readonly github?: `git@github.com:${string}`;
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
  readonly #env: NodeJS.ProcessEnv;

  constructor(t: TestContext, options: TargetOptions = {}) {
    this.root = mkdtempSync(join(tmpdir(), "asf-loop-test-"));
    t.after(() => {
      // A gate can leave folders that cannot be emptied as they are.
      spawnSync("chmod", ["-R", "u+rwX", this.root]);
      rmSync(this.root, { recursive: true, force: true });
    });
    this.repo = join(this.root, "target");
    this.remote = join(this.root, "remote.git");
    const gitConfig = join(this.root, "gitconfig");
    writeFileSync(gitConfig, "[user]\n\tname = Test\n\temail = test@example.com\n");
    this.#env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
      ASF_LOOP_SANDBOX: "off",
      PATH: `${join(this.root, "fakes")}:${process.env["PATH"]}`,
    };
    cpSync(FAKES, join(this.root, "fakes"), { recursive: true });
    const agents = {
      tester: { ...AGENTS.tester, ...options.agents?.tester },
      implementer: { ...AGENTS.implementer, ...options.agents?.implementer },
    };
    writeFileSync(join(this.root, "agents.json"), this.fill(JSON.stringify(agents)));
    this.#sh("git", ["init", "-q", "--bare", "-b", "develop", this.remote]);
    this.#sh("git", ["init", "-q", "-b", "develop", this.repo]);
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

  /** The worktree a run of the item works in. */
  worktree(id: string): string {
    return join(`${this.repo}.worktrees`, id.toLowerCase());
  }

  /** The text with the path of the root in place of `@root@`. */
  fill(text: string): string {
    return text.replaceAll(ROOT, this.root);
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
    return this.#lines("events");
  }

  /** The prompt an agent got. */
  prompt(role: Role): string {
    return read(this.root, `${role}.prompt`);
  }

  /** The pull requests the GitHub CLI was asked to open, the refused ones too. */
  pullRequests(): PullRequest[] {
    return this.#lines("gh.jsonl")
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
    };
  }

  run(args: readonly string[], env: NodeJS.ProcessEnv = {}): Outcome {
    return this.#outcome(process.execPath, [MAIN, ...args], env);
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
      timeout: RUN_TIMEOUT_MS,
    });
    return { exitCode: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
  }

  /** The remote at the path of the URL below `github.com`, where the fake of ssh looks for it. */
  #serveAsGithub(url: string): void {
    const link = join(this.root, "github.com", url.replace("git@github.com:", ""));
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(this.remote, link);
  }

  /** The lines of a file the fakes write to; none before their first one. */
  #lines(file: string): string[] {
    const path = join(this.root, file);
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

/** The command said where the logs are, and each agent that ran has one there, outside the worktree. */
export function assertLogs(target: Target, output: string, agents: readonly Role[]): void {
  const folder = /^logs: (.+)$/m.exec(output)?.[1];
  assert.ok(folder !== undefined, output);
  assert.ok(!`${folder}/`.startsWith(`${target.worktree("ABC-001")}/`), folder);
  for (const role of agents) assert.match(read(folder, `${role}.log`), new RegExp(`I am the ${role}\\.`));
}

export function assertNothingDelivered(target: Target): void {
  assert.deepEqual(target.remoteBranches(), ["develop"]);
  assert.deepEqual(target.pullRequests(), []);
}
