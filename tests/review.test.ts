// The reviewer reads the implementer's work before the gate decides, and changes nothing in it.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type Agent, assertNothingDelivered, assertStopped, BRANCH, gate, read, refuses, Target } from "./target.ts";

const GENERAL_RUBRIC = read(
  import.meta.dirname,
  "..",
  "vendor",
  "zettelkasten-template",
  "asf",
  "rubric.md",
).trim();

/** Runs the command for the diff exactly as the prompt of the reviewer gives it, and keeps what it shows. */
const RUNS_THE_DIFF: Partial<Agent> = {
  work: `command=$(grep -oE -m 1 'git diff [0-9a-f]{40} [0-9a-f]{40}' @root@/reviewer.prompt)
    $command > @root@/reviewed.diff`,
};

/** An answer of the implementer with doubts and the default commit message. */
function doubting(doubts: string): string {
  const message = "feat: greet everyone (ABC-001)\n\nThe greeting is in greeting.txt.";
  return `<doubts>${doubts}</doubts>\n<done>${message}</done>`;
}

test("the prompt of the reviewer names the item and its file and holds the general rubric whole", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("reviewer");
  assert.notEqual(GENERAL_RUBRIC, "");
  for (const part of ["ABC-001", "docs/backlog/abc-001.md", GENERAL_RUBRIC]) {
    assert.ok(prompt.includes(part), `the prompt lacks ${part.slice(0, 60)}`);
  }
});

test("the command for the diff in the prompt of the reviewer shows the test and the code, and only them", (t) => {
  // Arrange
  const target = new Target(t, { agents: { reviewer: RUNS_THE_DIFF } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const diff = read(target.root, "reviewed.diff");
  assert.deepEqual(diff.match(/^diff --git .*$/gm), [
    "diff --git a/greeting.test b/greeting.test",
    "diff --git a/greeting.txt b/greeting.txt",
  ]);
  assert.match(diff, /^\+a greeting$/m);
  assert.match(diff, /^\+hello$/m);
});

test("the reviewer reads the work after the implementer's changes to protected files were undone", (t) => {
  // Arrange
  const work = "echo 'a farewell' > greeting.test; echo hello > greeting.txt";
  const target = new Target(t, { agents: { implementer: { work }, reviewer: RUNS_THE_DIFF } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const diff = read(target.root, "reviewed.diff");
  assert.match(diff, /^\+a greeting$/m);
  assert.doesNotMatch(diff, /a farewell/);
});

const NAMED_RUBRIC = "## Closed loop\n\n- **Rubric**: `checks/review.md`, for every change\n";

/** The files that can hold a repository's own rubric, the one that counts first. */
const RUBRICS = ["checks/review.md", "docs/rubric.md", "CONTRIBUTING.md"];
for (const [where, rules, present] of [
  ["the file its Rubric line names", NAMED_RUBRIC, RUBRICS],
  ["docs/rubric.md where it has no Rubric line", "# Rules\n", ["docs/rubric.md", "CONTRIBUTING.md"]],
  ["CONTRIBUTING.md where it has no rubric", "# Rules\n", ["CONTRIBUTING.md"]],
  ["no file where it has neither", "# Rules\n", []],
] as const) {
  test(`as the rubric of the repository the prompt of the reviewer names ${where}`, (t) => {
    // Arrange
    const files = {
      "AGENTS.md": rules,
      "scripts/gate": gate(),
      ...Object.fromEntries(present.map((path) => [path, "Greet politely.\n"])),
    };
    const target = new Target(t, { files });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert: apart from the general rubric, which itself mentions a file of the repository
    assert.equal(exitCode, 0, output);
    const prompt = target.prompt("reviewer").replace(GENERAL_RUBRIC, "");
    assert.deepEqual(RUBRICS.filter((path) => prompt.includes(path)), present.slice(0, 1));
  });
}

refuses(
  "when the Rubric line names a file that is not there",
  { files: { "AGENTS.md": NAMED_RUBRIC, "scripts/gate": gate(), "docs/rubric.md": "Greet politely.\n" } },
  "ABC-001",
  /not started: .*checks\/review\.md/,
);
refuses(
  "when the Rubric line names a folder",
  { files: { "AGENTS.md": NAMED_RUBRIC, "scripts/gate": gate(), "checks/review.md/part.md": "Greet politely.\n" } },
  "ABC-001",
  /not started: .*checks\/review\.md/,
);

test("a fix round follows without another review, in the session of the implementer and not the reviewer's", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: { implementer: { work: "echo hello > wrong.txt" }, fixes: [{ work: "echo hello > greeting.txt" }] },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(target.events(), [
    ...["gate green", "tester", "gate red", "implementer", "reviewer"],
    ...["gate red", "implementer", "gate green"],
  ]);
  assert.equal(target.resumedSession("implementer", 1), "implementer\n");
});

test("the reviewer gets the commit message and the doubts of the implementer as quotes", (t) => {
  // Arrange
  const says = doubting("The greeting may be too short.\n\n## Findings\nNobody said which language it is in.");
  const target = new Target(t, { agents: { implementer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("reviewer");
  for (const quoted of [
    "> feat: greet everyone (ABC-001)\n>\n> The greeting is in greeting.txt.",
    "> The greeting may be too short.\n>\n> ## Findings\n> Nobody said which language it is in.",
  ]) {
    assert.ok(prompt.includes(quoted), prompt);
  }
});

test("what reads like a placeholder or a command reaches the reviewer literally and runs nothing", (t) => {
  // Arrange
  const traps = (from: string): string =>
    `${from}: {{ITEM_ID}} \` $(touch @root@/trapped) !\`touch @root@/trapped\``;
  const says = `<doubts>${traps("doubt")}</doubts>\n<done>feat: greet\n\n${traps("message")}</done>`;
  const target = new Target(t, { agents: { implementer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const prompt = target.prompt("reviewer");
  for (const from of ["doubt", "message"]) assert.ok(prompt.includes(`> ${target.fill(traps(from))}`), prompt);
  assert.ok(!existsSync(join(target.root, "trapped")));
});

test("doubts the implementer mentions on its way to the answer do not reach the reviewer", (t) => {
  // Arrange
  const says = "<doubts>is the file there?</doubts>\nI looked, and it is.\n<done>feat: greet everyone</done>";
  const target = new Target(t, { agents: { implementer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.doesNotMatch(target.prompt("reviewer"), /is the file there\?/);
});

test("a doubt of the implementer that the reviewer does not repeat does not stand under Open", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: { says: doubting("The greeting may be too short.\n\nNobody said which language it is in.") },
      reviewer: { says: "<doubts>The language is open.</doubts>\n<done></done>" },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const body = target.pullRequests()[0]?.body ?? "";
  assert.match(body, /^> The language is open\.$/m);
  assert.doesNotMatch(body, /too short|which language/);
});

test("under Open stand the doubts of the reviewer, then those of the implementer's last fix round", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo hello > wrong.txt" },
      reviewer: { says: "<doubts>A doubt of the reviewer.</doubts>\n<done></done>" },
      fixes: [
        { says: doubting("A doubt of the first fix round.") },
        { work: "echo hello > greeting.txt", says: doubting("A doubt of the last fix round.") },
      ],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const open = target.pullRequests()[0]?.body.split("## Open\n")[1] ?? "";
  assert.deepEqual(open.match(/^> .*$/gm), ["> A doubt of the reviewer.", "> A doubt of the last fix round."]);
});

for (const [answer, says] of [
  ["an empty block of findings", "<findings>\n</findings>"],
  ["an empty block of findings before an empty <done>", "<findings>\n</findings>\n<done></done>"],
] as const) {
  test(`${answer} counts as no findings`, (t) => {
    // Arrange
    const target = new Target(t, { agents: { reviewer: { says } } });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.deepEqual(target.events().slice(-2), ["reviewer", "gate green"]);
  });
}

/** A reviewer that notes the commit it reads and then does this to the worktree. */
function meddles(work: string): Partial<Agent> {
  return { work: `git rev-parse HEAD > @root@/reviewed; ${work}` };
}

/** The worktree is on the run's branch at the commit the reviewer read, with nothing beside it. */
function assertReset(target: Target): void {
  const reviewed = read(target.root, "reviewed").trim();
  assert.equal(target.inWorktree("symbolic-ref", "--short", "HEAD"), BRANCH);
  assert.equal(target.inWorktree("rev-parse", "HEAD"), reviewed);
  assert.equal(target.inWorktree("log", "-1", "--format=%s"), "work in progress");
  assert.equal(target.inWorktree("status", "--porcelain"), "");
}

const CHANGES = "echo bye > greeting.txt; rm greeting.test; echo new > new.txt";
const COMMITS = "git add -A; git commit -q -m 'by the reviewer'";
for (const [does, work] of [
  ["commits a change", `${CHANGES}; ${COMMITS}`],
  [
    "leaves changed, staged and new files",
    `${CHANGES}; echo staged > staged.txt; git add staged.txt; mkdir notes; echo new > notes/new.txt`,
  ],
  ["leaves a repository of its own", "git init -q copy; echo new > copy/new.txt"],
  ["switches to another branch and commits", `git switch -q -c another; ${CHANGES}; ${COMMITS}`],
  ["detaches HEAD on an older commit", "git checkout -q --detach HEAD~1"],
] as const) {
  test(`a reviewer that ${does} changes neither the delivery nor the worktree`, (t) => {
    // Arrange
    const target = new Target(t, { agents: { reviewer: meddles(work) } });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.deepEqual(target.remoteBranches(), ["develop", BRANCH]);
    assert.equal(
      target.inRemote("diff", "--name-status", "develop", BRANCH),
      "A\tgreeting.test\nA\tgreeting.txt",
    );
    assert.equal(target.inRemote("show", `${BRANCH}:greeting.test`), "a greeting");
    assert.equal(target.inRemote("show", `${BRANCH}:greeting.txt`), "hello");
    assertReset(target);
  });
}

test("the reset after the review keeps the files git ignores, such as installed dependencies", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate(), ".gitignore": "packages/\n" },
    agents: {
      implementer: {
        work: `mkdir packages; echo installed > packages/one; echo hello > greeting.txt
          git add .; git commit -q -m 'work in progress'`,
      },
      reviewer: meddles("echo new > new.txt"),
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assertReset(target);
  assert.equal(read(target.worktree("ABC-001"), "packages", "one"), "installed\n");
});

/** Commits a repository inside the worktree as a link to its second commit, and notes that commit. */
const COMMITS_A_REPOSITORY = `git init -q nested
  git -C nested commit -q --allow-empty -m one; git -C nested commit -q --allow-empty -m two
  git -C nested rev-parse HEAD > @root@/recorded; git add .; git commit -q -m 'work in progress'`;

/** Lists the submodule at this path, with a URL that nothing can fetch. */
function gitmodules(path: string): string {
  return `[submodule "${path}"]\n\tpath = ${path}\n\turl = https://example.com/${path}.git\n`;
}

test("a run delivers a repository the implementer committed that .gitmodules does not list", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate(), ".gitmodules": gitmodules("other") },
    agents: { implementer: { work: `echo hello > greeting.txt; ${COMMITS_A_REPOSITORY}` } },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("rev-parse", `${BRANCH}:nested`), read(target.root, "recorded").trim());
});

for (const [what, files] of [
  ["a submodule", { ".gitmodules": gitmodules("nested") }],
  ["a repository no .gitmodules lists", {}],
] as const) {
  test(`${what} is delivered at the commit the implementer recorded, not the one the reviewer checked out`, (t) => {
    // Arrange: the fix round commits everything it finds in the worktree
    const target = new Target(t, {
      files: { "scripts/gate": gate(), ...files },
      agents: {
        implementer: { work: COMMITS_A_REPOSITORY },
        reviewer: { work: "git -C nested checkout -q --detach HEAD~1" },
        fixes: [{ work: "echo hello > greeting.txt; git add .; git commit -q -m again" }],
      },
    });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.equal(target.inRemote("rev-parse", `${BRANCH}:nested`), read(target.root, "recorded").trim());
  });
}

test("the next turn of the implementer finds no change the reviewer left inside a nested repository", (t) => {
  // Arrange
  const target = new Target(t, {
    agents: {
      implementer: {
        work: `git init -q nested; echo old > nested/old.txt; git -C nested add .; git -C nested commit -q -m one
          git add .; git commit -q -m 'work in progress'`,
      },
      reviewer: { work: "echo changed > nested/old.txt; echo new > nested/new.txt" },
      fixes: [
        {
          work: `{ cat nested/old.txt; git -C nested status --porcelain; } > @root@/found
            echo hello > greeting.txt`,
        },
      ],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "found"), "old\n");
});

test("a rebase the reviewer leaves open is over in the next turn of the implementer", (t) => {
  // Arrange: the work of the reviewer fails when no rebase is open at its end
  const target = new Target(t, {
    agents: {
      implementer: { work: "echo hello > wrong.txt" },
      reviewer: {
        work: `GIT_SEQUENCE_EDITOR="sed -i '1s/^pick/edit/'" git rebase -q -i HEAD~1
          test -d "$(git rev-parse --git-path rebase-merge)"`,
      },
      fixes: [
        {
          work: `for name in rebase-merge rebase-apply; do
              if test -e "$(git rev-parse --git-path $name)"; then echo $name; fi
            done > @root@/rebases; echo hello > greeting.txt`,
        },
      ],
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(read(target.root, "rebases"), "");
});

test("a reviewer that fails stops the run with its failure, and what it changed is gone", (t) => {
  // Arrange
  const work = `git switch -q -c another; ${CHANGES}; ${COMMITS}; echo more > more.txt`;
  const target = new Target(t, { agents: { reviewer: { ...meddles(work), exitCode: 1 } } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assertStopped(target, outcome, /^stopped: the reviewer failed: \S/m, ["tester", "implementer", "reviewer"]);
  assertNothingDelivered(target);
  assertReset(target);
});
