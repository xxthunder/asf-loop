// What the start of a run reads from the repository, and how much of it.
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { BRANCH, GREEN, gate, read, Target } from "./target.ts";

test("a run checks out a file it does not read only once, for its worktree", (t) => {
  // Arrange: git tells the filter about each checkout of the file
  const target = new Target(t, {
    files: { "scripts/gate": GREEN, ".gitattributes": "*.big filter=note\n", "data/one.big": "a big file\n" },
  });
  target.git("config", "filter.note.smudge", `echo %f >> ${target.root}/checkouts; cat`);

  // Act
  const { output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /the gate is not red after the tester/);
  assert.equal(read(target.root, "checkouts"), "data/one.big\n");
});

for (const [what, link, to] of [
  ["a rule file that is a link", "AGENTS.md", "docs/rules/agents.md"],
  ["a rubric in a folder that is a link", "rules", "docs/rules"],
] as const) {
  test(`a run follows ${what}`, (t) => {
    // Arrange
    const rules = "## Closed loop\n\n- **Gate**: `sh docs/rules/check`\n- **Rubric**: `rules/rubric.md`\n";
    const target = new Target(t, {
      files: {
        "docs/rules/agents.md": rules,
        "docs/rules/rubric.md": "# Rubric\n",
        "docs/rules/check": "exit 0\n",
      },
    });
    if (link === "AGENTS.md") symlinkSync("docs/rules", join(target.repo, "rules"));
    else target.write("AGENTS.md", rules);
    symlinkSync(to, join(target.repo, link));
    target.git("add", ".");
    target.git("commit", "-q", "-m", "links");
    target.git("push", "-q");

    // Act
    const { output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.match(output, /^gate: sh docs\/rules\/check, /m);
  });
}

/** A file that only the worktree of a run checks out, with the filter `overtaken` that the run's checkout runs. */
const CHECKED_OUT_ONLY_BY_THE_WORKTREE = {
  "scripts/gate": gate(),
  ".gitattributes": "*.big filter=overtaken\n",
  "data/one.big": "a big file\n",
};
/** The same, and the file of another item runs the filter when it is checked out: a second moment of the start. */
const CHECKED_OUT_TWICE = {
  ...CHECKED_OUT_ONLY_BY_THE_WORKTREE,
  ".gitattributes": "*.big filter=overtaken\ndocs/backlog/abc-002.md filter=overtaken\n",
};
const ANOTHER_ITEM = "---\nstatus: Open\npriority: Medium\n---\n\n# [ABC-002] Another item\n";

/** The commands of git in the remote, which must not work on what git sets for a hook or a filter. */
function inTheRemote(target: Target, commands: string): string {
  return `unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_PREFIX\ncd ${target.remote} || exit 1\n${commands}\n`;
}

/** Sets develop of the remote to the first commit that was pushed to `refs/test/overtakes/`, and takes that ref away. */
function moveDevelop(target: Target): string {
  return inTheRemote(
    target,
    `ref=$(git for-each-ref --format='%(refname)' --count=1 refs/test/overtakes)
test -n "$ref" || exit 0
git update-ref refs/heads/develop "$ref" && git update-ref -d "$ref"`,
  );
}

/** Lets git run a script of the remote each time the worktree of a run checks out a file with the filter. */
function runOnCheckout(target: Target, filter: string, script: string): void {
  const file = join(target.root, `${filter}.sh`);
  writeFileSync(file, script);
  target.git("config", `filter.${filter}.smudge`, `sh ${file} < /dev/null; cat`);
}

/**
 * Lets somebody else push a file to the default branch at a moment of the start: right before the first push of
 * the run arrives, or, for an item that is In Progress and so has no push, when the worktree is checked out. A
 * `then` change follows the first one at the next such moment.
 */
function overtake(
  target: Target,
  path: string,
  content: string,
  moment: "push" | "checkout" = "push",
  then?: readonly [path: string, content: string],
): void {
  const changes = [[path, content], ...(then === undefined ? [] : [then])] as const;
  changes.forEach(([file, text], index) => {
    target.write(file, text);
    target.git("add", ".");
    target.git("commit", "-q", "-m", index === 0 ? "somebody else's change" : "and one more change");
    target.git("push", "-q", "origin", `HEAD:refs/test/overtakes/${index + 1}`);
  });
  target.git("reset", "-q", "--hard", `HEAD~${changes.length}`);
  if (moment === "checkout") {
    runOnCheckout(target, "overtaken", moveDevelop(target));
    return;
  }
  const hook = `#!/bin/sh
unset GIT_QUARANTINE_PATH
${moveDevelop(target)}exit 1
`;
  writeFileSync(join(target.remote, "hooks", "pre-receive"), hook, { mode: 0o755 });
}

test("a run whose start was overtaken by a change to another item builds on top of it", (t) => {
  // Arrange
  const target = new Target(t);
  overtake(target, "docs/backlog/abc-002.md", ANOTHER_ITEM);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(target.remoteLog().slice(0, 2), ["docs(backlog): pull ABC-001", "somebody else's change"]);
  assert.equal(target.inWorktree("merge-base", "HEAD", "origin/develop"), target.inRemote("rev-parse", "develop"));
});

test("a file moved into the backlog meanwhile counts as another change", (t) => {
  // Arrange
  const code = "a line of code\n".repeat(20);
  const target = new Target(t, { files: { "scripts/gate": GREEN, "src/code": code } });
  target.git("rm", "-q", "src/code");
  overtake(target, "docs/backlog/code", code);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: .*develop changed/m);
});

test("a run builds an item whose file is a link", (t) => {
  // Arrange
  const target = new Target(t);
  target.runInShell("cd target && mkdir items && mv docs/backlog/abc-001.md items && ln -s ../../items/abc-001.md docs/backlog/");
  target.git("add", ".");
  target.git("commit", "-q", "-m", "a link");
  target.git("push", "-q");

  // Act
  const { output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /^ABC-001: A greeting for everyone$/m);
});

test("a run whose start was overtaken by another change does not start", (t) => {
  // Arrange
  const target = new Target(t);
  overtake(target, "scripts/gate", "#!/bin/sh\nexit 1\n");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: .*develop changed/m);
  assert.deepEqual(target.localBranches(), ["develop"]);
  assert.ok(!existsSync(target.worktree("ABC-001")));
  assert.equal(target.remoteLog()[0], "somebody else's change");
});

const IN_PROGRESS = [{ id: "ABC-001", status: "In Progress" }];

test("a run of an item In Progress whose start was overtaken by a change to another item builds on top of it", (t) => {
  // Arrange
  const target = new Target(t, { items: IN_PROGRESS, files: CHECKED_OUT_ONLY_BY_THE_WORKTREE });
  overtake(target, "docs/backlog/abc-002.md", ANOTHER_ITEM, "checkout");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.remoteLog()[0], "somebody else's change");
  assert.equal(target.inWorktree("merge-base", "HEAD", "origin/develop"), target.inRemote("rev-parse", "develop"));
});

for (const [name, path, content] of [
  ["a run of an item In Progress whose start was overtaken by another change does not start", "scripts/gate", "#!/bin/sh\nexit 1\n"],
  [
    "a run whose item was changed during the start does not start",
    "docs/backlog/abc-001.md",
    "---\nstatus: In Progress\npriority: High\n---\n\n# [ABC-001] A greeting for everyone\n",
  ],
] as const) {
  test(name, (t) => {
    // Arrange
    const target = new Target(t, { items: IN_PROGRESS, files: CHECKED_OUT_ONLY_BY_THE_WORKTREE });
    overtake(target, path, content, "checkout");

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 2, output);
    assert.match(output, /^not started: .*develop changed/m);
    assert.deepEqual(target.localBranches(), ["develop"]);
    assert.ok(!existsSync(target.worktree("ABC-001")));
  });
}

const BOTH_KINDS = [
  ["an item that is Open", [{ id: "ABC-001" }]],
  ["an item In Progress", IN_PROGRESS],
] as const;

/** What a run that does not start leaves: only the default branch, and no worktree. */
function assertNothingStarted(target: Target): void {
  assert.deepEqual(target.localBranches(), ["develop"]);
  assert.ok(!existsSync(target.worktree("ABC-001")));
}

/** Pushes a commit outside the backlog and readies a reset of the remote to the commit before it; returns that one. */
function prepareReset(target: Target): string {
  const older = target.git("rev-parse", "HEAD").trim();
  target.write("src/code", "a line of code\n");
  target.git("add", ".");
  target.git("commit", "-q", "-m", "a commit that is dropped");
  target.git("push", "-q");
  target.git("push", "-q", "origin", `${older}:refs/test/overtakes/1`);
  return older;
}

for (const [kind, items] of BOTH_KINDS) {
  test(`a run of ${kind} whose default branch was reset during the start does not start and puts nothing back`, (t) => {
    // Arrange: a commit outside the backlog that somebody drops from the remote meanwhile
    const target = new Target(t, { items, files: CHECKED_OUT_ONLY_BY_THE_WORKTREE });
    const older = prepareReset(target);
    runOnCheckout(target, "overtaken", moveDevelop(target));

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 2, output);
    assert.match(output, /^not started: .*develop changed/m);
    assert.equal(target.inRemote("rev-parse", "develop"), older);
    assertNothingStarted(target);
  });

  test(`a run of ${kind} whose default branch was renamed during the start does not start`, (t) => {
    // Arrange
    const target = new Target(t, { items, files: CHECKED_OUT_ONLY_BY_THE_WORKTREE });
    runOnCheckout(
      target,
      "overtaken",
      inTheRemote(target, "git rev-parse -q --verify refs/heads/develop > /dev/null || exit 0\ngit branch -m develop main\ngit symbolic-ref HEAD refs/heads/main"),
    );

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 2, output);
    assert.match(output, /^not started: .*default branch.*changed/m);
    assert.deepEqual(target.remoteBranches(), ["main"]);
    assertNothingStarted(target);
  });

  test(`a run of ${kind} whose default branch moved twice during the start does not start`, (t) => {
    // Arrange: a change to another item at the first look, and one outside the backlog at the second
    const target = new Target(t, { items, files: CHECKED_OUT_TWICE });
    overtake(target, "docs/backlog/abc-002.md", ANOTHER_ITEM, "checkout", ["src/code", "a line of code\n"]);

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert: both moves happened, and the second one is what stopped the run
    assert.equal(exitCode, 2, output);
    assert.match(output, /^not started: .*develop changed/m);
    assert.deepEqual(target.remoteLog().slice(0, 2), ["and one more change", "somebody else's change"]);
    assert.equal(target.inRemote("for-each-ref", "refs/test"), "");
    assertNothingStarted(target);
  });
}

test("a run whose default branch was reset right before its push does not start and puts nothing back", (t) => {
  // Arrange: the reset happens when the push connects, after the last look, which showed the old tip
  const target = new Target(t);
  const older = prepareReset(target);
  const receive = join(target.root, "receive-pack.sh");
  writeFileSync(receive, `#!/bin/sh\nsh ${join(target.root, "reset.sh")}\nexec git receive-pack "$@"\n`, { mode: 0o755 });
  writeFileSync(join(target.root, "reset.sh"), moveDevelop(target));
  target.git("config", "remote.origin.receivepack", receive);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: .*develop changed/m);
  assert.equal(target.inRemote("rev-parse", "develop"), older);
  assertNothingStarted(target);
});

/**
 * The remote keeps what the run pushes, but its answer is lost: the process that takes the push ends right after it.
 * Only a push that changes develop is hit (the pull); the later push of the feature branch goes through.
 */
function loseTheAnswerToThePush(target: Target, before = ""): void {
  const hook = join(target.remote, "hooks", "post-receive");
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, `#!/bin/sh\ngrep -q refs/heads/develop || exit 0\n${before}kill -9 $PPID\n`, { mode: 0o755 });
}

test("a run whose push of the pull was taken by the remote without an answer goes on", (t) => {
  // Arrange
  const target = new Target(t);
  loseTheAnswerToThePush(target);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.remoteLog().filter((subject) => subject === "docs(backlog): pull ABC-001").length, 1);
  assert.equal(target.inWorktree("merge-base", "HEAD", "origin/develop"), target.inRemote("rev-parse", "develop"));
});

test("a run interrupted when the remote took its push of the pull without an answer stops and keeps its work", (t) => {
  // Arrange: the hook sends the interrupt to the command, the first process above it that runs main.ts
  const climb = `p=$PPID
while [ "$p" -gt 1 ] && ! ps -o args= -p $p | grep -q 'src/main.ts'; do p=$(ps -o ppid= -p $p | tr -d ' '); done
test "$p" -gt 1 && kill -INT $p
`;
  const target = new Target(t);
  loseTheAnswerToThePush(target, climb);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /^stopped: .*interrupted/m);
  assert.deepEqual(target.localBranches().sort(), ["develop", BRANCH]);
  assert.ok(existsSync(target.worktree("ABC-001")));
  assert.equal(target.remoteLog().filter((subject) => subject === "docs(backlog): pull ABC-001").length, 1);
});

test("a run of an item In Progress interrupted during the second look at the default branch does not start", async (t) => {
  // Arrange: the worktree is checked out again for a change to another item, and the filter holds that
  const target = new Target(t, {
    items: IN_PROGRESS,
    files: { ...CHECKED_OUT_TWICE, ".gitattributes": "*.big filter=overtaken\ndocs/backlog/abc-002.md filter=holding\n" },
  });
  overtake(target, "docs/backlog/abc-002.md", ANOTHER_ITEM, "checkout");
  const looking = join(target.root, "looking");
  const released = join(target.root, "released");
  runOnCheckout(
    target,
    "holding",
    `touch ${looking}\nfor i in $(seq 600); do test -e ${released} && break; sleep 0.1; done\n`,
  );
  const run = target.start(["ABC-001", target.repo]);
  t.after(() => run.kill("SIGKILL"));
  let said = "";
  run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  for (let tries = 0; !existsSync(looking); tries++) {
    if (tries === 600 || run.exitCode !== null) throw new Error(`the run ends or hangs before the second look: ${said}`);
    await setTimeout(100);
  }

  // Act: the command works on git in a call it waits for, and takes the signal when that returns
  run.kill("SIGTERM");
  writeFileSync(released, "");
  const [exitCode] = await once(run, "close", { signal: AbortSignal.timeout(60_000) });

  // Assert
  assert.equal(exitCode, 2, said);
  assert.match(said, /^not started: .*interrupted/m);
  assertNothingStarted(target);
});

/**
 * A start that fails late, when the push of the pull is refused, and whose worktree cannot be removed: a smudge
 * filter on a file that only the worktree checks out leaves a read-only folder with a file in it. The cleanup of
 * the target makes it writable again, also when the test fails.
 */
function targetWithLockedWorktree(t: TestContext): Target {
  const target = new Target(t, {
    files: { "scripts/gate": gate(), ".gitattributes": "*.big filter=locking\n", "data/one.big": "a big file\n" },
  });
  target.git("config", "filter.locking.smudge", "mkdir -p locked && echo x > locked/file && chmod 555 locked; cat");
  target.refusePushes("the branch is protected");
  return target;
}

const WITHOUT_PERMISSION_TO_LOCK = process.getuid?.() === 0 ? "root can remove a read-only folder" : false;

test(
  "a start that cannot take back its worktree says why it failed first, then what is left",
  { skip: WITHOUT_PERMISSION_TO_LOCK },
  (t) => {
    // Arrange
    const target = targetWithLockedWorktree(t);

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 2, output);
    const reason = output.search(/^not started: .*the branch is protected/m);
    const left = output.search(
      new RegExp(`^left behind: the worktree ${escapeRegExp(target.worktree("ABC-001"))}: .*Permission denied`, "m"),
    );
    assert.notEqual(reason, -1, output);
    assert.notEqual(left, -1, output);
    assert.ok(reason < left, output);
  },
);

test("a start that cannot take back its worktree still removes its branch", { skip: WITHOUT_PERMISSION_TO_LOCK }, (t) => {
  // Arrange
  const target = targetWithLockedWorktree(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.deepEqual(target.localBranches(), ["develop"]);
  assert.doesNotMatch(output, /^left behind: the branch /m);
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
