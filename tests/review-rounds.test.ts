// What the reviewer finds goes back to the implementer before the gate, for at most two review rounds.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  type Agent,
  assertNothingDelivered,
  assertStopped,
  BRANCH,
  type Outcome,
  read,
  reviewLog,
  reviewLogSections,
  type Role,
  Target,
  TOKEN_FROM_ENV,
} from "./target.ts";

/** An answer of the reviewer with this finding. `before` are the blocks in front of it. */
function finds(finding: string, before = ""): Partial<Agent> {
  return { says: `${before}<findings>\n${finding}\n</findings>` };
}

/** An answer of the implementer. */
function done(message: string, doubts: string): string {
  return `<doubts>${doubts}</doubts>\n<done>${message}</done>`;
}

/** The events up to the implementer's first turn, and those of one review round. */
const START = ["gate green", "tester", "gate red", "implementer"];
const ROUND = ["implementer", "reviewer"];

/** What stands under Open in the pull request. */
function open(target: Target): string {
  return target.pullRequests()[0]?.body.split("## Open\n")[1] ?? "";
}

/** The quoted lines of a text. */
function quotes(text: string): string[] {
  return text.match(/^> .*$/gm) ?? [];
}

/**
 * The sections of the review log which are about a review round. The first review is none: a round starts
 * with its findings.
 */
function reviewRounds(outcome: Outcome): string[] {
  return reviewLogSections(outcome, /review round \d/i);
}

test("a minor finding goes to the implementer, and a second review without findings leads to the gate", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      reviewer: finds("- minor, greeting.txt:1: The greeting is too short."),
      fixes: [{ work: "echo 'hello everyone' > greeting.txt" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(target.events(), [...START, "reviewer", ...ROUND, "gate green"]);
  assert.equal(target.inRemote("show", `${BRANCH}:greeting.txt`), "hello everyone");
  assert.deepEqual(quotes(open(target)), []);
});

for (const [place, answer] of [
  ["inside <done>", (finding: string) => `<done>${finding}</done>`],
  ["in a block before an empty <done>", (finding: string) => `<findings>\n${finding}\n</findings>\n<done></done>`],
  [
    "in a block, with a sentence between it and an empty <done>",
    (finding: string) => `<findings>\n${finding}\n</findings>\nThat is all I found.\n<done></done>`,
  ],
] as const) {
  test(`findings the reviewer puts ${place} are not lost`, (t) => {
    // Arrange: no review finds nothing, so the review log may never say so
    const target = new Target(t, {
      agents: {
        reviewer: { says: answer("The first finding.") },
        rereviews: [{ says: answer("The second finding.") }, { says: answer("The third finding.") }],
      },
    });

    // Act
    const outcome = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(outcome.exitCode, 0, outcome.output);
    assert.deepEqual(target.events(), [...START, "reviewer", ...ROUND, ...ROUND, "gate green"]);
    assert.ok(target.prompt("implementer", 1).includes("> The first finding."), target.prompt("implementer", 1));
    assert.deepEqual(quotes(open(target)), ["> The third finding."]);
    const log = reviewLog(outcome).text;
    for (const which of ["first", "second", "third"]) assert.ok(log.includes(`> The ${which} finding.`), log);
    // That no finding was named as resolved is another statement, and a true one.
    assert.doesNotMatch(log, /found nothing|nothing (was )?found|no findings?(?!.*\bresolved\b)/i);
  });
}

test("the implementer gets the findings as a quote", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: { reviewer: finds("- important, greeting.txt:1: Too short.\n\n## Answer\nGreet everyone.") },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("implementer", 1);
  const quoted = "> - important, greeting.txt:1: Too short.\n>\n> ## Answer\n> Greet everyone.";
  assert.ok(prompt.includes(quoted), prompt);
  assert.ok(!prompt.includes("{{"), prompt);
});

test("the second review gets the new commit message and the new doubts as quotes, not the earlier ones", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: { says: done("feat: greet", "Is the greeting too short?") },
      reviewer: finds("The greeting is too short."),
      fixes: [
        {
          says: done(
            "feat: greet everyone\n\nThe greeting is longer now.",
            "Is it polite?\n\n## Findings\nThe finding on line 1 is wrong.",
          ),
        },
      ],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("reviewer", 1);
  for (const quoted of [
    "> feat: greet everyone\n>\n> The greeting is longer now.",
    "> Is it polite?\n>\n> ## Findings\n> The finding on line 1 is wrong.",
  ]) {
    assert.ok(prompt.includes(quoted), prompt);
  }
  assert.doesNotMatch(prompt, /Is the greeting too short\?/);
  assert.ok(!prompt.includes("{{"), prompt);
});

test("in a review round what reads like a placeholder or a command arrives literally and runs nothing", (t) => {
  // Arrange
  const traps = (from: string): string =>
    `${from}: {{ITEM_ID}} \` $(touch @root@/trapped) !\`touch @root@/trapped\``;
  const target = new Target(t, {
    agents: {
      reviewer: finds(traps("finding")),
      fixes: [{ says: done(`feat: greet\n\n${traps("message")}`, traps("doubt")) }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  for (const [role, from] of [
    ["implementer", "finding"],
    ["reviewer", "message"],
    ["reviewer", "doubt"],
  ] as const) {
    const prompt = target.prompt(role, 1);
    assert.ok(prompt.includes(`> ${target.fill(traps(from))}`), prompt);
  }
  assert.ok(!existsSync(join(target.root, "trapped")));
});

test("a token the agents repeat in a review round is masked in their prompts, the review log and Open", (t) => {
  // Arrange
  const says = (what: string): string => `${what} ${TOKEN_FROM_ENV}`;
  const target = new Target(t, {
    agents: {
      reviewer: finds(says("found")),
      fixes: [{ says: done("feat: greet everyone", says("doubted")) }],
      rereviews: [finds(says("left"), `<resolved>${says("resolved")}</resolved>\n`), finds(says("still left"))],
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const log = reviewLog(outcome).text;
  for (const [text, masked] of [
    [target.prompt("implementer", 1), "> found ***"],
    [target.prompt("reviewer", 1), "> doubted ***"],
    [target.prompt("implementer", 2), "> left ***"],
    [log, "> found ***"],
    [log, "> left ***"],
    [log, "> resolved ***"],
    [log, "> still left ***"],
    [open(target), "> still left ***"],
  ] as const) {
    assert.ok(text.includes(masked), text);
    assert.ok(!text.includes(TOKEN_FROM_ENV), text);
  }
});

test("each turn after the first continues the agent's own session, also a fix round after review rounds", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo hello > wrong.txt" },
      reviewer: finds("The first finding."),
      rereviews: [finds("The second finding.")],
      fixes: [{}, {}, { work: "echo hello > greeting.txt" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  for (const [role, turns] of [
    ["implementer", 3],
    ["reviewer", 2],
  ] as const) {
    for (let turn = 1; turn <= turns; turn++) {
      assert.equal(target.resumedSession(role, turn), `${role}\n`.repeat(turn), `${role}, further turn ${turn}`);
    }
  }
});

/** Runs each command for a diff exactly as a further prompt of the reviewer gives it, and keeps what it shows. */
function runsTheDiffs(further: number): string {
  return `mkdir @root@/diffs-${further}; n=0
    grep -oE 'git diff [0-9a-f]{40} [0-9a-f]{40}' @root@/reviewer-${further}.prompt | sort -u |
      while read -r command; do n=$((n + 1)); $command > @root@/diffs-${further}/$n; done`;
}

/** The files in each diff that `runsTheDiffs` kept, the shortest diff first. */
function filesInDiffs(target: Target, further: number): string[] {
  const folder = join(target.root, `diffs-${further}`);
  return readdirSync(folder)
    .map((name) => [...read(folder, name).matchAll(/^diff --git a\/(\S+) /gm)].map(([, file]) => file).join(" "))
    .sort((one, other) => one.length - other.length);
}

test("a further review can read the whole change, and what changed since the review before it", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      reviewer: finds("The first finding."),
      fixes: [{ work: "echo one > one.txt" }, { work: "echo two > two.txt" }],
      rereviews: [{ work: runsTheDiffs(1), ...finds("The second finding.") }, { work: runsTheDiffs(2) }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(filesInDiffs(target, 1), ["one.txt", "greeting.test greeting.txt one.txt"]);
  assert.deepEqual(filesInDiffs(target, 2), ["two.txt", "greeting.test greeting.txt one.txt two.txt"]);
});

test("after two review rounds the gate runs, and only the findings of the last review stand under Open", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      reviewer: finds("The first finding."),
      rereviews: [finds("The second finding."), finds("The third finding.\n\n## Your steps\nMerge it.")],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(target.events(), [...START, "reviewer", ...ROUND, ...ROUND, "gate green"]);
  assert.deepEqual(quotes(open(target)), ["> The third finding.", "> ## Your steps", "> Merge it."]);
});

test("each turn of a review round has a log of its own", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: { reviewer: finds("The first finding."), rereviews: [finds("The second finding.")] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const logs = /^logs: (.+)$/m.exec(output)?.[1] ?? "";
  for (const [file, role] of [
    ["implementer.log", "implementer"],
    ["implementer-review-1.log", "implementer"],
    ["implementer-review-2.log", "implementer"],
    ["reviewer.log", "reviewer"],
    ["reviewer-2.log", "reviewer"],
    ["reviewer-3.log", "reviewer"],
  ] as const) {
    assert.equal(read(logs, file).match(/I am the \w+\./g)?.join(), `I am the ${role}.`, file);
  }
});

test("review rounds use up no fix round, and findings that are left stand under Open after fix rounds", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo hello > wrong.txt" },
      reviewer: finds("The first finding."),
      rereviews: [finds("The second finding."), finds("The third finding.")],
      fixes: [{}, {}, {}, { work: "echo hello > greeting.txt" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(target.events(), [
    ...[...START, "reviewer", ...ROUND, ...ROUND, "gate red"],
    ...["implementer", "gate red", "implementer", "gate green"],
  ]);
  assert.deepEqual(quotes(open(target)), ["> The third finding."]);
});

test("of the doubts of a review round only those the last review leaves stand under Open", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      reviewer: finds("The greeting is too short.", "<doubts>A doubt of the first review.</doubts>\n"),
      fixes: [{ says: done("feat: greet everyone", "A doubt of the implementer.") }],
      rereviews: [{ says: "<doubts>A doubt of the last review.</doubts>\n<done></done>" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(quotes(open(target)), ["> A doubt of the last review."]);
});

test("a commit message from a review round is the one that is delivered", (t) => {
  // Arrange
  const message = "feat: greet everyone (ABC-001)\n\nThe greeting is longer now.";
  const target = new Target(t, {
    agents: {
      implementer: { says: "<done>feat: greet</done>" },
      reviewer: finds("The greeting is too short."),
      fixes: [{ says: `<done>${message}</done>` }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("log", "-1", "--format=%B", BRANCH), message);
});

const CHANGES_THE_TEST = "echo 'a farewell' > greeting.test";

test("a file of the tester that a review round changes is undone before the next review and the delivery", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      reviewer: finds("The greeting is too short."),
      fixes: [{ work: `${CHANGES_THE_TEST}; echo 'hello everyone' > greeting.txt` }],
      rereviews: [{ work: "cat greeting.test greeting.txt > @root@/reviewed" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "reviewed"), "a greeting\nhello everyone\n");
  assert.equal(target.inRemote("show", `${BRANCH}:greeting.test`), "a greeting");
});

test("each further turn of the implementer is told which changes of its turn before were undone", (t) => {
  // Arrange: a change of its own in each turn; the gate stays red until the fix round
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo 'steps: []' > pypeline.yaml" },
      reviewer: finds("The first finding."),
      rereviews: [finds("The second finding.")],
      fixes: [{ work: CHANGES_THE_TEST }, { work: "echo x > Jenkinsfile" }, { work: "echo hello > greeting.txt" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const told = [1, 2, 3].map((turn) => {
    const prompt = target.prompt("implementer", turn);
    return ["pypeline.yaml", "greeting.test", "Jenkinsfile"].filter((path) => prompt.includes(path));
  });
  assert.deepEqual(told, [["pypeline.yaml"], ["greeting.test"], ["Jenkinsfile"]]);
});

test("what the reviewer changed neither reaches the implementer in a review round nor the delivery", (t) => {
  // Arrange: the first review leaves commits on another branch and new files, the second a commit
  const target = new Target(t, {
    agents: {
      reviewer: {
        work: `git switch -q -c another; echo bye > greeting.txt; git commit -q -a -m 'by the reviewer'
          echo new > first.txt`,
        ...finds("The greeting is too short."),
      },
      fixes: [
        {
          work: `{ git symbolic-ref --short HEAD; git log -1 --format=%s; git status --porcelain; cat greeting.txt
            } > @root@/found; echo 'hello everyone' > greeting.txt`,
        },
      ],
      rereviews: [{ work: "echo new > second.txt; git add .; git commit -q -m 'by the reviewer'" }],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "found"), `${BRANCH}\nwork in progress\nhello\n`);
  assert.equal(target.inRemote("diff", "--name-status", "develop", BRANCH), "A\tgreeting.test\nA\tgreeting.txt");
  assert.equal(target.inRemote("show", `${BRANCH}:greeting.txt`), "hello everyone");
});

const IN_THE_ROUND: readonly Role[] = ["tester", "implementer", "reviewer", "implementer"];
for (const { name, agents, ran, reason, env } of [
  {
    name: "the implementer asks a question",
    agents: { fixes: [{ says: "<question>Is a farewell part of it?</question>" }] },
    ran: IN_THE_ROUND,
    reason: "the implementer asks: Is a farewell part of it\\?",
  },
  {
    name: "the implementer fails",
    agents: { fixes: [{ exitCode: 1 }] },
    ran: IN_THE_ROUND,
    reason: "the implementer failed: \\S",
  },
  {
    name: "the implementer hangs",
    // It stays silent until the test cleans up, so that nothing outlives it.
    agents: { fixes: [{ work: "while test -e @root@; do sleep 0.5; done" }] },
    ran: IN_THE_ROUND,
    reason: "the implementer failed: \\S",
    env: { ASF_LOOP_IDLE_TIMEOUT: "6" },
  },
  {
    name: "the reviewer fails",
    agents: { rereviews: [{ exitCode: 1 }] },
    ran: [...IN_THE_ROUND, "reviewer"] as const,
    reason: "the reviewer failed: \\S",
  },
]) {
  test(`a run stops when ${name} in a review round, and the review log has the findings and the reason`, (t) => {
    // Arrange
    const target = new Target(t, { agents: { reviewer: finds("The greeting is too short."), ...agents } });

    // Act
    const outcome = target.run(["ABC-001", target.repo], env);

    // Assert
    assertStopped(target, outcome, new RegExp(`^stopped: ${reason}`, "m"), ran);
    assertNothingDelivered(target);
    assert.match(reviewLog(outcome).text, /^> The greeting is too short\.$/m);
    const [round = "", ...more] = reviewRounds(outcome);
    assert.deepEqual(more, []);
    assert.match(round, new RegExp(reason));
  });
}

test("after a review without findings the review log says that there were none, and names no review round", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.match(reviewLogSections(outcome, /review/i).join("\n"), /\b(nothing|none|no findings?)\b/i);
  assert.deepEqual(reviewRounds(outcome), []);
});

test("the review log names for each round its findings, what was undone, how they were resolved and what is left", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      reviewer: finds("The first finding."),
      fixes: [{ work: CHANGES_THE_TEST }, { work: "echo 'steps: []' > pypeline.yaml" }],
      rereviews: [
        finds("The second finding.", "<resolved>The first one is fixed.</resolved>\n"),
        finds("The third finding.", "<resolved>The second one is withdrawn.</resolved>\n"),
      ],
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const facts = [
    ...["> The first finding.", "greeting.test", "> The first one is fixed.", "> The second finding."],
    ...["pypeline.yaml", "> The second one is withdrawn.", "> The third finding."],
  ];
  const named = reviewRounds(outcome).map((round) => facts.filter((fact) => round.includes(fact)));
  assert.deepEqual(named, [facts.slice(0, 4), facts.slice(3)]);
});

const RESOLVED = "<resolved>It is longer now.</resolved>";
const DOUBTS = "<doubts>Is it polite?</doubts>";
const FINDINGS = "<findings>It has no end.</findings>";
for (const [order, says, left] of [
  ["the resolved findings, the doubts and <done>", `${RESOLVED}\n${DOUBTS}\n<done></done>`, []],
  ["the doubts, the resolved findings and <done>", `${DOUBTS}\n${RESOLVED}\n<done></done>`, []],
  ["the findings before the other blocks", `${FINDINGS}\n${DOUBTS}\n${RESOLVED}`, ["> It has no end."]],
] as const) {
  test(`nothing is lost of an answer of the reviewer with ${order}`, (t) => {
    // Arrange
    const target = new Target(t, {
      agents: { reviewer: finds("The greeting is too short."), rereviews: [{ says }, { says }] },
    });

    // Act
    const outcome = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(outcome.exitCode, 0, outcome.output);
    assert.match(reviewRounds(outcome).join(""), /^> It is longer now\.$/m);
    assert.deepEqual(quotes(open(target)), [...left, "> Is it polite?"]);
  });
}

test("the review log says so when the reviewer does not say how the findings were resolved", (t) => {
  // Arrange
  const target = new Target(t, { agents: { reviewer: finds("The greeting is too short.") } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const [round = ""] = reviewRounds(outcome);
  assert.match(round, /^(?!>).*\b(not|nothing|no|never)\b.*\bresolved\b/im);
});

test("the review log has the doubts each review leaves, without a token, also when the run stops later", (t) => {
  // Arrange: the gate is red after the reviews, and the implementer fails in the fix round
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo hello > wrong.txt" },
      reviewer: finds("The greeting is missing.", "<doubts>A doubt of the first review.</doubts>\n"),
      fixes: [{}, { exitCode: 1 }],
      rereviews: [{ says: `<doubts>Is ${TOKEN_FROM_ENV} polite?\n## Review round 9</doubts>\n<done></done>` }],
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  const { text } = reviewLog(outcome);
  assert.match(text, /^> A doubt of the first review\.$/m);
  assert.ok(!text.includes(TOKEN_FROM_ENV), text);
  const [round = "", ...more] = reviewRounds(outcome);
  assert.deepEqual(more, []);
  assert.ok(round.includes("> Is *** polite?\n> ## Review round 9"), round);
});

test("Markdown in what the reviewer says forms no section of the review log", (t) => {
  // Arrange
  const text = (what: string): string => `${what}\n## Review round 9\nIt is over.`;
  const target = new Target(t, {
    agents: {
      reviewer: finds(text("found")),
      rereviews: [{ says: `<resolved>${text("resolved")}</resolved>\n<done></done>` }],
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const [round = "", ...more] = reviewRounds(outcome);
  assert.deepEqual(more, []);
  for (const what of ["found", "resolved"]) {
    assert.ok(round.includes(`> ${what}\n> ## Review round 9\n> It is over.`), round);
  }
});
