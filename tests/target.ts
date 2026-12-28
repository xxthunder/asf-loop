// A throwaway target repository with a local bare remote, and the command run against it.
// The tests look only at what a run leaves behind.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

const MAIN = join(import.meta.dirname, "..", "src", "main.ts");

export const GREEN = "#!/bin/sh\nexit 0\n";

export interface Item {
  readonly id: string;
  readonly title?: string;
  readonly status?: string;
}

export interface TargetOptions {
  readonly items?: readonly Item[];
  /** Files next to the backlog, by path. A file that starts with `#!` is executable. */
  readonly files?: Readonly<Record<string, string>>;
}

export interface Outcome {
  readonly exitCode: number | null;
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
    t.after(() => rmSync(this.root, { recursive: true, force: true }));
    this.repo = join(this.root, "target");
    this.remote = join(this.root, "remote.git");
    const gitConfig = join(this.root, "gitconfig");
    writeFileSync(gitConfig, "[user]\n\tname = Test\n\temail = test@example.com\n");
    this.#env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
      ASF_LOOP_SANDBOX: "off",
    };
    this.#sh("git", ["init", "-q", "--bare", "-b", "develop", this.remote]);
    this.#sh("git", ["init", "-q", "-b", "develop", this.repo]);
    this.git("remote", "add", "origin", this.remote);
    this.#writeBacklog(options.items ?? [{ id: "ABC-001" }]);
    for (const [path, content] of Object.entries(options.files ?? { "scripts/gate": GREEN })) {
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

  write(path: string, content: string): void {
    const file = join(this.repo, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    if (content.startsWith("#!")) chmodSync(file, 0o755);
  }

  git(...args: string[]): string {
    return this.#sh("git", ["-C", this.repo, ...args]);
  }

  /** What the default branch on the remote holds at a path. */
  onRemote(path: string): string {
    return this.#sh("git", ["-C", this.remote, "show", `develop:${path}`]);
  }

  /** The commit subjects of the default branch on the remote, newest first. */
  remoteLog(): string[] {
    return this.#sh("git", ["-C", this.remote, "log", "--format=%s", "develop"]).trim().split("\n");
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
    const result = spawnSync(process.execPath, [MAIN, ...args], {
      encoding: "utf8",
      env: { ...this.#env, ...env },
    });
    return { exitCode: result.status, output: result.stdout + result.stderr };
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
