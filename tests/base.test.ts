import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { BRANCH, gate, logFolder, PULL_REQUEST_URL, read, Target } from "./target.ts";

test("an Open item is In Progress on the remote's default branch before the gate runs", (t) => {
  // Arrange: only the first run of the gate looks at the remote
  const look = "git --git-dir=@root@/remote.git show develop:docs/backlog/abc-001.md > @root@/seen-by-gate";
  const target = new Target(t, { files: { "scripts/gate": gate(`test -e @root@/seen-by-gate || ${look}`) } });

  // Act
  target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(read(target.root, "seen-by-gate"), /^status: In Progress$/m);
  assert.deepEqual(target.remoteLog(), ["docs(backlog): pull ABC-001", "start"]);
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
  assert.equal(exitCode, 0, output);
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
  assert.ok(target.localBranches().includes(BRANCH));
  assert.deepEqual(target.events(), [], "an agent started");
  assert.match(target.onRemote("docs/backlog/abc-001.md"), /^status: In Progress$/m);
});

test("a run that stops on a red base keeps the logs of its steps and nothing else", (t) => {
  // Arrange
  const target = new Target(t, { files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.deepEqual(readdirSync(logFolder({ output })).sort(), ["01-sandbox.log", "02-gate-base.log"]);
});

/** Leaves a folder in the worktree that cannot be removed as it is, as a package cache does. */
const LOCK = "mkdir locked; echo x > locked/file; chmod 555 locked";

for (const [where, lock] of [
  ["a read-only folder", LOCK],
  ["a read-only folder with a name like an option", "mkdir ./-x; echo x > ./-x/file; chmod 555 ./-x"],
  ["a file in a folder of the repository it made read-only", "echo x > docs/new; chmod 555 docs"],
  ["a read-only folder in a nested repository", `test ! -e nested || (cd nested; ${LOCK})`],
] as const) {
  test(`a gate that leaves ${where} does not keep the run from delivering`, (t) => {
    // Arrange
    const work = `git init -q nested; git -C nested commit -q --allow-empty -m one; git add nested
      echo 'a greeting' > greeting.test`;
    const target = new Target(t, { files: { "scripts/gate": gate(lock) }, agents: { tester: { work } } });

    // Act
    const { exitCode, stdout, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.equal(stdout, `${PULL_REQUEST_URL}\n`);
    assert.equal(target.inWorktree("status", "--porcelain"), "");
  });
}

test("a run that cannot note the default branch of origin does not start and leaves the remote as it was", (t) => {
  // Arrange: git cannot have a branch and a folder of branches with the same name
  const target = new Target(t);
  target.git("config", "remote.origin.fetch", "+refs/heads/other:refs/remotes/origin/other");
  target.git("update-ref", "-d", "refs/remotes/origin/develop");
  target.git("update-ref", "refs/remotes/origin/develop/old", "HEAD");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: /m);
  assert.deepEqual(target.remoteLog(), ["start"]);
  assert.deepEqual(target.localBranches(), ["develop"]);
  assert.ok(!existsSync(target.worktree("ABC-001")));
});

test("a red gate that leaves a read-only folder stops the run with its own exit code", (t) => {
  // Arrange
  const target = new Target(t, { files: { "scripts/gate": `#!/bin/sh\n${LOCK}\nexit 6\n` } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /^stopped: the gate is red on the base \(exit code 6\)$/m);
});

test("a run leaves the author's checkout on its branch and commit", (t) => {
  // Arrange
  const target = new Target(t);
  const before = target.git("rev-parse", "--symbolic-full-name", "HEAD", "HEAD~0");
  target.write("notes.txt", "not committed yet\n");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.git("rev-parse", "--symbolic-full-name", "HEAD", "HEAD~0"), before);
  assert.equal(target.git("status", "--porcelain"), "?? notes.txt\n");
});

test("the branch of another item is not in the way", (t) => {
  // Arrange
  const target = new Target(t, { items: [{ id: "ABC-001" }, { id: "ABC-001a" }] });
  target.git("branch", "feature/ABC-001b-another");

  // Act
  const { exitCode, output } = target.run(["ABC-001a", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

test("what the sandbox keeps in the worktree is no change to the repository", (t) => {
  // Arrange: gate and implementer stand in for Bubblewrap, for which Sandcastle creates this file
  const keep = "mkdir -p .sandcastle; touch .sandcastle/.env";
  const target = new Target(t, {
    files: { "scripts/gate": gate(`${keep}; test -z "$(git status --porcelain)" || exit 4`) },
    agents: { implementer: { work: `${keep}; echo hello > greeting.txt` } },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("ls-tree", "--name-only", BRANCH, ".sandcastle"), "");
});
