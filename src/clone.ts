import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./exec.ts";
import type { Run } from "./start.ts";

/** Sandcastle fills the variables this file names from the environment of the command. */
const SANDCASTLE_ENV = ".sandcastle/.env";

/**
 * The script's own copy of the repository, which no sandbox mounts. An agent can write to the
 * worktree and to the git directory behind it, so whatever git does outside the sandbox after the
 * first gate or agent has started happens here. The fetch in `fetchWork` is the one exception: it takes
 * objects from there, and runs neither hooks nor programs from its configuration.
 */
export class DeliveryClone {
  readonly dir: string;
  readonly #run: Run;

  /**
   * Has to be called before the first gate or agent starts. A new repository, and not `git clone`: that would
   * make the author's repository its origin.
   */
  constructor(run: Run, dir: string) {
    this.dir = dir;
    this.#run = run;
    const { repo, branch, defaultBranch, originUrl } = run;
    mkdirSync(dir, { recursive: true });
    git(dir, "init", "--quiet");
    git(dir, "remote", "add", "origin", originUrl);
    for (const key of ["user.name", "user.email"]) {
      const value = git(repo, "config", "--default", "", "--get", key);
      if (value !== "") git(dir, "config", key, value);
    }
    const refs = [`refs/heads/${branch}`, `refs/remotes/origin/${defaultBranch}`];
    git(dir, "fetch", "--quiet", "--no-tags", repo, ...refs.map((ref) => `+${ref}:${ref}`));
  }

  /** Takes over what the agents have committed on the run's branch; returns its last commit. */
  fetchWork(): string {
    const ref = `refs/heads/${this.#run.branch}`;
    git(this.dir, "fetch", "--quiet", "--no-tags", this.#run.repo, `+${ref}:${ref}`);
    const commit = git(this.dir, "rev-parse", ref);
    if (git(this.dir, "diff", "--name-only", this.#run.base, commit, "--", SANDCASTLE_ENV) !== "") {
      throw new Error(`the work changes ${SANDCASTLE_ENV}, which could let secrets of this machine into the sandbox`);
    }
    return commit;
  }

  /** One commit on top of the base with the files of a commit; returns it. Throws when they are those of the base. */
  fold(commit: string, message: string): string {
    const tree = git(this.dir, "rev-parse", `${commit}^{tree}`);
    if (tree === git(this.dir, "rev-parse", `${this.#run.base}^{tree}`)) {
      throw new Error("there is nothing to deliver: the work leaves every file as it was");
    }
    const file = join(this.dir, ".git", "asf-loop-message");
    writeFileSync(file, `${message}\n`);
    return git(this.dir, "commit-tree", tree, "-p", this.#run.base, "-F", file);
  }
}
