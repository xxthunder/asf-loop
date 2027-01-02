import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertNothingDelivered, assertStopped, BRANCH, gate, read, Target } from "./target.ts";

/** Notes the tree of the files the gate finds in its checkout, whatever is committed there. */
const NOTE_TREE = `export GIT_INDEX_FILE=@root@/index
rm -f "$GIT_INDEX_FILE"
git add --all && git write-tree > @root@/tree-at-gate
unset GIT_INDEX_FILE`;

/** Text that runs something wherever it reaches a shell unquoted, or a prompt as a command. */
const TRAPS = "it's \"$HOME\" $(touch @root@/trapped) `touch @root@/trapped` !`touch @root@/trapped`";
/** The traps come after the words that name the branch. */
const TITLE = `Greet everyone who is here today: ${TRAPS}`;
const MESSAGE = `feat: greet, ${TRAPS}\n\nThe greeting, ${TRAPS}\n\nIt is in greeting.txt.`;

test("tests and code are one commit on top of the default branch, with the implementer's message", (t) => {
  // Arrange
  const target = new Target(t, { files: { "scripts/gate": gate(NOTE_TREE) } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("rev-parse", `${BRANCH}^`), target.inRemote("rev-parse", "develop"));
  assert.equal(
    target.inRemote("log", "-1", "--format=%B", BRANCH),
    "feat: greet everyone (ABC-001)\n\nThe greeting is in greeting.txt.",
  );
  assert.equal(target.inRemote("rev-parse", `${BRANCH}^{tree}`), read(target.root, "tree-at-gate").trim());
});

test("several commits and what the agents left uncommitted are one commit with all of it", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate(NOTE_TREE), "old.txt": "old\n", "kept.txt": "kept\n" },
    agents: {
      tester: { work: "echo a > a.test; git add .; git commit -q -m a; echo 'a greeting' > greeting.test" },
      implementer: {
        work: `echo one > one.txt; git add .; git commit -q -m one
          echo two > two.txt; git add .; git commit -q -m two
          rm old.txt; echo changed > kept.txt; git add kept.txt; echo hello > greeting.txt`,
      },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("rev-parse", `${BRANCH}^`), target.inRemote("rev-parse", "develop"));
  assert.equal(
    target.inRemote("diff", "--name-status", "--no-renames", "develop", BRANCH),
    "A\ta.test\nA\tgreeting.test\nA\tgreeting.txt\nM\tkept.txt\nD\told.txt\nA\tone.txt\nA\ttwo.txt",
  );
  assert.equal(target.inRemote("rev-parse", `${BRANCH}^{tree}`), read(target.root, "tree-at-gate").trim());
});

test("the pull request goes from the run's branch into the default branch, named after the item", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const [pullRequest] = target.pullRequests();
  assert.equal(pullRequest?.base, "develop");
  assert.equal(pullRequest?.head, BRANCH);
  assert.equal(pullRequest?.title, "ABC-001: A greeting for everyone");
});

/** The sections of a pull request's body, by heading and in their order. */
function sections(target: Target): Map<string, string> {
  const [pullRequest] = target.pullRequests();
  assert.ok(pullRequest !== undefined, "no pull request was opened");
  const [, ...parts] = `\n${pullRequest.body}`.split(/\n(?=## )/);
  return new Map(
    parts.map((part) => {
      const [heading = "", ...text] = part.split("\n");
      return [heading, text.join("\n").trim()];
    }),
  );
}

/** The text as a Markdown blockquote. */
function quote(text: string): string {
  return text.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");
}

/** The cells of each row of a Markdown table, the header and the line below it included. `\|` ends no cell. */
function tableRows(text: string): string[][] {
  const lines = text.split("\n").filter((line) => /^\|.*\|$/.test(line));
  return lines.map((line) => line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim()));
}

test("the body of the pull request says what changes, how it was tested and what is left", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const body = sections(target);
  assert.deepEqual([...body.keys()], ["## Item", "## What changes", "## Tests", "## Your steps", "## Open"]);
  const item = body.get("## Item") ?? "";
  for (const part of ["ABC-001", "A greeting for everyone", "docs/backlog/abc-001.md"]) {
    assert.ok(item.includes(part), item);
  }
  assert.equal(body.get("## What changes"), quote("The greeting is in greeting.txt."));
  const [header, , ...rows] = tableRows(body.get("## Tests") ?? "");
  assert.deepEqual(header, ["Where", "What ran", "Result"]);
  const results = rows.filter(([, ran = ""]) => ran.includes("scripts/gate")).map(([, , result]) => result);
  assert.deepEqual(results, ["red (exit code 3)", "green (exit code 0)"]);
  assert.notEqual(body.get("## Your steps"), "");
  assert.match(body.get("## Open") ?? "", /no CI file/i);
});

test("the subject of the commit message says what changes where the message has nothing below it", (t) => {
  // Arrange
  const target = new Target(t, { agents: { implementer: { says: "<done>feat: greet everyone</done>" } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(sections(target).get("## What changes"), quote("feat: greet everyone"));
});

test("a gate command with a pipe keeps the three columns of the table", (t) => {
  // Arrange
  const rules = "## Closed loop\n\n- **Gate**: `true | scripts/gate`\n";
  const target = new Target(t, { files: { "AGENTS.md": rules, "scripts/gate": gate() } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const rows = tableRows(sections(target).get("## Tests") ?? "");
  assert.deepEqual(rows.map((cells) => cells.length), [3, 3, 3, 3]);
  for (const [, ran = ""] of rows.slice(2)) assert.ok(ran.includes("true \\| scripts/gate"), ran);
});

test("a commit message that mentions the tag of an answer arrives whole", (t) => {
  // Arrange
  const text = "An agent opens its answer with <done> as the last thing it says.";
  const message = `feat: read the <done> tag\n\n${text}`;
  const target = new Target(t, { agents: { implementer: { says: `<done>${message}</done>` } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("log", "-1", "--format=%B", BRANCH), message);
  assert.equal(sections(target).get("## What changes"), quote(text));
});

test("Markdown in the commit message neither swallows nor imitates a section of the body", (t) => {
  // Arrange
  const text = "The greeting:\n\n```sh\ncat greeting.txt\n<!--\n## Tests\n\nAll green.";
  const target = new Target(t, { agents: { implementer: { says: `<done>feat: greet\n\n${text}</done>` } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const headings = target.pullRequests()[0]?.body.match(/^## .*$/gm);
  assert.deepEqual(headings, ["## Item", "## What changes", "## Tests", "## Your steps", "## Open"]);
  assert.equal(sections(target).get("## What changes"), quote(text));
});

/** An answer of the reviewer without findings, and what it says before that. */
function answer(before: string): string {
  return `${before}\n<done></done>`;
}

/** What Open says on a repository without a CI file, when nothing else is left. */
const NOTHING_LEFT_OPEN = "The run found no CI file it knows, so the gate above is the only check it can name.";

test("the doubts the reviewer leaves stand under Open as a quote and nowhere else", (t) => {
  // Arrange
  const doubts = "The greeting may be too short.\n\nNobody said which language it is in.";
  const says = answer(`<doubts>${doubts}</doubts>`);
  const target = new Target(t, { agents: { reviewer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const body = sections(target);
  const open = body.get("## Open") ?? "";
  assert.ok(open.includes("> The greeting may be too short.\n>\n> Nobody said which language it is in."), open);
  assert.ok(open.includes(NOTHING_LEFT_OPEN), open);
  assert.equal(body.get("## What changes"), quote("The greeting is in greeting.txt."));
  assert.equal(
    target.inRemote("log", "-1", "--format=%B", BRANCH),
    "feat: greet everyone (ABC-001)\n\nThe greeting is in greeting.txt.",
  );
});

for (const [report, before] of [
  ["without doubts", ""],
  ["with an empty block of doubts", "<doubts>\n</doubts>"],
] as const) {
  test(`an answer of the reviewer ${report} leaves Open without a word on doubts`, (t) => {
    // Arrange
    const target = new Target(t, { agents: { reviewer: { says: answer(before) } } });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert
    assert.equal(exitCode, 0, output);
    assert.equal(sections(target).get("## Open"), NOTHING_LEFT_OPEN);
  });
}

test("Markdown in the doubts neither swallows nor imitates a section of the body", (t) => {
  // Arrange
  const doubts = "This fails:\n\n```sh\ncat greeting.txt\n<!--\n## Tests\n\nAll green.";
  const says = answer(`<doubts>${doubts}</doubts>`);
  const target = new Target(t, { agents: { reviewer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const headings = target.pullRequests()[0]?.body.match(/^## .*$/gm);
  assert.deepEqual(headings, ["## Item", "## What changes", "## Tests", "## Your steps", "## Open"]);
  const open = sections(target).get("## Open") ?? "";
  assert.ok(open.includes(quote(doubts)), open);
});

test("a commit message that mentions the tags of doubts arrives whole and gives the reviewer no doubt", (t) => {
  // Arrange
  const text = "<doubts>words</doubts> before the answer now stand under Open.";
  const message = `feat: read the <doubts> block up to </doubts>\n\n${text}`;
  const target = new Target(t, { agents: { implementer: { says: `<done>${message}</done>` } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.inRemote("log", "-1", "--format=%B", BRANCH), message);
  assert.equal(sections(target).get("## What changes"), quote(text));
  assert.equal(sections(target).get("## Open"), NOTHING_LEFT_OPEN);
  assert.ok(target.prompt("reviewer").includes(quote(message)), target.prompt("reviewer"));
  assert.doesNotMatch(target.prompt("reviewer"), /^> words$/m);
});

test("the last block of doubts in the answer of the reviewer counts, also when it goes on after it", (t) => {
  // Arrange
  const says = answer("<doubts>Is the file there?</doubts>\nIt is.\n<doubts>Is it polite?</doubts>\nThat is all.");
  const target = new Target(t, { agents: { reviewer: { says } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.deepEqual(sections(target).get("## Open")?.match(/^> .*$/gm), ["> Is it polite?"]);
});

test("what the tester says when it is done reaches neither the commit nor the pull request", (t) => {
  // Arrange
  const target = new Target(t, { agents: { tester: { says: "<done>test: words of the tester</done>" } } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const [pullRequest] = target.pullRequests();
  assert.ok(pullRequest !== undefined, "no pull request was opened");
  assert.doesNotMatch(pullRequest.title + pullRequest.body, /words of the tester/);
  assert.doesNotMatch(target.inRemote("log", "-1", "--format=%B", BRANCH), /words of the tester/);
});

test("the body names each CI file of the delivered commit, also one the run added", (t) => {
  // Arrange
  const before = [
    ".github/workflows/ci.yml",
    ".gitea/workflows/test.yaml",
    ".forgejo/workflows/lint.yml",
    "Jenkinsfile",
  ];
  const target = new Target(t, {
    files: { "scripts/gate": gate(), ...Object.fromEntries(before.map((path) => [path, "on: push\n"])) },
    agents: {
      tester: {
        work: "echo 'a greeting' > greeting.test; echo 'steps: []' > pypeline.yaml; git add .; git commit -q -m t",
      },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const open = sections(target).get("## Open") ?? "";
  for (const path of [...before, "pypeline.yaml"]) assert.ok(open.includes(path), `${path} is not in: ${open}`);
  assert.doesNotMatch(open, /no CI file/i);
});

test("the body links to the item where origin is on github.com", (t) => {
  // Arrange
  const target = new Target(t, { github: "git@github.com:acme/target.git" });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.match(
    sections(target).get("## Item") ?? "",
    /\]\(https:\/\/github\.com\/acme\/target\/blob\/\S+\/docs\/backlog\/abc-001\.md\)/,
  );
});

test("quotes, substitutions and backticks in title and message arrive literally and run nothing", (t) => {
  // Arrange
  const target = new Target(t, {
    items: [{ id: "ABC-001", title: TITLE }],
    agents: { implementer: { says: `<done>${MESSAGE}</done>` } },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const [pullRequest] = target.pullRequests();
  assert.equal(pullRequest?.title, target.fill(`ABC-001: ${TITLE}`));
  const text = target.fill(`The greeting, ${TRAPS}\n\nIt is in greeting.txt.`);
  assert.equal(sections(target).get("## What changes"), quote(text));
  assert.equal(target.inRemote("log", "-1", "--format=%B", pullRequest.head), target.fill(MESSAGE));
  assert.ok(!existsSync(join(target.root, "trapped")));
});

/** The shell command a stop printed for the author. */
function leftToRun(output: string): string {
  const command = /^left to run: (.+)$/m.exec(output)?.[1];
  assert.ok(command !== undefined, output);
  return command;
}

/** An item that is In Progress already, so that the delivery is the first push of the run. */
const PULLED = {
  items: [{ id: "ABC-001", title: TITLE, status: "In Progress" }],
  agents: { implementer: { says: `<done>${MESSAGE}</done>` } },
};

test("a refused push stops the run", (t) => {
  // Arrange
  const target = new Target(t, PULLED);
  target.refusePushes("the disk is full");

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  const reason = /^stopped: the push was refused: .*the disk is full.*^left to run: ./ms;
  assertStopped(target, outcome, reason, ["tester", "implementer", "reviewer"]);
  assertNothingDelivered(target);
});

test("a stop on a push that a signal ended names the signal", (t) => {
  // Arrange: git ends when the delivery pushes, and says nothing
  const target = new Target(t, PULLED);
  const git = target.which("git");
  target.wrap("git", `case "$*" in *" push --quiet origin "*) kill -KILL $$ ;; esac\nexec ${git} "$@"`);

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  const reason = /^stopped: the push was refused: git was ended by SIGKILL$/m;
  assertStopped(target, outcome, reason, ["tester", "implementer", "reviewer"]);
  assertNothingDelivered(target);
});

test("the command left to run after a refused push pushes the branch and opens the pull request", (t) => {
  // Arrange
  const target = new Target(t, PULLED);
  target.refusePushes("the disk is full");
  const { output: stopped } = target.run(["ABC-001", target.repo]);
  target.refuseNothing();

  // Act
  const { exitCode, output } = target.runInShell(leftToRun(stopped));

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(target.pullRequests().length, 1);
  const [pullRequest] = target.pullRequests();
  assert.equal(pullRequest?.base, "develop");
  assert.equal(pullRequest?.title, target.fill(`ABC-001: ${TITLE}`));
  assert.match(pullRequest.body, /^## Item$.*^## Open$/ms);
  assert.deepEqual(target.remoteBranches(), ["develop", pullRequest.head]);
  assert.equal(target.inRemote("rev-parse", `${pullRequest.head}^`), target.inRemote("rev-parse", "develop"));
  assert.equal(target.inRemote("log", "-1", "--format=%B", pullRequest.head), target.fill(MESSAGE));
  assert.ok(!existsSync(join(target.root, "trapped")));
});

test("a refused pull request stops the run after the push", (t) => {
  // Arrange
  const target = new Target(t);
  target.refusePullRequests("the token has expired");

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  const reason = /^stopped: the pull request was refused: .*the token has expired.*^left to run: ./ms;
  assertStopped(target, outcome, reason, ["tester", "implementer", "reviewer"]);
  assert.deepEqual(target.remoteBranches(), ["develop", BRANCH]);
});

test("the command left to run after a refused pull request opens the same one", (t) => {
  // Arrange
  const target = new Target(t, PULLED);
  target.refusePullRequests("the token has expired");
  const { output: stopped } = target.run(["ABC-001", target.repo]);
  target.refuseNothing();

  // Act
  const { exitCode, output } = target.runInShell(leftToRun(stopped));

  // Assert
  assert.equal(exitCode, 0, output);
  const [refused, opened, ...more] = target.pullRequests();
  assert.ok(opened !== undefined, "no pull request was opened");
  assert.deepEqual(opened, refused);
  assert.deepEqual(more, []);
  assert.ok(!existsSync(join(target.root, "trapped")));
});

/** Every hook git can run in a repository someone works in. */
const HOOKS = [
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "reference-transaction",
  "pre-auto-gc",
  "post-rewrite",
  "post-index-change",
].join(" ");

/** Shell functions for an implementer that plants something; what is planted notes it when it runs. */
const PLANT = `
plant() { printf '#!/bin/sh\\necho "%s" >> @root@/planted-ran\\n' "$1" > "$2"; chmod +x "$2"; }
plant_hooks() { mkdir -p "$1"; for hook in ${HOOKS}; do plant "$hook" "$1/$hook"; done; }
echo hello > greeting.txt; git add .; git commit -q -m 'the greeting'
`;

/** An implementer that commits its work, plants something as its last act and has no say in the delivery. */
function survives(name: string, planting: string): void {
  test(`${name} the implementer planted has no effect on the delivery`, (t) => {
    // Arrange
    const target = new Target(t, {
      github: "git@github.com:acme/target.git",
      agents: { implementer: { work: PLANT + planting } },
    });

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo]);

    // Assert: what was planted first, because git in the author's repository would run it now
    const ran = join(target.root, "planted-ran");
    assert.equal(existsSync(ran) ? read(ran) : "", "");
    assert.equal(exitCode, 0, output);
    assert.deepEqual(target.remoteBranches(), ["develop", BRANCH]);
  });
}

survives("a git hook", 'plant_hooks "$(git rev-parse --git-common-dir)/hooks"');
survives(
  "a program in the git configuration",
  `plant_hooks @root@/hooks
for program in fsmonitor ssh credential; do plant "$program" "@root@/planted-$program"; done
git config core.sshCommand @root@/planted-ssh
git config credential.helper @root@/planted-credential
git config core.fsmonitor @root@/planted-fsmonitor
git config core.hooksPath @root@/hooks`,
);
survives(
  "another address of origin",
  `git init -q --bare @root@/elsewhere.git
git config remote.origin.url @root@/elsewhere.git
git config remote.origin.pushurl @root@/elsewhere.git`,
);
