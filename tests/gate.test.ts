// The gate runs where the agents work: what is installed there stays, and nothing else does.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertNothingDelivered, assertStopped, BRANCH, gate, read, Target, WITHOUT_BUBBLEWRAP } from "./target.ts";

const IN_THE_SANDBOX = { skip: WITHOUT_BUBBLEWRAP };
/** Turns that leave the gate red, so that a run needs its fix rounds. */
const NOTHING = { work: "true" };
const GREETS = { work: "echo hello > greeting.txt" };

test("every gate runs in the worktree of the run", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate("pwd -P >> @root@/places") },
    agents: { implementer: NOTHING, fixes: [GREETS] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert: on the base, after the tester, after the review and after the fix round
  assert.equal(exitCode, 0, output);
  const places = read(target.root, "places").trim().split("\n");
  assert.deepEqual(places, Array(4).fill(target.worktree("ABC-001")));
});

test("what the first gate installs is there for every agent and every later gate", (t) => {
  // Arrange: the work of an agent fails when nothing is installed
  const install = "test -e packages/one || { mkdir packages; : > packages/one; echo installed >> @root@/installations; }";
  const needs = (work: string) => ({ work: `test -e packages/one; ${work}` });
  const target = new Target(t, {
    files: { "scripts/gate": gate(install), ".gitignore": "packages/\n" },
    agents: {
      tester: needs("echo 'a greeting' > greeting.test"),
      implementer: needs("true"),
      reviewer: needs("true"),
      fixes: [needs(GREETS.work)],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "installations"), "installed\n");
});

/** Makes a repository in this folder of the worktree with one commit, which holds these files. */
const nested = (folder: string, files: string): string =>
  `git init -q ${folder}; (cd ${folder}; ${files}; git add .; git commit -q -m one)`;

for (const [what, work] of [
  ["a change git is told to skip", "echo yes > answer.txt; git update-index --skip-worktree answer.txt"],
  ["a change git is told not to look for", "echo yes > answer.txt; git update-index --assume-unchanged answer.txt"],
  [
    "a new file in a nested repository",
    `${nested("nested", "echo one > one.txt")}; git add nested; echo yes > nested/answer.txt`,
  ],
  [
    "a new file in a repository nested in a nested one",
    `mkdir nested; ${nested("nested/inner", "echo one > one.txt")}; ${nested("nested", "echo one > one.txt")}
      git add nested; echo yes > nested/inner/answer.txt`,
  ],
  [
    "a change git is told to skip in a nested repository",
    `${nested("nested", "echo no > answer.txt")}; git add nested; echo yes > nested/answer.txt
      git -C nested update-index --skip-worktree answer.txt`,
  ],
] as const) {
  test(`${what}, which the commit lacks, does not make the gate green`, (t) => {
    // Arrange
    const script = gate("test ! -e greeting.test || grep -qs yes answer.txt nested/answer.txt nested/inner/answer.txt || exit 4");
    const target = new Target(t, {
      files: { "scripts/gate": script, "answer.txt": "no\n" },
      // In a fix round, because the worktree is put back after a review anyway.
      agents: { implementer: NOTHING, fixes: [{ work: `echo hello > greeting.txt; ${work}` }] },
    });

    // Act
    const outcome = target.run(["ABC-001", target.repo]);

    // Assert
    const ran = ["tester", "implementer", "reviewer", "implementer", "implementer"] as const;
    assertStopped(target, outcome, /^stopped: the gate is red after two fix rounds \(exit code 4\)$/m, ran);
    assertNothingDelivered(target);
  });
}

test("a commit an agent replaced with another one is judged as it is delivered", (t) => {
  // Arrange: the reviewer has git show another commit, with the change the gate wants, in place of the real one
  const work = `echo yes > answer.txt; git add .
    git replace HEAD "$(git commit-tree "$(git write-tree)" -p HEAD~1 -m other)"`;
  const target = new Target(t, {
    files: { "scripts/gate": gate("test ! -e greeting.txt || grep -qx yes answer.txt || exit 4"), "answer.txt": "no\n" },
    agents: { reviewer: { work } },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  const ran = ["tester", "implementer", "reviewer", "implementer", "implementer"] as const;
  assertStopped(target, outcome, /^stopped: the gate is red after two fix rounds \(exit code 4\)$/m, ran);
  assertNothingDelivered(target);
});

for (const [does, change] of [
  ["leaves changed and new files", "echo run >> stamp.txt; mkdir -p report; echo new > report/new.txt"],
  ["commits", "echo run >> stamp.txt; git commit -q -a -m 'by the gate'"],
] as const) {
  test(`what a gate that ${does} left reaches neither the next agent nor the delivery`, (t) => {
    // Arrange
    const found = "{ git log --format=%s; git status --porcelain; } | grep -E 'gate|stamp|report' >> @root@/found || true";
    const target = new Target(t, {
      files: { "scripts/gate": gate(change), "stamp.txt": "first\n" },
      agents: {
        tester: { work: `${found}; echo 'a greeting' > greeting.test` },
        implementer: { work: `${found}; echo wrong > wrong.txt` },
        fixes: [{ work: `${found}; echo hello > greeting.txt; rm wrong.txt` }],
      },
    });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.equal(read(target.root, "found"), "");
    assert.equal(
      target.inRemote("diff", "--name-status", "develop", BRANCH),
      "A\tgreeting.test\nA\tgreeting.txt",
    );
    assert.equal(target.inWorktree("status", "--porcelain"), "");
    assert.equal(target.inWorktree("rev-parse", "HEAD^{tree}"), target.inRemote("rev-parse", `${BRANCH}^{tree}`));
  });
}

test("a run stops when what a gate changed cannot be undone, and says why", (t) => {
  // Arrange: git refuses to work while this file is there
  const lock = 'test ! -e greeting.test || touch "$(git rev-parse --git-path index.lock)"';
  const target = new Target(t, { files: { "scripts/gate": gate(lock) } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assertStopped(target, outcome, /^stopped: what the gate changed could not be undone: .*index\.lock/m, ["tester"]);
  assertNothingDelivered(target);
});

for (const [how, args] of [
  ["is behind", ["update-ref", "refs/remotes/origin/develop", "HEAD~1"]],
  ["is missing", ["update-ref", "-d", "refs/remotes/origin/develop"]],
] as const) {
  test(`the gate finds the default branch as origin has it, also where the author's copy ${how}`, (t) => {
    // Arrange: an item that is In Progress already, because the push of a pull would bring the copy up to date
    const target = new Target(t, {
      items: [{ id: "ABC-001", status: "In Progress" }],
      files: { "scripts/gate": gate("git rev-parse origin/develop >> @root@/seen || exit 5") },
    });
    target.git("commit", "-q", "--allow-empty", "-m", "second");
    target.git("push", "-q");
    // Nor does a fetch of the default branch, where the repository tracks only another one.
    target.git("config", "remote.origin.fetch", "+refs/heads/other:refs/remotes/origin/other");
    target.git(...args);

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    const seen = new Set(read(target.root, "seen").trim().split("\n"));
    assert.deepEqual([...seen], [target.inRemote("rev-parse", "develop")]);
  });
}

/**
 * A Claude Code for the real sandbox: it fails without what the gate installed in the home, writes the
 * test first and then the code.
 */
const CLAUDE_IN_THE_SANDBOX = `#!/bin/sh
cat > /dev/null
test -e "$HOME/installed" || { echo 'nothing is installed' >&2; exit 1; }
if test -e greeting.test; then echo hello > greeting.txt; else echo 'a greeting' > greeting.test; fi
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"<done>feat: greet everyone</done>"}]}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"<done>feat: greet everyone</done>"}'
`;

for (const [name, check] of [
  ["what the first gate installs in the home is there for the agents and later gates", 'test -e "$HOME/installed"'],
  ["no gate has the token, also after the agents had it", "! env | grep -q '^CLAUDE_CODE_OAUTH_TOKEN='"],
] as const) {
  test(`in the sandbox ${name}`, IN_THE_SANDBOX, (t) => {
    // Arrange: a gate that fails the check stays red to the end
    const script = `#!/bin/sh
test -e greeting.test || : > "$HOME/installed"
${check} || exit 9
! test -e greeting.test || test -e greeting.txt || exit 3
`;
    const target = new Target(t, { files: { "scripts/gate": script } });
    writeFileSync(join(target.root, "fakes", "claude"), CLAUDE_IN_THE_SANDBOX);
    // The sandbox has a HOME of its own, so the commits there need the name from the repository.
    target.git("config", "user.name", "Test");
    target.git("config", "user.email", "test@example.com");

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo], { ASF_LOOP_SANDBOX: "" });

    // Assert
    assert.equal(exitCode, 0, output);
  });
}
