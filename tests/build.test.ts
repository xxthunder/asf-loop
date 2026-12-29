import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  type Agent,
  assertLogs,
  assertNothingDelivered,
  assertStopped,
  BRANCH,
  gate,
  GREEN,
  PULL_REQUEST_URL,
  read,
  type Role,
  Target,
  type TargetOptions,
} from "./target.ts";

test("a run goes through tester, red gate, implementer, reviewer and green gate to the pull request", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, stdout, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(stdout, `${PULL_REQUEST_URL}\n`);
  assert.deepEqual(target.events(), ["gate green", "tester", "gate red", "implementer", "reviewer", "gate green"]);
  assert.equal(target.pullRequests().length, 1);
  assertLogs(target, output, ["tester", "implementer", "reviewer"]);
});

test("after the delivery the item is still In Progress, and branch and worktree stay", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.match(target.onRemote("docs/backlog/abc-001.md"), /^status: In Progress$/m);
  assert.deepEqual(target.remoteLog(), ["docs(backlog): pull ABC-001", "start"]);
  assert.deepEqual(target.localBranches(), ["develop", BRANCH]);
  assert.ok(existsSync(target.worktree("ABC-001")));
});

test("the tester starts from the untouched base, and the implementer from the tester's work", (t) => {
  // Arrange
  const saw = (role: Role): string => `{ git log --format=%s; git status --porcelain; } > @root@/${role}-saw`;
  const target = new Target(t, {
    agents: {
      tester: {
        work: `${saw("tester")}; echo x > greeting.test; git add .; git commit -q -m 'the test'`,
      },
      implementer: { work: `${saw("implementer")}; echo hello > greeting.txt` },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "tester-saw"), "docs(backlog): pull ABC-001\nstart\n");
  assert.equal(read(target.root, "implementer-saw"), "the test\ndocs(backlog): pull ABC-001\nstart\n");
});

test("each agent gets a prompt of its own, which names the item, its file and the gate", (t) => {
  // Arrange
  const rules = "## Closed loop\n\n- **Gate**: `scripts/gate --all`\n";
  const target = new Target(t, { files: { "AGENTS.md": rules, "scripts/gate": gate() } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  for (const role of ["tester", "implementer"] as const) {
    for (const name of ["ABC-001", "docs/backlog/abc-001.md", "scripts/gate --all"]) {
      assert.ok(target.prompt(role).includes(name), `the prompt of the ${role} does not name ${name}`);
    }
  }
  assert.notEqual(target.prompt("tester"), target.prompt("implementer"));
});

test("each agent gets the rules for building, whole and as they are written", (t) => {
  // Arrange
  const rules = read(import.meta.dirname, "..", "prompts", "rules.md").trim();
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.notEqual(rules, "");
  for (const role of ["tester", "implementer", "reviewer"] as const) {
    assert.ok(target.prompt(role).includes(rules), `the prompt of the ${role} does not hold the rules`);
    assert.ok(!target.prompt(role).includes("{{"), `the prompt of the ${role} holds a placeholder`);
  }
});

test("the gate can compare its checkout with the default branch of origin", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate("git merge-base origin/develop HEAD > /dev/null || exit 5") },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

test("the last answer of an agent counts", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: { says: "<question>Which greeting?</question> The item says it. <done>feat: greet</done>" },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

interface Stop extends TargetOptions {
  readonly reason: RegExp;
  /** The agents that start before the run stops. */
  readonly ran: readonly Role[];
}

/** A run that stops: exit 1 with the reason, nothing delivered, and the work and the logs stay. */
function stops(name: string, stop: Stop): void {
  test(`a run stops ${name}`, (t) => {
    // Arrange
    const target = new Target(t, stop);

    // Act
    const outcome = target.run(["ABC-001", target.repo]);

    // Assert
    assertStopped(target, outcome, stop.reason, stop.ran);
    assertNothingDelivered(target);
  });
}

stops("when the gate is not red after the tester", {
  files: { "scripts/gate": GREEN },
  reason: /^stopped: the gate is not red after the tester$/m,
  ran: ["tester"],
});
/** The agents of a run whose gate stays red: after the review the implementer has two fix rounds. */
const WITH_FIX_ROUNDS: readonly Role[] = ["tester", "implementer", "reviewer", "implementer", "implementer"];

stops("when the gate is still red after two fix rounds, although the implementer says it is done", {
  agents: { implementer: { work: "echo hello > wrong.txt; git add .; git commit -q -m wrong" } },
  reason: /^greeting\.txt is missing$.*^stopped: the gate is red after two fix rounds \(exit code 3\)$/ms,
  ran: WITH_FIX_ROUNDS,
});
stops("when the gate is green in the worktree only, thanks to a file git ignores", {
  files: { "scripts/gate": gate(), ".gitignore": "greeting.txt\n" },
  // The fake fails when the gate is red here.
  agents: { implementer: { work: "echo hello > greeting.txt; scripts/gate" } },
  reason: /^stopped: the gate is red after two fix rounds \(exit code 3\)$/m,
  ran: WITH_FIX_ROUNDS,
});
stops("when neither agent changes a file, so that the files equal the base", {
  // Red by a commit of the tester, so that the gate needs no file to turn red.
  files: { "scripts/gate": gate("git log --format=%s | grep -qx 'test: red' && exit 3") },
  agents: { tester: { work: "git commit -q --allow-empty -m 'test: red'" }, implementer: { work: "true" } },
  reason: /^stopped: there is nothing to deliver/m,
  ran: ["tester", "implementer"],
});
stops("when the implementer commits an environment file of Sandcastle", {
  agents: {
    implementer: {
      work: `echo hello > greeting.txt; mkdir -p .sandcastle; echo SECRET= > .sandcastle/.env
        git add .; git add -f .sandcastle/.env; git commit -q -m 'the greeting'`,
    },
  },
  reason: /^stopped: .*\.sandcastle\/\.env/m,
  ran: ["tester", "implementer"],
});

interface Failure {
  readonly name: string;
  readonly agent: Partial<Agent>;
  readonly reason: string;
}

/** The ways an agent does not get to its answer, for all agents alike. */
const FAILURES: readonly Failure[] = [
  { name: "fails, whatever it answered", agent: { exitCode: 1 }, reason: "failed: \\S" },
  {
    name: "hits a usage limit",
    agent: { limit: "You've hit your limit, resets 3pm", exitCode: 1 },
    reason: "failed: [^]*You've hit your limit, resets 3pm",
  },
  { name: "gives no answer", agent: { says: "I had a look around." }, reason: "failed: \\S" },
];
/** The answers with which the tester and the implementer end a run. */
const OTHER_ANSWERS: readonly Failure[] = [
  {
    name: "asks a question of scope",
    agent: { says: "Not <done>yet</done>. <question>Is a farewell part of it?</question>" },
    reason: "asks: Is a farewell part of it\\?$",
  },
  {
    name: "answers with findings, which only the reviewer has",
    agent: { says: "<findings>\nThe greeting is too short.\n</findings>" },
    reason: "failed: \\S",
  },
];
/** Nobody answers a question of the reviewer, so it is no answer. */
const A_QUESTION: Failure = {
  name: "asks a question",
  agent: { says: "Not <done>yet</done>. <question>Is a farewell part of it?</question>" },
  reason: "failed: \\S",
};
for (const [role, failures, ran] of [
  ["tester", [...FAILURES, ...OTHER_ANSWERS], ["tester"]],
  ["implementer", [...FAILURES, ...OTHER_ANSWERS], ["tester", "implementer"]],
  ["reviewer", [...FAILURES, A_QUESTION], ["tester", "implementer", "reviewer"]],
] as const) {
  for (const { name, agent, reason } of failures) {
    stops(`when the ${role} ${name}`, {
      agents: { [role]: agent },
      reason: new RegExp(`^stopped: the ${role} ${reason}`, "m"),
      ran,
    });
  }
}
stops("when the implementer is done without a commit message", {
  agents: { implementer: { says: "<done>\n</done>" } },
  reason: /^stopped: the implementer failed: \S/m,
  ran: ["tester", "implementer"],
});

test("a run stops when an agent hangs, and does not wait for it", (t) => {
  // Arrange: the agent stays silent until the test cleans up, so that nothing outlives it
  const target = new Target(t, { agents: { tester: { work: "while test -e @root@; do sleep 0.5; done" } } });

  // Act: the time is ample for the start of the fake, which has to speak before it falls silent
  const outcome = target.run(["ABC-001", target.repo], { ASF_LOOP_IDLE_TIMEOUT: "6" });

  // Assert
  assertStopped(target, outcome, /^stopped: the tester failed: \S/m, ["tester"]);
  assertNothingDelivered(target);
});

test("a run stops soon when an agent ends without an answer after a very long text", (t) => {
  // Arrange
  const target = new Target(t, { agents: { tester: { says: "x".repeat(400 * 1024) } } });
  const start = performance.now();

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  const seconds = (performance.now() - start) / 1000;
  assert.ok(seconds < 60, `the run took ${Math.round(seconds)} s`);
  assertStopped(target, outcome, /^stopped: the tester failed: \S/m, ["tester"]);
  assertNothingDelivered(target);
});

test("a run stops when an agent ends on an older commit, and the run's branch keeps its work", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: {
        work: `echo hello > greeting.txt; git add .; git commit -q -m 'the greeting'
          git checkout -q --detach HEAD~1`,
      },
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert: the reason itself names the branch, which the last line of the output does anyway
  const reason = new RegExp(`^stopped: the implementer failed: [^]*${BRANCH}[^]*^logs: `, "m");
  assertStopped(target, outcome, reason, ["tester", "implementer"]);
  assertNothingDelivered(target);
  assert.equal(target.git("log", "-1", "--format=%s", BRANCH), "the greeting\n");
});

for (const [place, leave] of [
  ["on another branch", "git switch -q -c another"],
  ["on a detached HEAD", "git checkout -q --detach"],
] as const) {
  test(`work an agent commits ${place} ahead of the run's branch is delivered`, (t) => {
    // Arrange
    const work = `${leave}; echo hello > greeting.txt; git add .; git commit -q -m 'the greeting'`;
    const target = new Target(t, { agents: { implementer: { work } } });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.deepEqual(target.remoteBranches(), ["develop", BRANCH]);
    assert.equal(target.inRemote("show", `${BRANCH}:greeting.txt`), "hello");
  });
}
