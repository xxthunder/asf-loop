// How the dev container of a run ends, and that it is a container of this run alone.
import assert from "node:assert/strict";
import { type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  assertNothingDelivered,
  DEFINITION,
  engine,
  ENGINE,
  gate,
  Target,
  WITHOUT_CONTAINERS,
} from "./target.ts";

const IN_A_CONTAINER = { skip: WITHOUT_CONTAINERS };
const HOLDS = "while :; do sleep 0.2; done";
/** For a run to end after a signal, and for a whole run: a fault must not hold up the tests for ever. */
const END_TIMEOUT_MS = 90_000;
const RUN_TIMEOUT_MS = 400_000;

/** Waits until a run in the background has got somewhere. */
async function until(what: string, run: ChildProcess, there: () => boolean): Promise<void> {
  for (let tries = 0; !there(); tries++) {
    if (tries === 3000 || run.exitCode !== null) throw new Error(`the run ended or hangs before ${what}`);
    await setTimeout(100);
  }
}

/** The containers left for a target, a short time after its run: a command that was killed removes nothing itself. */
async function leftContainers(target: Target): Promise<string[]> {
  for (const end = Date.now() + END_TIMEOUT_MS; Date.now() < end && target.containers().length > 0; ) await setTimeout(200);
  return target.containers();
}

function inBackground(t: TestContext, target: Target, cwd?: string): { run: ChildProcess; said: () => string } {
  const run = target.start(["ABC-001", target.repo], {}, cwd);
  t.after(() => run.kill("SIGKILL"));
  let said = "";
  run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  return { run, said: () => said };
}

test("a stop removes the container, and nothing is delivered", IN_A_CONTAINER, (t) => {
  // Arrange
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /^stopped: the gate is red on the base \(exit code 3\)$/m);
  assertNothingDelivered(target);
  assert.deepEqual(target.containers(), []);
});

test("a container that cannot be removed at once is removed a little later", IN_A_CONTAINER, (t) => {
  // Arrange
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });
  const busy = `test "$1" != rm || test -e @root@/refused || { touch @root@/refused; exit 125; }`;
  target.wrap("docker", `${busy}\nexec ${target.which(ENGINE ?? "docker")} "$@"`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.ok(existsSync(join(target.notes, "refused")));
  assert.doesNotMatch(output, /warning/);
  assert.deepEqual(target.containers(), []);
});

for (const signal of ["SIGINT", "SIGKILL"] as const) {
  test(`a run ended by ${signal} leaves no container behind`, IN_A_CONTAINER, async (t) => {
    // Arrange
    const target = new Target(t, {
      devContainer: DEFINITION,
      files: { "scripts/gate": gate(`touch @root@/gate-runs; ${HOLDS}`) },
    });
    const { run } = inBackground(t, target);
    await until("the gate", run, () => existsSync(join(target.notes, "gate-runs")));
    const during = target.containers();

    // Act
    run.kill(signal);
    await once(run, "exit", { signal: AbortSignal.timeout(END_TIMEOUT_MS) });

    // Assert
    assert.equal(during.length, 1);
    assert.deepEqual(await leftContainers(target), []);
    assert.ok(existsSync(target.worktree("ABC-001")));
  });
}

test("a killed run leaves no container behind when the folder it was started in is gone", IN_A_CONTAINER, async (t) => {
  // Arrange
  const target = new Target(t, {
    devContainer: DEFINITION,
    files: { "scripts/gate": gate(`touch @root@/gate-runs; ${HOLDS}`) },
  });
  const startedIn = mkdtempSync(join(tmpdir(), "asf-loop-test-"));
  const { run } = inBackground(t, target, startedIn);
  await until("the gate", run, () => existsSync(join(target.notes, "gate-runs")));

  // Act
  rmdirSync(startedIn);
  run.kill("SIGKILL");
  await once(run, "exit", { signal: AbortSignal.timeout(END_TIMEOUT_MS) });

  // Assert
  assert.deepEqual(await leftContainers(target), []);
});

test("a run interrupted while its container is created does not start and leaves nothing behind", IN_A_CONTAINER, async (t) => {
  // Arrange
  const target = new Target(t, {
    devContainer: { ...DEFINITION, onCreateCommand: `touch @root@/creating; ${HOLDS}` },
    files: { "scripts/gate": gate() },
  });
  const before = target.state();
  const { run, said } = inBackground(t, target);
  await until("the create command", run, () => existsSync(join(target.notes, "creating")));

  // Act
  run.kill("SIGINT");
  const [exitCode] = await once(run, "close", { signal: AbortSignal.timeout(END_TIMEOUT_MS) });

  // Assert
  assert.equal(exitCode, 2, said());
  assert.match(said(), /^not started: .*interrupted/m);
  assert.deepEqual(target.containers(), []);
  assert.deepEqual(target.state(), before);
});

test("two runs and the author's own dev container do not disturb each other", IN_A_CONTAINER, async (t) => {
  // Arrange: the container of the author has the name and the port that the definition gives
  const name = `asf-loop-test-${process.pid}`;
  const port = 20_000 + (process.pid % 40_000);
  const target = new Target(t, {
    devContainer: { ...DEFINITION, runArgs: ["--name", name], appPort: [port] },
    items: [{ id: "ABC-001" }, { id: "ABC-002" }],
    // Each first gate waits for the one of the other run.
    files: {
      "scripts/gate": `#!/bin/sh
touch "@root@/$(basename "$PWD")"
for i in $(seq 600); do test -e @root@/abc-001 && test -e @root@/abc-002 && exit 3; sleep 0.1; done
exit 4
`,
    },
  });
  const folder = `devcontainer.local_folder=${target.repo}`;
  const own = engine(
    ...["run", "--detach", "--name", name, "--publish", `127.0.0.1:${port}:${port}`, "--label", folder],
    ...[DEFINITION.image, "sleep", "600"],
  );
  t.after(() => engine("rm", "--force", own));

  // Act
  const outcomes = await Promise.all(
    ["ABC-001", "ABC-002"].map(async (id) => {
      const run = target.start([id, target.repo]);
      let said = "";
      run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
      await once(run, "close", { signal: AbortSignal.timeout(RUN_TIMEOUT_MS) });
      return said;
    }),
  );

  // Assert
  for (const said of outcomes) assert.match(said, /the gate is red on the base \(exit code 3\)/);
  assert.equal(engine("inspect", "--format", "{{.State.Running}}", own), "true");
  assert.deepEqual(target.containers(), [own]);
});
