import { mkdtempSync, readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { git } from "./exec.ts";
import { remove } from "./files.ts";

/** A temporary worktree of a commit that has only the files asked for. Its index has all of them. */
export class PartialCheckout {
  readonly dir: string;
  readonly #brought = new Set<string>();

  private constructor(dir: string) {
    this.dir = dir;
  }

  /** Gives `use` such a checkout, so that the author's own one stays untouched. */
  static async use<T>(repo: string, commit: string, use: (checkout: PartialCheckout) => Promise<T>): Promise<T> {
    const folder = mkdtempSync(join(tmpdir(), "asf-loop-"));
    const dir = join(folder, "checkout");
    try {
      git(repo, "worktree", "add", "--quiet", "--detach", "--no-checkout", dir, commit);
      try {
        git(dir, "read-tree", "HEAD");
        return await use(new PartialCheckout(dir));
      } finally {
        git(repo, "worktree", "remove", "--force", dir);
      }
    } finally {
      remove(folder);
    }
  }

  /** The files of the commit at or below these paths. */
  list(...paths: string[]): string[] {
    return this.#git("ls-files", "-z", "--", ...paths).split("\0").filter(Boolean);
  }

  /** Checks out what the commit has at a path, and what a link at the path or on the way to it leads to. */
  bring(path: string): void {
    // As if the root of the repository were that of the file system, so that no path leaves it.
    const inside = posix.join("/", path).slice(1).replace(/\/$/, "");
    if (inside === "" || this.#brought.has(inside)) return;
    this.#brought.add(inside);
    const parts = inside.split("/");
    for (let length = 1; length <= parts.length; length++) {
      const part = parts.slice(0, length).join("/");
      if (!this.#git("ls-files", "--stage", "--", part).startsWith("120000 ")) continue;
      if (!this.list(part).includes(part)) continue;
      this.#git("checkout", "--quiet", "--", part);
      const target = readlinkSync(join(this.dir, part));
      if (!posix.isAbsolute(target)) this.bring(posix.join(posix.dirname(part), target, ...parts.slice(length)));
      return;
    }
    const entries = this.#git("ls-files", "--stage", "-z", "--", inside).split("\0").filter(Boolean);
    if (entries.length === 0) return;
    this.#git("checkout", "--quiet", "--", inside);
    for (const entry of entries) if (entry.startsWith("120000 ")) this.bring(entry.slice(entry.indexOf("\t") + 1));
  }

  #git(...args: string[]): string {
    return git(this.dir, "--literal-pathspecs", ...args);
  }
}
