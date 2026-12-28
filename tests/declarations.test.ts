import assert from "node:assert/strict";
import { test } from "node:test";
import { gate, Target } from "./target.ts";

const RED = "#!/bin/sh\nexit 1\n";
const CLOSED_LOOP = "# Rules\n\n## Closed loop\n\n- **Gate**: `checks/all`, run from the root, not `make`\n";

test("the gate the Gate line names runs instead of scripts/gate", (t) => {
  // Arrange
  const target = new Target(t, { files: { "AGENTS.md": CLOSED_LOOP, "checks/all": gate(), "scripts/gate": RED } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

test("the lines come from CLAUDE.md where there is no AGENTS.md", (t) => {
  // Arrange
  const target = new Target(t, { files: { "CLAUDE.md": CLOSED_LOOP, "checks/all": gate() } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

test("CLAUDE.md names nothing where there is an AGENTS.md", (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "AGENTS.md": "# Rules\n", "CLAUDE.md": CLOSED_LOOP, "checks/all": RED, "scripts/gate": gate() },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

test("a Gate line in another section names nothing", (t) => {
  // Arrange
  const rules = "# Rules\n\n## Closed loop\n\nNo gate here.\n\n## Farm\n\n- **Gate**: `checks/all`\n";
  const target = new Target(t, { files: { "AGENTS.md": rules, "checks/all": RED, "scripts/gate": gate() } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});

test("the delivery pull-request is accepted", (t) => {
  // Arrange
  const rules = "# Rules\n\n## Integration\n\n- **Delivery**: `pull-request`\n";
  const target = new Target(t, { files: { "AGENTS.md": rules, "scripts/gate": gate() } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /delivery: pull-request/);
  assert.equal(exitCode, 0, output);
});

test("a repository without a Delivery line is delivered to by pull request", (t) => {
  // Arrange
  const target = new Target(t);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.match(output, /delivery: pull-request/);
  assert.equal(target.pullRequests().length, 1);
});

test("the item and the lines count as the remote's default branch has them, not as the checkout does", (t) => {
  // Arrange
  const target = new Target(t);
  target.git("switch", "-q", "-c", "local");
  target.write("AGENTS.md", `${CLOSED_LOOP}\n## Integration\n\n- **Delivery**: \`fast-forward\`\n`);
  target.write("checks/all", RED);
  target.write("docs/backlog/abc-001.md", "---\nstatus: Done (2026-01-02)\n---\n\n# [ABC-001] A greeting\n");
  target.git("add", ".");
  target.git("commit", "-q", "-m", "only here");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /gate: scripts\/gate, delivery: pull-request/);
  assert.equal(exitCode, 0, output);
});

test("a change on the remote counts that the local repository has not fetched yet", (t) => {
  // Arrange
  const target = new Target(t);
  target.write("AGENTS.md", CLOSED_LOOP);
  target.write("checks/all", gate());
  target.git("add", ".");
  target.git("commit", "-q", "-m", "name the gate");
  target.git("push", "-q");
  target.git("reset", "-q", "--hard", "HEAD~1");
  target.git("update-ref", "refs/remotes/origin/develop", "HEAD");

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /gate: checks\/all/);
  assert.equal(exitCode, 0, output);
});

test("a code block in the section does not end it", (t) => {
  // Arrange
  const rules = "## Closed loop\n\n```sh\n# prepare\nmake\n```\n\n- **Gate**: `checks/all`\n";
  const target = new Target(t, { files: { "AGENTS.md": rules, "checks/all": gate() } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
});
