// Each step of a run has a log of its own in the author's checkout, and the terminal says which step begins and ends
// and which command follows the run.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { on, once } from "node:events";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  type Agent,
  assertLogs,
  type Background,
  BRANCH,
  filesOfRun,
  gate,
  inBackground,
  logFolder,
  namedLog,
  type Outcome,
  PULL_REQUEST_URL,
  read,
  type Role,
  stepLog,
  stepLogs,
  Target,
  TOKEN_FROM_ENV,
  until,
} from "./target.ts";

const FINDS: Partial<Agent> = { says: "<findings>\nThe greeting is too short.\n</findings>" };
/** The logs of a run without findings. */
const WITHOUT_FINDINGS = [
  "01-sandbox.log",
  "02-gate-base.log",
  "03-tester.log",
  "04-gate-tests.log",
  "05-implementer.log",
  "06-reviewer.log",
  "07-gate-final.log",
  "08-delivery.log",
];
/** A tester that ends the run after the first gate. */
const ASKS: Partial<Agent> = { work: "true", says: "<question>Which language?</question>" };

/** What the fake of Claude Code says first. */
function introduction(role: Role): string {
  return `I am the ${role}. First I read what is there, then I do my part of the work, and then I say what came of it.`;
}

/** The lines of a step's log without their times, which each of them has to begin with. */
function lines(outcome: Pick<Outcome, "output">, step: string): string[] {
  const stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z /;
  return stepLog(outcome, step).replace(/\n$/, "").split("\n").map((line) => {
    assert.match(line, stamp, `${step}: ${JSON.stringify(line)}`);
    return line.replace(stamp, "");
  });
}

/** The first and the last line of a step's log are those that say that it begins and what came of it. */
function assertBeginsAndEnds(log: readonly string[], step: string, result: string): void {
  assert.equal(log[0], `step ${step}: begins`);
  const last = log.at(-1) ?? "";
  assert.ok(last.startsWith(`step ${step}: ${result} after `), last);
  assert.match(last, / after \d+ s$/);
}

test("a run without findings leaves a numbered log for each step, the review log and nothing it worked with", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.deepEqual(filesOfRun(outcome), [...WITHOUT_FINDINGS, "review.md"]);
});

test("a review round adds a log for the implementer and one for the reviewer", (t) => {
  // Arrange
  const target = new Target(t, { agents: { reviewer: FINDS } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.deepEqual(stepLogs(outcome), [
    ...WITHOUT_FINDINGS.slice(0, 6),
    "07-implementer-review-1.log",
    "08-reviewer-review-1.log",
    "09-gate-final.log",
    "10-delivery.log",
  ]);
});

test("a fix round adds a log for the implementer and one for the gate", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: { implementer: { work: "true" }, fixes: [{ work: "echo hello > greeting.txt" }] },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.deepEqual(stepLogs(outcome), [
    ...WITHOUT_FINDINGS.slice(0, 7),
    "08-implementer-fix-1.log",
    "09-gate-fix-1.log",
    "10-delivery.log",
  ]);
});

for (const [colour, exitCode, result] of [
  ["green", 0, "green"],
  ["red", 3, "red (exit code 3)"],
] as const) {
  test(`the log of a ${colour} gate has the command, all the gate printed and the exit code`, (t) => {
    // Arrange: more than 64 KiB, an empty line, both streams and a last line without a line break
    const script = `#!/bin/sh
echo 'the first words'
seq 20000
echo
echo 'from standard error' >&2
printf 'the last words'
exit ${exitCode}
`;
    const rules = "## Closed loop\n\n- **Gate**: `scripts/gate --every-check`\n";
    const target = new Target(t, { files: { "AGENTS.md": rules, "scripts/gate": script }, agents: { tester: ASKS } });

    // Act
    const outcome = target.run(["ABC-001", target.repo]);

    // Assert
    const log = lines(outcome, "gate-base");
    assertBeginsAndEnds(log, "2, gate-base", result);
    const printed = [
      "the first words",
      ...Array.from({ length: 20_000 }, (_, index) => `${index + 1}`),
      "",
      "from standard error",
      "the last words",
    ];
    const start = log.indexOf("the first words");
    assert.notEqual(start, -1, log.slice(0, 5).join("\n"));
    const found = log.slice(start, start + printed.length);
    // Not with `deepEqual`, which would print all of it.
    const wrong = printed.findIndex((line, index) => line !== found[index]);
    assert.equal(wrong, -1, `line ${wrong} of the output is ${found[wrong]} instead of ${printed[wrong]}`);
    const before = log.slice(0, start).join("\n");
    assert.ok(before.includes("scripts/gate --every-check"), before);
    const after = log.slice(start + printed.length).join("\n");
    assert.match(after, new RegExp(`exit code\\b\\D*\\b${exitCode}\\b`), after);
  });
}

test("the log of the delivery names the commit, the branch and the pull request", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const log = lines(outcome, "delivery");
  assertBeginsAndEnds(log, "8, delivery", "delivered");
  const commit = target.inRemote("rev-parse", BRANCH);
  const text = log.slice(1, -1).join("\n");
  for (const part of [commit, BRANCH, PULL_REQUEST_URL]) assert.ok(text.includes(part), `${part} is not in: ${text}`);
});

test("after a refused push the log of the delivery has the message of the remote, and the stop names it", (t) => {
  // Arrange: the item is In Progress already, so that the delivery is the first push
  const target = new Target(t, { items: [{ id: "ABC-001", status: "In Progress" }] });
  target.refusePushes("the disk is full");

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  const log = lines(outcome, "delivery");
  assertBeginsAndEnds(log, "8, delivery", "failed");
  assert.match(log.slice(1, -1).join("\n"), /the disk is full/);
  assert.equal(namedLog(outcome), join(logFolder(outcome), "08-delivery.log"));
});

test("the log of an agent has everything it said, between the lines that it begins and what came of it", (t) => {
  // Arrange
  const message = "feat: greet everyone\n\nThe greeting is in greeting.txt.";
  // Long enough to reach the log as a message of its own, as the comment in the fake says.
  const saysFirst = "I look at the test, which wants a greeting for everyone, and then I write that greeting down.";
  const target = new Target(t, {
    agents: {
      implementer: { saysFirst, says: `<done>${message}</done>` },
      reviewer: FINDS,
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  for (const [name, number, result, ...said] of [
    ["tester", 3, "done", introduction("tester"), "<done></done>"],
    [
      ...["implementer", 5, "done", introduction("implementer"), saysFirst],
      ...["<done>feat: greet everyone", "", "The greeting is in greeting.txt.</done>"],
    ],
    ["reviewer", 6, "findings", introduction("reviewer"), "The greeting is too short."],
    ["implementer-review-1", 7, "done", introduction("implementer")],
    ["reviewer-review-1", 8, "no findings", introduction("reviewer"), "<done></done>"],
  ]) {
    const log = lines(outcome, `${name}`);
    assertBeginsAndEnds(log, `${number}, ${name}`, `${result}`);
    for (const line of said) assert.ok(log.includes(`${line}`), `${JSON.stringify(line)} is not in: ${log.join("\n")}`);
  }
});

test("the log of an agent has its calls of Bash, without a token, and the size of its context window", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: { tester: { ...ASKS, saysFirst: "I look around.", calls: `echo ${TOKEN_FROM_ENV}` } },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.deepEqual(lines(outcome, "tester").slice(1, -2), [
    introduction("tester"),
    "I look around.",
    "Bash(echo ***)",
    "<question>Which language?</question>",
    "Context window: 13k",
  ]);
});

test("the log of each turn of the implementer names the file whose change was undone, and so does that of the run", (t) => {
  // Arrange: the first turn changes the gate, and the one of the review round the test of the tester
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo 'exit 0' > scripts/gate; echo hello > greeting.txt" },
      reviewer: FINDS,
      fixes: [{ work: "echo 'a farewell' > greeting.test" }],
    },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  const all = read(logFolder(outcome), "run.log").split("\n");
  for (const [step, path] of [
    ["5, implementer", "scripts/gate"],
    ["7, implementer-review-1", "greeting.test"],
  ] as const) {
    const name = step.slice(3);
    assertBeginsAndEnds(lines(outcome, name), step, "done");
    const log = stepLog(outcome, name);
    const told = log.split("\n").filter((line) => /\bundone\b/.test(line) && line.includes(path));
    assert.equal(told.length, 1, `not one line says that the change to ${path} was undone: ${log}`);
    assert.equal(all.filter((line) => line === told[0]).length, 1, all.join("\n"));
  }
});

test("a stop on a red base names the log of that gate", (t) => {
  // Arrange
  const target = new Target(t, { files: { "scripts/gate": "#!/bin/sh\necho 'two tests failed'\nexit 3\n" } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  assert.match(outcome.output, /^stopped: [^]*^log: /m);
  assert.equal(namedLog(outcome), join(logFolder(outcome), "02-gate-base.log"));
  assert.ok(lines(outcome, "gate-base").includes("two tests failed"));
});

test("a stop on a question of the tester names its log, which has the reason before the result", (t) => {
  // Arrange
  const target = new Target(t, { agents: { tester: ASKS } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 1, outcome.output);
  assert.match(outcome.output, /^stopped: the tester asks: Which language\?\n[^]*^log: /m);
  assert.equal(namedLog(outcome), join(logFolder(outcome), "03-tester.log"));
  const log = lines(outcome, "tester");
  assertBeginsAndEnds(log, "3, tester", "failed");
  assert.match(log.at(-2) ?? "", /the tester asks: Which language\?/);
});

test("the terminal shows where the logs are and then each step as it begins and ends, and standard output the link", (t) => {
  // Arrange: one step takes long enough for a time that is not 0
  const work = "sleep 1; echo hello > greeting.txt";
  const target = new Target(t, { agents: { implementer: { work }, reviewer: FINDS } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(outcome.stdout, `${PULL_REQUEST_URL}\n`);
  const shown = outcome.output.split("\n").filter((line) => /^(step \d|logs: )/.test(line));
  assert.deepEqual(
    shown.map((line) => line.replace(/ after \d+ s$/, "")),
    [
      `logs: ${logFolder(outcome)}`,
      ...[
        ["1, sandbox", "ready"],
        ["2, gate-base", "green"],
        ["3, tester", "done"],
        ["4, gate-tests", "red (exit code 3)"],
        ["5, implementer", "done"],
        ["6, reviewer", "findings"],
        ["7, implementer-review-1", "done"],
        ["8, reviewer-review-1", "no findings"],
        ["9, gate-final", "green"],
        ["10, delivery", "delivered"],
      ].flatMap(([step, result]) => [`step ${step}: begins`, `step ${step}: ${result}`]),
      `logs: ${logFolder(outcome)}`,
    ],
  );
  const ends = shown.filter((line) => / after \d+ s$/.test(line));
  assert.equal(ends.length, 10, ends.join("\n"));
  assert.match(ends[4] ?? "", / after [1-9]\d* s$/);
  assert.deepEqual(ends, stepLogs(outcome).map((file) => lines(outcome, file.slice(3, -4)).at(-1)));
});

test("the logs are at the top of the author's checkout, and neither git there nor the delivery has them", (t) => {
  // Arrange
  const target = new Target(t);

  // Act: the path of the repository can be that of a folder in it
  const { exitCode, output } = target.run(["ABC-001", join(target.repo, "docs")]);

  // Assert
  assert.equal(exitCode, 0, output);
  assertLogs(target, output, ["tester", "implementer", "reviewer"]);
  assert.equal(read(target.repo, ".asf-loop", ".gitignore").trim(), "*");
  assert.equal(target.git("status", "--porcelain"), "");
  const delivered = target.inRemote("ls-tree", "-r", "--name-only", BRANCH).split("\n");
  assert.deepEqual(delivered.filter((path) => path.includes(".asf-loop")), []);
});

test("a second run of an item leaves the logs of the first one as they were", (t) => {
  // Arrange: the author takes back the first run, and the fakes forget it
  const target = new Target(t);
  const folder = logFolder(target.run(["ABC-001", target.repo]));
  const content = (): unknown => readdirSync(folder).sort().map((name) => [name, read(folder, name)]);
  const before = content();
  target.git("worktree", "remove", "--force", target.worktree("ABC-001"));
  target.git("branch", "-D", BRANCH);
  target.git("push", "-q", "origin", "--delete", BRANCH);
  for (const role of ["tester", "implementer", "reviewer"]) rmSync(join(target.notes, `${role}.prompt`));

  // Act
  const second = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(second.exitCode, 0, second.output);
  assert.deepEqual(content(), before);
  assert.deepEqual(
    readdirSync(join(target.repo, ".asf-loop", "abc-001")).sort(),
    [basename(folder), basename(logFolder(second))].sort(),
  );
  assert.deepEqual(stepLogs(second), WITHOUT_FINDINGS);
});

test("a token a gate prints is masked in its log", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate(`echo 'it was ${TOKEN_FROM_ENV}'`) },
    agents: { tester: ASKS },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  const log = lines(outcome, "gate-base");
  assert.ok(log.includes("it was ***"), log.join("\n"));
  assert.ok(!log.join("\n").includes(TOKEN_FROM_ENV), log.join("\n"));
});

test("while an agent still works, the terminal names its step and its log has what it said, without a token", async (t) => {
  // Arrange: the agent works until the file is gone, which the cleanup of the target sees to
  const work = "touch @root@/works; while test -e @root@/works; do sleep 0.2; done";
  const saysFirst = `it is ${TOKEN_FROM_ENV}`;
  const target = new Target(t, { agents: { tester: { work, saysFirst } } });

  // Act
  const background = inBackground(t, target);
  const { run, said } = background;
  await until("the agent works", background, () => existsSync(join(target.root, "works")));
  const log = (): string => stepLog({ output: said() }, "tester");
  await until("the log has what the agent said", background, () => /it is /.test(log()));
  const during = lines({ output: said() }, "tester");

  // Assert
  assert.match(said(), /^step 3, tester: begins$/m);
  assert.deepEqual(during, ["step 3, tester: begins", introduction("tester"), "it is ***"]);
  assert.equal(run.exitCode, null);
});

test("an interrupt in a gate leaves its log with what it printed and the result, and the stop names it", async (t) => {
  // Arrange: the gate works until the file is gone, which the cleanup of the target sees to
  const holds = `echo 'before the interrupt'; sleep 0.5; touch @root@/works
while test -e @root@/works; do sleep 0.2; done`;
  const target = new Target(t, { files: { "scripts/gate": gate(holds) } });
  const background = inBackground(t, target);
  const { run, said } = background;
  await until("the gate works", background, () => existsSync(join(target.root, "works")));

  // Act
  run.kill("SIGINT");
  await once(run, "close", { signal: AbortSignal.timeout(20_000) });

  // Assert
  const outcome = { output: said() };
  assert.equal(run.exitCode, 1, said());
  const log = lines(outcome, "gate-base");
  assertBeginsAndEnds(log, "2, gate-base", "interrupted");
  assert.ok(log.includes("before the interrupt"), log.join("\n"));
  assert.ok(said().split("\n").includes(log.at(-1) ?? ""), said());
  assert.match(said(), /^stopped: .*interrupted[^]*^log: /m);
  assert.equal(namedLog(outcome), join(logFolder(outcome), "02-gate-base.log"));
});

/** An implementer that works until the file `works` is gone, and then does what the default one does. */
const WORKS_UNTIL_TOLD: Partial<Agent> = {
  work: "touch @root@/works; while test -e @root@/works; do sleep 0.1; done; echo hello > greeting.txt",
};

/** The command that the terminal shows for following the run, right after the folder of the logs. */
function commandToFollow(output: string): string {
  const command = /^logs: .+\nfollow: (.+)\n/m.exec(output)?.[1];
  assert.ok(command !== undefined, `no line after the folder of the logs says how to follow the run: ${output}`);
  return command;
}

/** The same for a run in the background, as soon as it is shown. */
async function shownCommand({ run, said }: Background): Promise<string> {
  assert.ok(run.stderr);
  for await (const _ of on(run.stderr, "data", { close: ["end"], signal: AbortSignal.timeout(30_000) })) {
    if (/^logs: .+\n.+\n/m.test(said())) break;
  }
  return commandToFollow(said());
}

interface Follower {
  /** What it has printed on standard output so far. */
  readonly printed: () => string;
  /** Waits until it has ended by itself, and fails when it does not. */
  readonly ends: () => Promise<void>;
}

/** Runs the command that follows a run, as the author does: in a shell that is somewhere else. */
function follow(t: TestContext, target: Target, command: string): Follower {
  // In a process group of its own, so that what the shell starts can be killed with it.
  const shell = spawn("sh", ["-c", command], { cwd: target.root, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let printed = "";
  let complained = "";
  let ended = false;
  shell.stdout.setEncoding("utf8").on("data", (chunk: string) => (printed += chunk));
  shell.stderr.setEncoding("utf8").on("data", (chunk: string) => (complained += chunk));
  shell.on("close", () => (ended = true));
  t.after(() => {
    if (!ended && shell.pid !== undefined) process.kill(-shell.pid, "SIGKILL");
  });
  const ends = async (): Promise<void> => {
    for (const limit = Date.now() + 20_000; !ended; await setTimeout(50)) {
      assert.ok(Date.now() < limit, `${command} does not end; it printed: ${printed}${complained}`);
    }
    assert.equal(shell.exitCode, 0, `${command}: ${complained}`);
  };
  return { printed: () => printed, ends };
}

/** Waits for the end of a run in the background. */
async function runEnds({ run }: Background): Promise<void> {
  if (run.exitCode === null) await once(run, "exit", { signal: AbortSignal.timeout(30_000) });
}

/** All lines of all logs of the steps, in the order of the steps. */
function allLogs(outcome: Pick<Outcome, "output">): string {
  return stepLogs(outcome).map((file) => read(logFolder(outcome), file)).join("");
}

test("the command the terminal shows first prints each step as it comes, all in order, and ends after the run", async (t) => {
  // Arrange
  const target = new Target(t, { agents: { implementer: WORKS_UNTIL_TOLD, reviewer: FINDS } });
  const background = inBackground(t, target);
  const command = await shownCommand(background);

  // Act
  const follower = follow(t, target, command);
  const begins = / step 5, implementer: begins\n/;
  await until("the command shows the fifth step", background, () => begins.test(follower.printed()));
  await until("the implementer works", background, () => existsSync(join(target.root, "works")));
  rmSync(join(target.root, "works"));
  await runEnds(background);
  await follower.ends();

  // Assert
  const outcome = { output: background.said() };
  assert.equal(background.run.exitCode, 0, outcome.output);
  assert.equal(stepLogs(outcome).length, 10);
  assert.equal(follower.printed(), allLogs(outcome));
});

test("started in the middle of a run, the command prints the steps before too, and then the later ones", async (t) => {
  // Arrange
  const target = new Target(t, { agents: { implementer: WORKS_UNTIL_TOLD } });
  const background = inBackground(t, target);
  const command = await shownCommand(background);
  await until("the implementer works", background, () => existsSync(join(target.root, "works")));

  // Act
  const follower = follow(t, target, command);
  const begins = / step 5, implementer: begins\n/;
  await until("the command shows the step that runs", background, () => begins.test(follower.printed()));
  rmSync(join(target.root, "works"));
  await runEnds(background);
  await follower.ends();

  // Assert
  const outcome = { output: background.said() };
  assert.equal(background.run.exitCode, 0, outcome.output);
  assert.equal(follower.printed(), allLogs(outcome));
});

for (const [when, options] of [
  ["after the end of a run", {}],
  ["for a repository with a space and a single quote in its path", { folder: "the author's target" }],
] as const) {
  test(`${when}, the command prints the whole run and ends`, async (t) => {
    // Arrange
    const target = new Target(t, { ...options, agents: { tester: ASKS } });
    const outcome = target.run(["ABC-001", target.repo]);
    const command = commandToFollow(outcome.output);

    // Act
    const follower = follow(t, target, command);
    await follower.ends();

    // Assert
    assert.equal(stepLogs(outcome).length, 3, outcome.output);
    assert.equal(follower.printed(), allLogs(outcome));
  });
}

test("the command ends when the run is interrupted, and shows that", async (t) => {
  // Arrange
  const target = new Target(t, { agents: { implementer: WORKS_UNTIL_TOLD } });
  const background = inBackground(t, target);
  const follower = follow(t, target, await shownCommand(background));
  await until("the implementer works", background, () => existsSync(join(target.root, "works")));

  // Act
  background.run.kill("SIGINT");
  await runEnds(background);
  await follower.ends();

  // Assert
  assert.match(follower.printed(), / step 5, implementer: interrupted after \d+ s\n$/);
  assert.equal(follower.printed(), allLogs({ output: background.said() }));
});

test("a token an agent repeats is masked in what the command prints", async (t) => {
  // Arrange
  const target = new Target(t, { agents: { tester: { ...ASKS, saysFirst: `it is ${TOKEN_FROM_ENV}` } } });
  const background = inBackground(t, target);
  const command = await shownCommand(background);

  // Act
  const follower = follow(t, target, command);
  await runEnds(background);
  await follower.ends();

  // Assert
  assert.match(follower.printed(), / it is \*\*\*/);
  assert.ok(!follower.printed().includes(TOKEN_FROM_ENV), follower.printed());
});

test("a log that cannot be written costs only itself and one warning", (t) => {
  // Arrange: a folder is where the log of the next step would be
  const work = `mkdir "$(echo @root@/target/.asf-loop/abc-001/*)/04-gate-tests.log"
echo 'a greeting' > greeting.test`;
  const target = new Target(t, { agents: { tester: { work } } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 0, outcome.output);
  assert.equal(outcome.output.match(/^warning: a log is not complete: .+$/gm)?.length, 1, outcome.output);
  const all = read(logFolder(outcome), "run.log");
  assert.match(all, / step 4, gate-tests: begins\n[^]* greeting\.txt is missing\n[^]* step 4, gate-tests: red \(exit code 3\) after /);
  for (const [step, result] of [
    ["5, implementer", "done"],
    ["6, reviewer", "no findings"],
    ["7, gate-final", "green"],
    ["8, delivery", "delivered"],
  ] as const) {
    assertBeginsAndEnds(lines(outcome, step.slice(3)), step, result);
  }
});

test("a run refused before its first step leaves no folder for logs", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-999", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.ok(!existsSync(join(target.repo, ".asf-loop")));
  assert.doesNotMatch(output, /^(logs?|follow): /m);
});
