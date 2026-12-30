// Runs that do not start because their dev container cannot be created or used.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { DEFINITION, gate, refuses, refusesDefinition, Target, WITHOUT_CONTAINERS } from "./target.ts";

const image = DEFINITION.image;
const built = { build: { dockerfile: "Dockerfile" }, remoteUser: "node" };
refusesDefinition("when the image cannot be built", built, /cannot be created: .*build/, {
  ".devcontainer/Dockerfile": `FROM ${image}\nRUN echo broken-on-purpose; exit 7\n`,
});
refusesDefinition("when a create command fails", { ...DEFINITION, onCreateCommand: "exit 7" }, /cannot be created: .*exit 7/);
refusesDefinition("when the dev container has no git", built, /git does not start/, {
  ".devcontainer/Dockerfile": `FROM ${image}\nRUN rm /usr/bin/git\n`,
});

if (!WITHOUT_CONTAINERS) {
  refuses(
    "when Claude Code does not start in the dev container",
    {
      devContainer: DEFINITION,
      files: { "scripts/gate": gate() },
      arrange: (target) => writeFileSync(join(target.root, "fakes", "claude"), "#!/no/such/loader\n"),
    },
    "ABC-001",
    /not started: .*Claude Code/,
  );
}

test("a run starts although the proxy leaves the tool for dev containers without an answer once", { skip: WITHOUT_CONTAINERS }, async (t) => {
  // Arrange: a folder for temporary files of its own, because the tool keeps there what it has downloaded
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });
  const temporary = join(target.root, "temporary");
  mkdirSync(temporary);
  let connections = 0;
  const proxy = createServer((socket) => {
    socket.on("error", () => {});
    if (++connections > 1) socket.destroy();
  });
  await once(proxy.listen(0, "127.0.0.1"), "listening");
  t.after(() => proxy.close());
  const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const names = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"];
  const env = { ...Object.fromEntries(names.map((name) => [name, address])), TMPDIR: temporary };

  // Act
  const run = target.start(["ABC-001", target.repo], env);
  t.after(() => run.kill("SIGKILL"));
  let said = "";
  run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  await once(run, "close", { signal: AbortSignal.timeout(180_000) });

  // Assert
  assert.ok(connections > 1, said);
  assert.match(said, /^stopped: the gate is red on the base/m);
});

test("a run without Docker and Podman does not start and does not take Bubblewrap", (t) => {
  // Arrange: only what the command needs before it
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": gate() } });
  const before = target.state();
  const links = ["git", "sh", "node", "uv", "bwrap", "claude"].map((name) => `ln -s "$(command -v ${name})" .`);
  target.runInShell(`mkdir only && cd only && ${links.join("; ")}`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { PATH: join(target.root, "only") });

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /not started: .*Docker.*Podman/);
  assert.deepEqual(target.state(), before);
});
