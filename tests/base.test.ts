import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { read, Target } from "./target.ts";

test("an Open item with a green gate gets a branch and a worktree, and the run stops for want of agents", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /gate is green.*no agents yet/s);
  assert.ok(existsSync(target.worktree("ABC-001")));
  assert.deepEqual(target.localBranches(), ["develop", "feature/ABC-001-a-greeting-for-everyone"]);
});

test("an Open item is In Progress on the remote's default branch before the gate runs", (t) => {
  // Arrange
  const target = new Target(t);
  target.write(
    "scripts/gate",
    `#!/bin/sh\ngit --git-dir='${target.remote}' show develop:docs/backlog/abc-001.md > seen-by-gate\n`,
  );
  target.git("commit", "-q", "-am", "a gate that looks at the remote");
  target.git("push", "-q");

  // Act
  target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(read(target.worktree("ABC-001"), "seen-by-gate"), /^status: In Progress$/m);
  assert.deepEqual(target.remoteLog(), ["docs(backlog): pull ABC-001", "a gate that looks at the remote", "start"]);
});

test("the epic of a pulled item is In Progress with it", (t) => {
  // Arrange
  const target = new Target(t, { items: [{ id: "ABC-001" }, { id: "ABC-001a" }] });

  // Act
  target.run(["ABC-001a", target.repo]);

  // Assert
  assert.match(target.onRemote("docs/backlog/abc-001.md"), /^status: In Progress$/m);
});

test("an item that is already In Progress runs without a further commit", (t) => {
  // Arrange
  const target = new Target(t, { items: [{ id: "ABC-001", status: "In Progress" }] });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /gate is green/);
  assert.deepEqual(target.remoteLog(), ["start"]);
});

test("a gate that is red on the base stops the run with its output, and branch and worktree stay", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": "#!/bin/sh\necho 'two tests failed'\necho 'and a warning' >&2\nexit 3\n" },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /two tests failed/);
  assert.match(output, /and a warning/);
  assert.match(output, /stopped: the gate is red on the base \(exit code 3\)/);
  assert.ok(existsSync(target.worktree("ABC-001")));
  assert.ok(target.localBranches().includes("feature/ABC-001-a-greeting-for-everyone"));
  assert.match(target.onRemote("docs/backlog/abc-001.md"), /^status: In Progress$/m);
});

test("a run leaves the author's checkout on its branch and commit", (t) => {
  // Arrange
  const target = new Target(t);
  const before = target.git("rev-parse", "--symbolic-full-name", "HEAD", "HEAD~0");
  target.write("notes.txt", "not committed yet\n");

  // Act
  target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(target.git("rev-parse", "--symbolic-full-name", "HEAD", "HEAD~0"), before);
  assert.equal(target.git("status", "--porcelain"), "?? notes.txt\n");
});

test("the branch of another item is not in the way", (t) => {
  // Arrange
  const target = new Target(t, { items: [{ id: "ABC-001" }, { id: "ABC-001a" }] });
  target.git("branch", "feature/ABC-001b-another");

  // Act
  const { output } = target.run(["ABC-001a", target.repo]);

  // Assert
  assert.match(output, /gate is green/);
});

test("what the sandbox keeps in the worktree is no change to the repository", (t) => {
  // Arrange: the gate stands in for Bubblewrap, for which Sandcastle creates this file
  const gate = "#!/bin/sh\nmkdir -p .sandcastle\ntouch .sandcastle/.env\ntest -z \"$(git status --porcelain)\"\n";
  const target = new Target(t, { files: { "scripts/gate": gate } });

  // Act
  const { output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /gate is green/);
});
