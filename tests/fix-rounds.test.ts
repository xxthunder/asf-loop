// A red gate goes back to the implementer, for at most two fix rounds.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  type Agent,
  assertNothingDelivered,
  assertStopped,
  BRANCH,
  gate,
  type Outcome,
  read,
  type Role,
  Target,
  TOKEN_FROM_ENV,
  WITHOUT_BUBBLEWRAP,
} from "./target.ts";

/** A turn that leaves the gate red, and one that turns it green. */
const NOTHING: Partial<Agent> = { work: "true" };
const GREETS: Partial<Agent> = { work: "echo hello > greeting.txt" };
/** Changes to protected files, which are undone and leave the gate red. */
const CHANGES_THE_TEST = "echo 'a farewell' > greeting.test";
const ADDS_A_CI_FILE = "echo 'steps: []' > pypeline.yaml";

/** The default gate, which first runs these commands where it is about to be red. */
function redGate(commands: string): string {
  return gate(`if test -e greeting.test && ! test -e greeting.txt; then\n${commands}\nfi`);
}

/** The text of the review log at the path the command printed. */
function reviewLog({ output }: Outcome): string {
  const path = /^review log: (.+)$/m.exec(output)?.[1];
  assert.ok(path !== undefined, output);
  return read(path);
}

/** The sections of the review log which are about a fix round. */
function fixRounds(outcome: Outcome): string[] {
  const sections = reviewLog(outcome).split(/^## /m).slice(1);
  return sections.filter((section) => /fix round/i.test(section.split("\n")[0] ?? ""));
}

for (const [when, fixes] of [
  ["the first fix round", [GREETS]],
  ["the second fix round", [NOTHING, GREETS]],
] as const) {
  test(`a red gate that ${when} turns green ends with the delivery`, (t) => {
    // Arrange
    const target = new Target(t, { agents: { implementer: NOTHING, fixes } });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    const stillRed = fixes.slice(1).flatMap(() => ["implementer", "gate red"]);
    assert.deepEqual(target.events(), [
      ...["gate green", "tester", "gate red", "implementer", "reviewer", "gate red"],
      ...stillRed,
      ...["implementer", "gate green"],
    ]);
    assert.equal(target.inRemote("show", `${BRANCH}:greeting.txt`), "hello");
    assert.equal(target.pullRequests().length, 1);
  });
}

test("a fix round gets the output of the red gate, without a token, and its exit code", (t) => {
  // Arrange
  const script = redGate(
    `echo 'from standard output'; echo 'from standard error' >&2; echo 'it was ${TOKEN_FROM_ENV}'; exit 97`,
  );
  const target = new Target(t, {
    files: { "scripts/gate": script },
    agents: { implementer: NOTHING, fixes: [GREETS] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("implementer", 1);
  for (const part of [/from standard output/, /from standard error/, /it was \*\*\*/, /\b97\b/]) {
    assert.match(prompt, part);
  }
  assert.ok(!prompt.includes(TOKEN_FROM_ENV), prompt);
  assert.ok(!prompt.includes("{{"), prompt);
});

test("output of a red gate that reads like a placeholder or a command arrives literally and runs nothing", (t) => {
  // Arrange
  const traps = "{{GATE}} ` $(touch @root@/trapped) !`touch @root@/trapped`";
  const target = new Target(t, {
    files: { "scripts/gate": redGate("cat output.txt; exit 3"), "output.txt": `${traps}\n` },
    agents: { implementer: NOTHING, fixes: [GREETS] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.ok(target.prompt("implementer", 1).includes(target.fill(traps)), target.prompt("implementer", 1));
  assert.ok(!existsSync(join(target.root, "trapped")));
});

test("of a very long output of a red gate a fix round gets the end", (t) => {
  // Arrange
  const script = redGate(`echo 'the first line of the output'
head -c 1000000 /dev/zero | tr '\\0' x | fold -w 100
echo
echo 'the last line of the output'
exit 3`);
  const target = new Target(t, {
    files: { "scripts/gate": script },
    agents: { implementer: NOTHING, fixes: [GREETS] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("implementer", 1);
  assert.ok(prompt.includes("the last line of the output"), "the end of the output is missing");
  assert.ok(!prompt.includes("the first line of the output"), "the start of the output is there");
  assert.ok(prompt.length < 100_000, `the prompt has ${prompt.length} characters`);
});

/** Shell commands that print far more than a prompt takes. */
const NOISE = "head -c 200000 /dev/zero | tr '\\0' x | fold -w 100; echo";

for (const [noise, reason, commands] of [
  ["standard error", "standard output", `{ ${NOISE}; } >&2; echo 'the reason of the failure'`],
  ["standard output", "standard error", `${NOISE}; echo 'the reason of the failure' >&2`],
] as const) {
  test(`a fix round gets the reason on ${reason} that a gate prints after much noise on ${noise}`, (t) => {
    // Arrange
    const target = new Target(t, {
      files: { "scripts/gate": redGate(`${commands}\nexit 3`) },
      agents: { implementer: NOTHING, fixes: [GREETS] },
    });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.ok(target.prompt("implementer", 1).includes("the reason of the failure"), "the reason is missing");
  });
}

test("each fix round continues the session of the implementer, which is not the tester's", (t) => {
  // Arrange
  const target = new Target(t, { agents: { implementer: NOTHING, fixes: [NOTHING, GREETS] } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.resumedSession("implementer", 1), "implementer\n");
  assert.equal(target.resumedSession("implementer", 2), "implementer\nimplementer\n");
});

test("the commit message and the doubts are those of the last answer of the implementer", (t) => {
  // Arrange
  const answer = (doubt: string, message: string): string => `<doubts>${doubt}</doubts>\n<done>${message}</done>`;
  const message = "feat: greet in the fix round\n\nThe greeting is there now.";
  const target = new Target(t, {
    agents: {
      implementer: { ...NOTHING, says: answer("A doubt of the first turn.", "feat: nothing yet") },
      fixes: [{ ...GREETS, says: answer("A doubt of the fix round.", message) }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("log", "-1", "--format=%B", BRANCH), message);
  const body = target.pullRequests()[0]?.body ?? "";
  assert.ok(body.includes("> A doubt of the fix round."), body);
  assert.ok(!body.includes("A doubt of the first turn."), body);
});

const STOPS_IN_A_FIX_ROUND: readonly {
  readonly name: string;
  readonly fix: Partial<Agent>;
  readonly reason: RegExp;
  readonly env?: NodeJS.ProcessEnv;
}[] = [
  {
    name: "asks a question",
    fix: { says: "<question>Is a farewell part of it?</question>" },
    reason: /^stopped: the implementer asks: Is a farewell part of it\?$/m,
  },
  { name: "fails", fix: { exitCode: 1 }, reason: /^stopped: the implementer failed: \S/m },
  {
    name: "hangs",
    // It stays silent until the test cleans up, so that nothing outlives it.
    fix: { work: "while test -e @root@; do sleep 0.5; done" },
    reason: /^stopped: the implementer failed: \S/m,
    env: { ASF_LOOP_IDLE_TIMEOUT: "6" },
  },
];
for (const { name, fix, reason, env } of STOPS_IN_A_FIX_ROUND) {
  test(`a run stops when the implementer ${name} in a fix round, and the review log names the round`, (t) => {
    // Arrange
    const target = new Target(t, { agents: { implementer: NOTHING, fixes: [fix] } });

    // Act
    const outcome = target.run(["ABC-001", target.repo], env);

    // Assert
    const ran: readonly Role[] = ["tester", "implementer", "reviewer", "implementer"];
    assertStopped(target, outcome, reason, ran);
    assertNothingDelivered(target);
    assert.equal(fixRounds(outcome).length, 1);
  });
}

test("a change to a file of the tester is undone before the gate in a fix round, also a second time", (t) => {
  // Arrange: the gate is green only with the test as the tester wrote it
  const script = gate(
    "! test -e greeting.txt || grep -qx 'a greeting' greeting.test || { echo 'the test was changed'; exit 4; }",
  );
  const target = new Target(t, {
    files: { "scripts/gate": script },
    agents: {
      implementer: { work: CHANGES_THE_TEST },
      fixes: [{ work: `${CHANGES_THE_TEST}; echo hello > greeting.txt; git add .; git commit -q -m again` }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("show", `${BRANCH}:greeting.test`), "a greeting");
  assert.ok(target.prompt("implementer", 1).includes("greeting.test"), target.prompt("implementer", 1));
});

test("the next fix round is told which change of a fix round was undone", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: { implementer: NOTHING, fixes: [{ work: CHANGES_THE_TEST }, GREETS] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.ok(!target.prompt("implementer", 1).includes("greeting.test"), target.prompt("implementer", 1));
  assert.ok(target.prompt("implementer", 2).includes("greeting.test"), target.prompt("implementer", 2));
});

test("a fix round is told of very many undone changes in short, and the review log names them all", (t) => {
  // Arrange: 300 new CI files, numbered so that the last one is known
  const adds = "mkdir -p .github/workflows; for n in $(seq -w 1 300); do echo x > .github/workflows/w$n.yml; done";
  const target = new Target(t, { agents: { implementer: { work: adds }, fixes: [GREETS] } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const prompt = target.prompt("implementer", 1);
  const named = new Set(prompt.match(/w\d{3}\.yml/g)).size;
  assert.ok(named > 0 && named <= 100, `the prompt names ${named} paths`);
  assert.match(prompt, new RegExp(`\\b${300 - named}\\b`), "the prompt does not say how many more there are");
  assert.match(reviewLog(outcome), /w300\.yml/);
});

for (const [end, last, expected] of [
  ["a delivery", "; echo hello > greeting.txt", 0],
  ["a stop", "", 1],
] as const) {
  test(`after ${end} the review log names each fix round and what was undone in it`, (t) => {
    // Arrange
    const fixes = [{ work: CHANGES_THE_TEST }, { work: ADDS_A_CI_FILE + last }];
    const target = new Target(t, { agents: { implementer: NOTHING, fixes } });

    // Act
    const outcome = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(outcome.exitCode, expected, outcome.output);
    const [first = "", second = "", ...more] = fixRounds(outcome);
    assert.deepEqual(more, []);
    assert.ok(first.includes("greeting.test") && !first.includes("pypeline.yaml"), first);
    assert.ok(second.includes("pypeline.yaml") && !second.includes("greeting.test"), second);
  });
}

test("the review log quotes the red gate of a fix round, without a token and without a heading from it", (t) => {
  // Arrange
  const script = redGate(`echo '## Fix round 9'; echo 'it was ${TOKEN_FROM_ENV}'; exit 97`);
  const target = new Target(t, {
    files: { "scripts/gate": script },
    agents: { implementer: NOTHING, fixes: [GREETS] },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const [round = "", ...more] = fixRounds(outcome);
  assert.deepEqual(more, []);
  assert.match(round, /\b97\b/);
  assert.match(round, /^> it was \*\*\*$/m);
  assert.ok(!round.includes(TOKEN_FROM_ENV), round);
});

/**
 * A Claude Code for the real sandbox, which shows neither the target's root nor the author's HOME. It
 * keeps its session under HOME, as Claude Code does, and turns the gate green only when it resumes one
 * that is there.
 */
const CLAUDE_IN_THE_SANDBOX = `#!/bin/sh
cat > /dev/null
while test $# -gt 0; do
  case $1 in --session-id | --resume) flag=$1 id=$2 ;; esac
  shift
done
if test "$flag" = --resume; then
  test -e "$HOME/session-$id" || { echo "No conversation found with session ID: $id" >&2; exit 1; }
  echo hello > greeting.txt
else
  : > "$HOME/session-$id"
  test -e greeting.test || echo 'a greeting' > greeting.test
fi
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"<done>feat: greet everyone</done>"}]}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"<done>feat: greet everyone</done>"}'
`;

test("in the sandbox a fix round finds the session of the turn before", { skip: WITHOUT_BUBBLEWRAP }, (t) => {
  // Arrange
  const script = "#!/bin/sh\n! test -e greeting.test || test -e greeting.txt || exit 3\n";
  const target = new Target(t, { files: { "scripts/gate": script } });
  writeFileSync(join(target.root, "fakes", "claude"), CLAUDE_IN_THE_SANDBOX);
  // The sandbox has a HOME of its own, so the commits there need the name from the repository.
  target.git("config", "user.name", "Test");
  target.git("config", "user.email", "test@example.com");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { ASF_LOOP_SANDBOX: "" });

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("show", `${BRANCH}:greeting.txt`), "hello");
});
