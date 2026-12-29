import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GREEN, refuses, Target } from "./target.ts";

refuses("for an item that is missing", {}, "ABC-002", /ABC-002: no such item/);
refuses("for something that is no item ID", {}, "../README", /"\.\.\/README" is not an item ID/);
refuses(
  "for an epic",
  { items: [{ id: "ABC-001" }, { id: "ABC-001a" }] },
  "ABC-001",
  /ABC-001 is an epic/,
);
refuses(
  "for an item that is Done",
  { items: [{ id: "ABC-001", status: "Done (2026-01-02)" }] },
  "ABC-001",
  /ABC-001 is Done \(2026-01-02\), neither Open nor In Progress/,
);

const RULES = "# Rules\n\n";
const gate = (value: string): string => `${RULES}## Closed loop\n\n- **Gate**: ${value}\n`;
const delivery = (value: string): string => `${RULES}## Integration\n\n- **Delivery**: ${value}\n`;

refuses("in a repository without a gate", { files: {} }, "ABC-001", /no gate: .*AGENTS\.md.*scripts\/gate/s);
refuses(
  "in a repository whose scripts/gate is not executable",
  { files: { "scripts/gate": "exit 0\n" } },
  "ABC-001",
  /no gate: .*scripts\/gate/s,
);
refuses(
  "for a Gate line without a command in backticks",
  { files: { "scripts/gate": GREEN, "AGENTS.md": gate("the usual one") } },
  "ABC-001",
  /line Gate .*backticks/,
);
refuses(
  "for a delivery that nobody knows",
  { files: { "scripts/gate": GREEN, "AGENTS.md": delivery("`carrier-pigeon`") } },
  "ABC-001",
  /unknown delivery "carrier-pigeon"/,
);
refuses(
  "for the delivery fast-forward, which is not supported yet",
  { files: { "scripts/gate": GREEN, "AGENTS.md": delivery("`fast-forward`, without a pull request") } },
  "ABC-001",
  /fast-forward is not supported yet/,
);

refuses(
  "while the branch of an earlier run is there",
  { arrange: (target) => void target.git("branch", "feature/ABC-001-a-greeting-for-everyone") },
  "ABC-001",
  /the branch feature\/ABC-001-a-greeting-for-everyone of an earlier run is still there/,
);
refuses(
  "while the branch of an earlier run is on the remote, whatever its title was",
  {
    arrange: (target) =>
      void target.git("push", "-q", "origin", "develop:refs/heads/feature/ABC-001-an-older-title"),
  },
  "ABC-001",
  /the branch feature\/ABC-001-an-older-title of an earlier run on origin is still there/,
);
refuses(
  "while the worktree of an earlier run is there",
  { arrange: (target) => void mkdirSync(target.worktree("ABC-001"), { recursive: true }) },
  "ABC-001",
  /the worktree \S+\/target\.worktrees\/abc-001 of an earlier run is still there/,
);
refuses(
  "when its worktree cannot be created",
  { arrange: (target) => writeFileSync(`${target.repo}.worktrees`, "a file in the way") },
  "ABC-001",
  /not started: .*target\.worktrees/,
);
refuses(
  "when its branch cannot be created",
  { arrange: (target) => void target.git("branch", "feature") },
  "ABC-001",
  /not started: .*refs\/heads\/feature/,
);
refuses(
  "when the remote refuses the pull",
  { arrange: (target) => target.refusePushes("develop is protected") },
  "ABC-001",
  /develop is protected/,
);
refuses(
  "where Bubblewrap is missing",
  {
    arrange: (target) => {
      const bin = join(target.root, "bin");
      mkdirSync(bin);
      for (const program of ["git", "uv"]) symlinkSync(target.which(program), join(bin, program));
      return { PATH: bin, ASF_LOOP_SANDBOX: "" };
    },
  },
  "ABC-001",
  /Bubblewrap/,
);

/** Lets git reach local paths only: a run that asks another address ends there, without a network. */
const NO_NETWORK: NodeJS.ProcessEnv = { GIT_ALLOW_PROTOCOL: "file" };

// The sandbox shows the configuration of the repository, so a password in it would reach the agents.
for (const [where, config, password] of [
  ["the URL of origin", { "remote.origin.url": "https://author:hunter2@example.com/target.git" }, ["hunter2"]],
  ["the push URL of origin", { "remote.origin.pushurl": "http://author:hunter2@example.com/target.git" }, ["hunter2"]],
  [
    "the URL of origin, with a slash in it",
    { "remote.origin.url": "https://author:s3kr1t/t0ken@example.com/target.git" },
    ["s3kr1t", "t0ken"],
  ],
  [
    "what insteadOf makes of the URL of origin",
    {
      "remote.origin.url": "https://example.com/target.git",
      "url.https://author:hunter2@example.com/.insteadOf": "https://example.com/",
    },
    ["hunter2"],
  ],
  [
    "what pushInsteadOf makes of the URL of origin",
    {
      "remote.origin.url": "https://example.com/target.git",
      "url.https://author:hunter2@example.com/.pushInsteadOf": "https://example.com/",
    },
    ["hunter2"],
  ],
] as const) {
  refuses(
    `with a password in ${where}, and names a credential helper instead`,
    {
      unsaid: password,
      arrange: (target) => {
        for (const [key, value] of Object.entries(config)) target.git("config", key, value);
        return NO_NETWORK;
      },
    },
    "ABC-001",
    /not started: /,
    /origin/,
    /password/,
    /credential helper/,
  );
}

for (const [what, address, transport] of [
  ["a user name alone in its https URL", "https://author@example.com/target.git", "https"],
  ["an ssh address", "git@example.com:target.git", "ssh"],
] as const) {
  test(`a run gets as far as asking the remote where origin holds ${what}`, (t) => {
    // Arrange
    const target = new Target(t);
    target.git("remote", "set-url", "origin", address);

    // Act
    const { exitCode, output } = target.run(["ABC-001", target.repo], NO_NETWORK);

    // Assert
    assert.equal(exitCode, 2, output);
    assert.match(output, new RegExp(`not started: .*transport '${transport}' not allowed`));
  });
}

test("a run does not start in a folder that is no repository", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.root]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /not a git repository/);
});

test("a call without a repository shows the usage", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001"]);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^usage: asf-loop <item-id> <path of its repository>$/m);
});
