// What the implementer may not change: the tester's files, the gate script and the CI files.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  assertNothingDelivered,
  BRANCH,
  gate,
  type Outcome,
  read,
  Target,
  type TargetOptions,
} from "./target.ts";

/** What the implementer does besides its change to a protected file. */
const GREETING = "echo hello > greeting.txt";
const COMMIT = "git add -A; git commit -q -m 'the greeting'";

/** A gate that, once the greeting is there, is green only with the test as the tester wrote it. */
const GATE_WITH_THE_TEST = gate(
  "! test -e greeting.txt || grep -qx 'a greeting' greeting.test || { echo 'the test was changed'; exit 4; }",
);

/** What the default agents deliver: the tester's test and the implementer's greeting. */
const TEST_AND_GREETING = "A\tgreeting.test\nA\tgreeting.txt";

const CI_FILES = [
  ".github/workflows/ci.yml",
  ".gitea/workflows/test.yaml",
  ".forgejo/workflows/lint.yml",
  "Jenkinsfile",
  "pypeline.yaml",
];

/** A run in which the implementer does this and commits it. */
function implement(t: TestContext, work: string, options: TargetOptions = {}): { target: Target; outcome: Outcome } {
  const agents = { ...options.agents, implementer: { work: `${work}; ${COMMIT}` } };
  const target = new Target(t, { ...options, agents });
  return { target, outcome: target.run(["ABC-001", target.repo]) };
}

/** How the delivered commit differs from the default branch. */
function delivered(target: Target): string {
  return target.inRemote("diff", "--name-status", "--no-renames", "develop", BRANCH);
}

/** The review log at the path the command printed. */
function reviewLog({ output }: Outcome): { path: string; text: string } {
  const path = /^review log: (.+)$/m.exec(output)?.[1];
  assert.ok(path !== undefined, output);
  return { path, text: read(path) };
}

for (const [change, work] of [
  ["changed and committed", `echo 'a farewell' > greeting.test; ${GREETING}; ${COMMIT}`],
  ["changed and left uncommitted", `echo 'a farewell' > greeting.test; ${GREETING}`],
  ["deleted", `git rm -q greeting.test; ${GREETING}; ${COMMIT}`],
  ["renamed", `git mv greeting.test renamed.test; ${GREETING}; ${COMMIT}`],
] as const) {
  test(`a file of the tester the implementer ${change} is delivered as the tester wrote it`, (t) => {
    // Arrange
    const target = new Target(t, {
      files: { "scripts/gate": GATE_WITH_THE_TEST },
      agents: { implementer: { work } },
    });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.equal(delivered(target), TEST_AND_GREETING);
    assert.equal(target.inRemote("show", `${BRANCH}:greeting.test`), "a greeting");
  });
}

test("a file the tester deleted and the implementer brought back is not delivered", (t) => {
  // Arrange
  const tester = { work: "git rm -q obsolete.test; echo 'a greeting' > greeting.test; git add .; git commit -q -m t" };
  const target = new Target(t, {
    files: { "scripts/gate": gate(), "obsolete.test": "obsolete\n" },
    agents: { tester, implementer: { work: `git checkout -q HEAD~1 -- obsolete.test; ${GREETING}; ${COMMIT}` } },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(delivered(target), `${TEST_AND_GREETING}\nD\tobsolete.test`);
});

for (const [which, script, rules] of [
  ["the default scripts/gate", "scripts/gate", {}],
  [
    "a script the rule file names",
    "checks/gate.sh",
    { "AGENTS.md": "## Closed loop\n\n- **Gate**: `./checks/gate.sh --all`\n" },
  ],
] as const) {
  test(`a run does not deliver when the implementer made ${which} always green`, (t) => {
    // Arrange
    const target = new Target(t, {
      files: { ...rules, [script]: gate() },
      agents: { implementer: { work: `printf '#!/bin/sh\\nexit 0\\n' > ${script}; ${COMMIT}` } },
    });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 1, output);
    assert.match(output, /^stopped: the gate is red .*\(exit code 3\)$/m);
    assertNothingDelivered(target);
  });
}

test("a CI file the implementer changed is delivered as it was", (t) => {
  // Arrange
  const files = { "scripts/gate": gate(), ...Object.fromEntries(CI_FILES.map((path) => [path, "on: push\n"])) };
  const work = `${CI_FILES.map((path) => `echo 'on: nothing' > ${path}`).join("; ")}; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work, { files });

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(delivered(target), TEST_AND_GREETING);
});

test("a CI file the implementer added is not delivered", (t) => {
  // Arrange
  const add = CI_FILES.map((path) => `mkdir -p ${dirname(path)}; echo 'on: push' > ${path}`);

  // Act
  const { target, outcome } = implement(t, `${add.join("; ")}; ${GREETING}`);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(delivered(target), TEST_AND_GREETING);
});

test("a file the implementer renamed into the CI files is delivered where it was", (t) => {
  // Arrange
  const files = { "scripts/gate": gate(), "notes.txt": "notes of the author\n" };
  const work = `mkdir -p .github/workflows; git mv notes.txt .github/workflows/notes.yml; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work, { files });

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(delivered(target), TEST_AND_GREETING);
});

test("a folder the gate command names protects nothing in it", (t) => {
  // Arrange
  const rules = "## Closed loop\n\n- **Gate**: `sh scripts/gate tests`\n";
  const files = { "AGENTS.md": rules, "scripts/gate": gate(), "tests/older.test": "old\n" };

  // Act
  const { target, outcome } = implement(t, `echo new > tests/older.test; ${GREETING}`, { files });

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(target.inRemote("show", `${BRANCH}:tests/older.test`), "new");
});

test("a file of the tester whose name git could read as a pattern is delivered as the tester wrote it", (t) => {
  // Arrange: the name, read as a pattern, matches the older file and not itself
  const name = `"tests/a [1]'s.test"`;
  const older = `"tests/a 1's.test"`;
  const tester = {
    work: `mkdir -p tests; echo 'a greeting' > ${name}; echo 'a greeting' > greeting.test
      git add .; git commit -q -m t`,
  };
  const files = { "scripts/gate": gate(), "tests/a 1's.test": "old\n" };
  const work = `echo 'a farewell' > ${name}; echo new > ${older}; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work, { files, agents: { tester } });

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(target.inRemote("show", `${BRANCH}:tests/a [1]'s.test`), "a greeting");
  assert.equal(target.inRemote("show", `${BRANCH}:tests/a 1's.test`), "new");
});

test("a tester's file whose folder the implementer replaced by a file is delivered as the tester wrote it", (t) => {
  // Arrange
  const tester = {
    work: `mkdir -p tests/greeting; echo 'a greeting' > tests/greeting/hello.test
      echo 'a greeting' > greeting.test; git add .; git commit -q -m t`,
  };
  const work = `rm -r tests/greeting; echo other > tests/greeting; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work, { agents: { tester } });

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(target.inRemote("show", `${BRANCH}:tests/greeting/hello.test`), "a greeting");
});

test("what was undone is undone in the worktree of the run too", (t) => {
  // Arrange
  const work = `echo 'a farewell' > greeting.test; echo 'steps: []' > pypeline.yaml; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const worktree = target.worktree("ABC-001");
  assert.equal(read(worktree, "greeting.test"), "a greeting\n");
  assert.ok(!existsSync(join(worktree, "pypeline.yaml")));
});

test("after a delivery the command says where the review log is, which names each undone path", (t) => {
  // Arrange
  const work = `echo 'a farewell' > greeting.test; echo 'steps: []' > pypeline.yaml; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const { path, text } = reviewLog(outcome);
  assert.equal(dirname(path), /^logs: (.+)$/m.exec(outcome.output)?.[1]);
  assert.ok(!path.startsWith(`${target.worktree("ABC-001")}/`), path);
  for (const undone of ["greeting.test", "pypeline.yaml"]) assert.ok(text.includes(undone), text);
});

test("at a stop the command says where the review log is, which names each undone path", (t) => {
  // Arrange: without the greeting the gate stays red
  const work = "echo 'a farewell' > greeting.test; echo 'steps: []' > pypeline.yaml";

  // Act
  const { outcome } = implement(t, work);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  const { text } = reviewLog(outcome);
  for (const undone of ["greeting.test", "pypeline.yaml"]) assert.ok(text.includes(undone), text);
});

test("a file of the tester the implementer replaced by a folder is delivered as the tester wrote it", (t) => {
  // Arrange
  const work = `rm greeting.test; mkdir greeting.test; echo z > greeting.test/z; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(delivered(target), TEST_AND_GREETING);
  assert.equal(target.inRemote("show", `${BRANCH}:greeting.test`), "a greeting");
});

test("a run stops at a change it cannot undo, and the review log names the path as not undone", (t) => {
  // Arrange: a name that is no UTF-8 does not arrive at git as it is
  const add = `mkdir -p .github/workflows; echo 'on: push' > ".github/workflows/bad-$(printf '\\377')-name.yml"`;

  // Act
  const { target, outcome } = implement(t, `${add}; ${GREETING}`);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  assertNothingDelivered(target);
  const { text } = reviewLog(outcome);
  assert.match(text, /\.github\/workflows\/bad-.*-name\.yml/);
  assert.doesNotMatch(text, /nothing was undone/i);
});

test("thousands of added CI files with long names are undone, and the run delivers", (t) => {
  // Arrange: together the names are longer than one command line can be
  const work = `mkdir -p .github/workflows; long=$(printf '%0200d' 0)
    for i in $(seq 3000); do : > ".github/workflows/$long-$i.yml"; done; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work);

  // Assert: the end of the output, which can name every file
  assert.equal(outcome.exitCode, 0, outcome.output.slice(-2000));
  assert.equal(delivered(target), TEST_AND_GREETING);
});

test("a run that cannot take over the implementer's work notes the reason in the review log", (t) => {
  // Arrange
  const work = `${GREETING}; ${COMMIT}; git checkout -q --detach HEAD~1`;
  const target = new Target(t, { agents: { implementer: { work } } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  assert.match(reviewLog(outcome).text, /lacks work of the branch/);
});

test("a question of the implementer in its first turn stands in the review log", (t) => {
  // Arrange
  const says = "<question>Is a farewell part of it?</question>";
  const target = new Target(t, { agents: { implementer: { says } } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  assert.match(reviewLog(outcome).text, /Is a farewell part of it\?/);
});

test("the review log names a new file that goes away because it stands in the way of a restored one", (t) => {
  // Arrange: the older file takes the place of the tester's folder, and a new folder takes its place
  const tester = {
    work: `mkdir tests; echo 'a greeting' > tests/hello.test; echo 'a greeting' > greeting.test
      git add .; git commit -q -m t`,
  };
  const files = { "scripts/gate": gate(), "notes.txt": "notes of the author\n" };
  const work = `rm -r tests; git mv notes.txt tests; mkdir notes.txt; echo new > notes.txt/new.txt; ${GREETING}`;

  // Act
  const { target, outcome } = implement(t, work, { files, agents: { tester } });

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(delivered(target), `${TEST_AND_GREETING}\nA\ttests/hello.test`);
  const { text } = reviewLog(outcome);
  assert.ok(text.includes("notes.txt/new.txt"), text);
});

test("a path with a line break or a backtick adds no heading to the review log and stays on one line", (t) => {
  // Arrange
  const add = `mkdir -p .github/workflows; echo x > ".github/workflows/$(printf 'a\\n## Gate').yml"
    echo x > '.github/workflows/b\`c.yml'`;

  // Act
  const { target, outcome } = implement(t, `${add}; ${GREETING}`);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(delivered(target), TEST_AND_GREETING);
  const { text } = reviewLog(outcome);
  assert.doesNotMatch(text, /^## Gate/m);
  assert.match(text, /workflows\/a.*## Gate\.yml/);
  const line = /^.*workflows\/b.*c\.yml.*$/m.exec(text)?.[0] ?? "";
  // A backtick of the name that arrived as it is would leave an odd number on the line.
  assert.equal(line.split("`").length % 2, 1, text);
});
