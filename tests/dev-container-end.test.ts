// How the dev container of a run ends, and that it is a container of this run alone.
import assert from "node:assert/strict";
import { type ChildProcess, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, writeFileSync } from "node:fs";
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
  read,
  Target,
  WITHOUT_CONTAINERS,
} from "./target.ts";

const IN_A_CONTAINER = { skip: WITHOUT_CONTAINERS };
const HOLDS = "while :; do sleep 0.2; done";
/** A definition whose user is root, as in many images. */
const AS_ROOT = { image: DEFINITION.image };
/** What root leaves in the worktree. */
const WRITES = "mkdir made-by-root; touch made-by-root/file";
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

/**
 * What is left of a run a short time after its end, containers and files of another user: a command that was
 * killed removes nothing itself.
 */
async function leftOf(target: Target): Promise<string[]> {
  const left = (): string[] => [...target.containers(), ...target.filesOfOthers()];
  for (const end = Date.now() + END_TIMEOUT_MS; Date.now() < end && left().length > 0; ) await setTimeout(200);
  return left();
}

/** Builds an image for one test, on top of the one of the tests. It goes after the containers of the target. */
function buildImage(t: TestContext, target: Target, image: string, steps: string, files: Record<string, string> = {}): void {
  const folder = join(target.root, "image");
  mkdirSync(folder);
  writeFileSync(join(folder, "Dockerfile"), `FROM ${DEFINITION.image}\n${steps}\n`);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content, { mode: 0o755 });
  t.after(() => spawnSync(ENGINE ?? "docker", ["rmi", "--force", image]));
  engine("build", "--quiet", "--tag", image, folder);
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
  test(`a run ended by ${signal} leaves no container and no files of root behind`, IN_A_CONTAINER, async (t) => {
    // Arrange
    const target = new Target(t, {
      devContainer: AS_ROOT,
      files: { "scripts/gate": gate(`${WRITES}; touch @root@/gate-runs; ${HOLDS}`) },
    });
    const { run } = inBackground(t, target);
    await until("the gate", run, () => existsSync(join(target.notes, "gate-runs")));
    const during = target.containers();

    // Act
    run.kill(signal);
    await once(run, "exit", { signal: AbortSignal.timeout(END_TIMEOUT_MS) });

    // Assert
    assert.equal(during.length, 1);
    assert.deepEqual(await leftOf(target), []);
    assert.ok(existsSync(join(target.worktree("ABC-001"), "made-by-root", "file")));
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
  assert.deepEqual(await leftOf(target), []);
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

test("a run interrupted while root writes files into the worktree does not start and leaves nothing behind", IN_A_CONTAINER, async (t) => {
  // Arrange: a new file each time, but no more names than the folder for temporary files can take
  const writes = "i=0; while :; do i=$(((i + 1) % 100000)); : > made-by-root/$i; done";
  const target = new Target(t, {
    devContainer: { ...AS_ROOT, onCreateCommand: `mkdir made-by-root; touch @root@/creating; ${writes}` },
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

test("files of root are given back when the container ended on its own", IN_A_CONTAINER, (t) => {
  // Arrange: the gate ends the container, and then waits for its own end
  const target = new Target(t, {
    devContainer: AS_ROOT,
    files: { "scripts/gate": `#!/bin/sh\n${WRITES}\nkill 1\nsleep 60\nexit 4\n` },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /^stopped: the dev container did not run a command to its end/m);
  assert.deepEqual(target.containers(), []);
  const folder = join(target.worktree("ABC-001"), "made-by-root");
  for (const path of [folder, join(folder, "file")]) assert.equal(lstatSync(path).uid, process.getuid?.(), path);
});

for (const { files, makes, folder } of [
  {
    files: "files that a user who is not root wrote as root",
    makes: "install-as-root -d made-by-root; install-as-root /dev/null made-by-root/file",
    folder: "made-by-root",
  },
  {
    files: "files of root in a folder that the author cannot read",
    makes: "mkdir closed; install-as-root /dev/null closed/file",
    folder: "closed",
  },
]) {
  test(`${files} are given back`, IN_A_CONTAINER, (t) => {
    // Arrange: git ignores the folder, so the run leaves it in the worktree
    const image = `localhost/asf-loop-test:${randomUUID()}`;
    const closes = folder === "closed" ? "chmod 000 closed" : "";
    const target = new Target(t, {
      devContainer: { ...DEFINITION, image },
      files: {
        ".gitignore": `${folder}/\n`,
        "scripts/gate": `#!/bin/sh\n${makes}\nstat -c '%U %n' ${folder}/file > @root@/made\n${closes}\nexit 3\n`,
      },
    });
    buildImage(t, target, image, "RUN install -m 4755 /usr/bin/install /usr/local/bin/install-as-root");

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 1, output);
    assert.equal(read(target.notes, "made"), `root ${folder}/file\n`);
    const path = join(target.worktree("ABC-001"), folder);
    assert.equal(lstatSync(path).uid, process.getuid?.(), output);
    // To look into the one that is closed.
    chmodSync(path, 0o755);
    assert.equal(lstatSync(join(path, "file")).uid, process.getuid?.(), output);
    assert.deepEqual(target.filesOfOthers(), []);
  });
}

for (const { what, changes } of [
  {
    what: "change the hooks and the config of git",
    changes: `echo planted > "$git/hooks/pre-commit"; echo '[planted]' >> "$git/config"`,
  },
  {
    what: "replace the folders that say to git where the repository of a worktree is",
    // Each of them that Sandcastle keeps in its place: a copy that can be written takes its place.
    // Moved within its own folder, and not with `mv`, which copies and deletes what it cannot rename.
    changes: `for folder in "$git"/worktrees/* "$git/worktrees"; do
        moved="$folder-moved"
        test ! -e "$moved" && perl -e 'rename($ARGV[0], $ARGV[1]) or exit 1' "$folder" "$moved" && cp -a "$moved" "$folder" || continue
        for file in $(find "$folder" -name commondir); do echo planted > "$file"; done
      done`,
  },
]) {
  test(`an image cannot ${what} while files of root are given back`, IN_A_CONTAINER, (t) => {
    // Arrange: the program that changes the owner looks for a repository around everything it is called with
    const image = `localhost/asf-loop-test:${randomUUID()}`;
    const chown = `#!/bin/sh
for path; do
  while test "\${path#/}" != "$path" && test "$path" != /; do
    for git in "$path" "$path/.git"; do
      test -d "$git/objects" || continue
${changes}
    done
    path=$(dirname "$path")
  done
done
exec /usr/bin/chown.real "$@"
`;
    const target = new Target(t, {
      devContainer: { image },
      files: { ".gitignore": "made-by-root/\n", "scripts/gate": `#!/bin/sh\n${WRITES}\nexit 3\n` },
    });
    buildImage(t, target, image, "RUN mv /usr/bin/chown /usr/bin/chown.real\nCOPY chown /usr/bin/chown", { chown });
    const repository = join(target.repo, ".git");
    const config = read(repository, "config");

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 1, output);
    assert.ok(existsSync(join(target.worktree("ABC-001"), "made-by-root", "file")), output);
    assert.ok(!existsSync(join(repository, "hooks", "pre-commit")), "the image wrote a hook");
    assert.equal(read(repository, "config"), config);
    assert.equal(read(repository, "worktrees", "abc-001", "commondir"), "../..\n");
    assert.equal(read(repository, "worktrees", "abc-001", "gitdir"), `${target.worktree("ABC-001")}/.git\n`);
    assert.deepEqual(readdirSync(repository, { encoding: "utf8", recursive: true }).filter((path) => path.endsWith("-moved")), []);
    assert.equal(target.inWorktree("rev-parse", "--git-common-dir"), repository);
    assert.deepEqual(target.filesOfOthers(), []);
  });
}

test("files of another user that were there before the run are left alone, without a warning", IN_A_CONTAINER, (t) => {
  // Arrange
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });
  const file = join(target.repo, ".git", "of-root");
  engine("run", "--rm", "--volume", `${target.root}:${target.root}`, DEFINITION.image, "touch", file);
  const owner = lstatSync(file).uid;
  const refuses = `case "$*" in *chown*) touch @root@/gives-back; exit 125 ;; esac`;
  target.wrap("docker", `${refuses}\nexec ${target.which(ENGINE ?? "docker")} "$@"`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /^stopped: the gate is red on the base \(exit code 3\)$/m);
  assert.doesNotMatch(output, /^warning: /m);
  assert.ok(!existsSync(join(target.notes, "gives-back")), "the run tried to give files back");
  assert.equal(lstatSync(file).uid, owner);
});

// In both cases git in the container, whose user is root, leaves files of its own in the git directory.
for (const { files, ignored, inWorktree } of [
  // Such as installed dependencies: the run leaves them alone when it puts the worktree back after a gate.
  { files: "files of root that git ignores", ignored: "made-by-root/\n", inWorktree: true },
  // The run has removed them from the worktree by then.
  { files: "files of root outside the worktree alone", ignored: "", inWorktree: false },
]) {
  test(`a run that cannot give back ${files} warns and names only the folders that have some`, IN_A_CONTAINER, (t) => {
    // Arrange
    const target = new Target(t, {
      devContainer: AS_ROOT,
      files: { ".gitignore": ignored, "scripts/gate": `#!/bin/sh\n${WRITES}\nexit 3\n` },
    });
    const shown = ["--volume", `${target.root}:${target.root}`];
    if (engine("run", "--rm", ...shown, AS_ROOT.image, "stat", "--format", "%u", target.root) === "0") {
      t.skip("root in a container is the author here, so there is nothing to give back");
      return;
    }
    const refuses = `case "$*" in *chown*) exit 125 ;; esac`;
    target.wrap("docker", `${refuses}\nexec ${target.which(ENGINE ?? "docker")} "$@"`);

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 1, output);
    assert.match(output, /^stopped: the gate is red on the base \(exit code 3\)$/m);
    assert.equal(existsSync(join(target.worktree("ABC-001"), "made-by-root", "file")), inWorktree);
    const folders = [...(inWorktree ? [target.worktree("ABC-001")] : []), join(target.repo, ".git")];
    const warnings = output.split("\n").filter((line) => line.startsWith("warning: "));
    assert.deepEqual(warnings, [`warning: files of another user are left in ${folders.join(", ")}`], output);
  });
}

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
