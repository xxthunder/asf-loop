// What the start of a run reads from the repository, and how much of it.
import assert from "node:assert/strict";
import { existsSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GREEN, read, Target } from "./target.ts";

test("a run checks out a file it does not read only once, for its worktree", (t) => {
  // Arrange: git tells the filter about each checkout of the file
  const target = new Target(t, {
    files: { "scripts/gate": GREEN, ".gitattributes": "*.big filter=note\n", "data/one.big": "a big file\n" },
  });
  target.git("config", "filter.note.smudge", `echo %f >> ${target.root}/checkouts; cat`);

  // Act
  const { output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /the gate is not red after the tester/);
  assert.equal(read(target.root, "checkouts"), "data/one.big\n");
});

for (const [what, link, to] of [
  ["a rule file that is a link", "AGENTS.md", "docs/rules/agents.md"],
  ["a rubric in a folder that is a link", "rules", "docs/rules"],
] as const) {
  test(`a run follows ${what}`, (t) => {
    // Arrange
    const rules = "## Closed loop\n\n- **Gate**: `sh docs/rules/check`\n- **Rubric**: `rules/rubric.md`\n";
    const target = new Target(t, {
      files: {
        "docs/rules/agents.md": rules,
        "docs/rules/rubric.md": "# Rubric\n",
        "docs/rules/check": "exit 0\n",
      },
    });
    if (link === "AGENTS.md") symlinkSync("docs/rules", join(target.repo, "rules"));
    else target.write("AGENTS.md", rules);
    symlinkSync(to, join(target.repo, link));
    target.git("add", ".");
    target.git("commit", "-q", "-m", "links");
    target.git("push", "-q");

    // Act
    const { output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.match(output, /^gate: sh docs\/rules\/check, /m);
  });
}

/** Lets somebody else push a file to the default branch right before the first push of the run arrives. */
function overtake(target: Target, path: string, content: string): void {
  target.write(path, content);
  target.git("add", ".");
  target.git("commit", "-q", "-m", "somebody else's change");
  target.git("push", "-q", "origin", "HEAD:refs/test/overtakes");
  target.git("reset", "-q", "--hard", "HEAD~1");
  const hook = `#!/bin/sh
unset GIT_QUARANTINE_PATH
git rev-parse -q --verify refs/test/overtakes > /dev/null || exit 0
git update-ref refs/heads/develop refs/test/overtakes && git update-ref -d refs/test/overtakes
exit 1
`;
  writeFileSync(join(target.remote, "hooks", "pre-receive"), hook, { mode: 0o755 });
}

test("a run whose start was overtaken by a change to another item builds on top of it", (t) => {
  // Arrange
  const target = new Target(t);
  overtake(target, "docs/backlog/abc-002.md", "---\nstatus: Open\npriority: Medium\n---\n\n# [ABC-002] Another item\n");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(target.remoteLog().slice(0, 2), ["docs(backlog): pull ABC-001", "somebody else's change"]);
  assert.equal(target.inWorktree("merge-base", "HEAD", "origin/develop"), target.inRemote("rev-parse", "develop"));
});

test("a file moved into the backlog meanwhile counts as another change", (t) => {
  // Arrange
  const code = "a line of code\n".repeat(20);
  const target = new Target(t, { files: { "scripts/gate": GREEN, "src/code": code } });
  target.git("rm", "-q", "src/code");
  overtake(target, "docs/backlog/code", code);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: .*develop changed/m);
});

test("a run builds an item whose file is a link", (t) => {
  // Arrange
  const target = new Target(t);
  target.runInShell("cd target && mkdir items && mv docs/backlog/abc-001.md items && ln -s ../../items/abc-001.md docs/backlog/");
  target.git("add", ".");
  target.git("commit", "-q", "-m", "a link");
  target.git("push", "-q");

  // Act
  const { output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /^ABC-001: A greeting for everyone$/m);
});

test("a run whose start was overtaken by another change does not start", (t) => {
  // Arrange
  const target = new Target(t);
  overtake(target, "scripts/gate", "#!/bin/sh\nexit 1\n");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: .*develop changed/m);
  assert.deepEqual(target.localBranches(), ["develop"]);
  assert.ok(!existsSync(target.worktree("ABC-001")));
  assert.equal(target.remoteLog()[0], "somebody else's change");
});
