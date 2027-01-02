// Where the token for Claude comes from, and that it shows up nowhere.
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { BRANCH, gate, read, refuses, stepLog, Target, TOKEN_FROM_ENV } from "./target.ts";

const TOKEN_FROM_FILE = "token-from-file";
const NO_TOKEN_IN_ENV: NodeJS.ProcessEnv = { CLAUDE_CODE_OAUTH_TOKEN: undefined };

/** An implementer that does its work and notes the token it got. */
const NOTES_ITS_TOKEN = {
  implementer: {
    work: `printf %s "$CLAUDE_CODE_OAUTH_TOKEN" > @root@/seen
echo hello > greeting.txt; git add .; git commit -q -m 'work in progress'`,
  },
};

/** The token is nowhere in the text, and the mask shows where it was. */
function assertMasked(text: string, token: string): void {
  assert.ok(!text.includes(token), text);
  assert.ok(text.includes("***"), text);
}

test("the agent gets the token of the environment, also when the file holds another one", (t) => {
  // Arrange
  const target = new Target(t, { agents: NOTES_ITS_TOKEN });
  target.writeTokenFile(`${TOKEN_FROM_FILE}\n`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "seen"), TOKEN_FROM_ENV);
});

test("without a token in the environment the agent gets the one of the file", (t) => {
  // Arrange
  const target = new Target(t, { agents: NOTES_ITS_TOKEN });
  target.writeTokenFile(`${TOKEN_FROM_FILE}\n`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], NO_TOKEN_IN_ENV);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "seen"), TOKEN_FROM_FILE);
});

test("an API key in the environment is enough, without a file", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], {
    ...NO_TOKEN_IN_ENV,
    ANTHROPIC_API_KEY: "key-from-env",
  });

  // Assert
  assert.equal(exitCode, 0, output);
});

refuses(
  "without any token, and says how to get one and where it goes",
  { arrange: () => NO_TOKEN_IN_ENV },
  "ABC-001",
  /not started: /,
  /claude setup-token/,
  /\.config\/asf-loop\/token/,
);

for (const mode of [0o640, 0o604]) {
  refuses(
    `with a token file of mode 0${mode.toString(8)}, which others can read`,
    {
      unsaid: TOKEN_FROM_FILE,
      arrange: (target) => {
        target.writeTokenFile(`${TOKEN_FROM_FILE}\n`, mode);
        return NO_TOKEN_IN_ENV;
      },
    },
    "ABC-001",
    /not started: /,
    /\.config\/asf-loop\/token/,
    /chmod 600/,
  );
}

refuses(
  "with an empty token file",
  {
    arrange: (target) => {
      target.writeTokenFile("");
      return NO_TOKEN_IN_ENV;
    },
  },
  "ABC-001",
  /not started: /,
  /\.config\/asf-loop\/token/,
);

test("a token an implementer repeats is masked in everything the run leaves behind", (t) => {
  // Arrange
  const says = `<done>feat: greet with ${TOKEN_FROM_ENV}\n\nThe token is ${TOKEN_FROM_ENV}.</done>`;
  const target = new Target(t, { agents: { implementer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.ok(!output.includes(TOKEN_FROM_ENV), output);
  assertMasked(stepLog({ output }, "implementer"), TOKEN_FROM_ENV);
  assertMasked(target.pullRequests()[0]?.body ?? "", TOKEN_FROM_ENV);
  assertMasked(target.inRemote("log", "-1", "--format=%B", BRANCH), TOKEN_FROM_ENV);
});

test("a token an implementer repeats in its doubts is masked in the prompt of the reviewer", (t) => {
  // Arrange
  const says = `<doubts>Is ${TOKEN_FROM_ENV} the greeting?</doubts>\n<done>feat: greet everyone</done>`;
  const target = new Target(t, { agents: { implementer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assertMasked(target.prompt("reviewer"), TOKEN_FROM_ENV);
});

test("a token a reviewer repeats in its doubts is masked in its log and in the body of the pull request", (t) => {
  // Arrange
  const says = `<doubts>Is ${TOKEN_FROM_ENV} the greeting?</doubts>\n<done></done>`;
  const target = new Target(t, { agents: { reviewer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assertMasked(stepLog({ output }, "reviewer"), TOKEN_FROM_ENV);
  assertMasked(target.pullRequests()[0]?.body ?? "", TOKEN_FROM_ENV);
});

test("a token a tester puts into its question is masked in the message and the log", (t) => {
  // Arrange
  const says = `<question>Is ${TOKEN_FROM_ENV} the greeting?</question>`;
  const target = new Target(t, { agents: { tester: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assertMasked(output, TOKEN_FROM_ENV);
  assertMasked(stepLog({ output }, "tester"), TOKEN_FROM_ENV);
});

test("a token of the environment that ends with a line break is masked in the message and the log", (t) => {
  // Arrange
  const says = `<question>Is ${TOKEN_FROM_ENV} the greeting?</question>`;
  const target = new Target(t, { agents: { tester: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { CLAUDE_CODE_OAUTH_TOKEN: `${TOKEN_FROM_ENV}\n` });

  // Assert
  assert.equal(exitCode, 1, output);
  assertMasked(output, TOKEN_FROM_ENV);
  assertMasked(stepLog({ output }, "tester"), TOKEN_FROM_ENV);
});

test("a token in what a failed agent printed is masked in the reason of the stop", (t) => {
  // Arrange
  const work = 'echo "it was $CLAUDE_CODE_OAUTH_TOKEN" >&2; exit 1';
  const target = new Target(t, { agents: { implementer: { work } } });
  target.writeTokenFile(`${TOKEN_FROM_FILE}\n`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], NO_TOKEN_IN_ENV);

  // Assert
  assert.equal(exitCode, 1, output);
  assertMasked(output, TOKEN_FROM_FILE);
});

test("a token a red gate prints is masked in the output of the command", (t) => {
  // Arrange
  const work = 'echo "it was $CLAUDE_CODE_OAUTH_TOKEN" > leak.txt; git add .; git commit -q -m leak';
  const target = new Target(t, {
    files: { "scripts/gate": gate("test -e leak.txt && cat leak.txt") },
    agents: { implementer: { work } },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assertMasked(output, TOKEN_FROM_ENV);
});

test("a token a failed agent repeats is masked in its log", (t) => {
  // Arrange
  const says = `The token is ${TOKEN_FROM_ENV}.`;
  const target = new Target(t, { agents: { implementer: { says, exitCode: 1 } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assertMasked(stepLog({ output }, "implementer"), TOKEN_FROM_ENV);
});

test("a token an agent repeats is masked in its log when the run is interrupted", async (t) => {
  // Arrange: the agent speaks while it works, and does not end
  const work = "sleep 1; touch @root@/spoke; while test -e @root@/spoke; do sleep 0.2; done";
  const target = new Target(t, { agents: { tester: { work, saysFirst: TOKEN_FROM_ENV } } });
  const run = target.start(["ABC-001", target.repo]);
  t.after(() => run.kill("SIGKILL"));
  let said = "";
  run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  while (!existsSync(join(target.root, "spoke")) && run.exitCode === null) await setTimeout(50);

  // Act
  run.kill("SIGINT");
  if (run.exitCode === null) await once(run, "exit", { signal: AbortSignal.timeout(20_000) });

  // Assert
  assert.equal(run.exitCode, 1, said);
  assert.match(said, /^stopped: .*interrupted/m);
  assertMasked(stepLog({ output: said }, "tester"), TOKEN_FROM_ENV);
});
