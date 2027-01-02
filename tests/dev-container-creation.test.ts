// Runs that do not start because their dev container cannot be created or used.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  DEFINITION,
  ENGINE,
  gate,
  logFolder,
  namedLog,
  read,
  refuses,
  refusesDefinition,
  stepLog,
  Target,
  TOKEN_FROM_ENV,
  WITHOUT_CONTAINERS,
} from "./target.ts";

const image = DEFINITION.image;
const built = { build: { dockerfile: "Dockerfile" }, remoteUser: "node" };
refusesDefinition("when the image cannot be built", built, /cannot be created: .*build/, {
  ".devcontainer/Dockerfile": `FROM ${image}\nRUN echo broken-on-purpose; exit 7\n`,
});
refusesDefinition("when a create command fails", { ...DEFINITION, onCreateCommand: "exit 7" }, /cannot be created: .*exit 7/);
refusesDefinition(
  "when a create command of root fails after it has written files",
  { image, onCreateCommand: "mkdir made-by-root && touch made-by-root/file && exit 7" },
  /cannot be created: .*exit 7/,
);

test("a run that does not start because a create command fails keeps and names the log with its output, and shows no token", { skip: WITHOUT_CONTAINERS }, (t) => {
  // Arrange: the sum tells what the command printed from the command itself, which the tool prints too
  const onCreateCommand = 'echo "no package $((40 + 2)) TOKEN"; exit 7'.replace("TOKEN", TOKEN_FROM_ENV);
  const target = new Target(t, { devContainer: { ...DEFINITION, onCreateCommand }, files: { "scripts/gate": gate() } });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(outcome.exitCode, 2, outcome.output);
  assert.match(outcome.output, /^not started: [^]*^log: /m);
  assert.equal(namedLog(outcome), join(logFolder(outcome), "01-sandbox.log"));
  assert.match(stepLog(outcome, "sandbox"), /no package 42 \*\*\*[^]*step 1, sandbox: failed/);
  for (const text of [outcome.output, stepLog(outcome, "sandbox")]) assert.ok(!text.includes(TOKEN_FROM_ENV), text);
  assert.equal(target.git("status", "--porcelain"), "");
});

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

/**
 * Runs the command against a proxy that keeps its first connection open without an answer and closes every later
 * one, and waits for the end of the run. A run that does not end in time fails the test, and what it started is killed.
 */
async function runBehindSilentProxy(
  t: TestContext,
  target: Target,
): Promise<{ connections: number; exitCode: number | null; said: string }> {
  // The tool keeps what it has downloaded in a folder for temporary files of its own
  const temporary = join(target.root, "temporary");
  mkdirSync(temporary);
  let connections = 0;
  const sockets = new Set<Socket>();
  const proxy = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    if (++connections > 1) socket.destroy();
  });
  await once(proxy.listen(0, "127.0.0.1"), "listening");
  // The connection left open would keep the test run alive after its end.
  t.after(() => {
    proxy.close();
    for (const socket of sockets) socket.destroy();
  });
  const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const names = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"];
  const env = { ...Object.fromEntries(names.map((name) => [name, address])), TMPDIR: temporary };

  const run = target.start(["ABC-001", target.repo], env);
  // The tool has a process group of its own and outlives the run: every process of this target has its home.
  t.after(() => {
    run.kill("SIGKILL");
    const home = join(target.root, "home");
    // Not through the target: its folder may be gone by now.
    spawnSync("sh", ["-c", `kill -9 $(grep -laF "HOME=${home}" /proc/[0-9]*/environ 2> /dev/null | cut -d / -f 3) 2> /dev/null; true`]);
  });
  let said = "";
  run.stderr?.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  await once(run, "close", { signal: AbortSignal.timeout(180_000) });
  return { connections, exitCode: run.exitCode, said };
}

test("a run starts although the proxy leaves the tool for dev containers without an answer once, and the log says so", { skip: WITHOUT_CONTAINERS }, async (t) => {
  // Arrange
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });

  // Act
  const { connections, said } = await runBehindSilentProxy(t, target);

  // Assert
  assert.ok(connections > 1, said);
  assert.match(said, /^stopped: the gate is red on the base/m);
  assert.match(stepLog({ output: said }, "sandbox"), /\bsa(id|ys) nothing\b|\bsilen(t|ce)\b/i);
});

test("a run starts although the image has to be pulled for longer than the tool says nothing", { skip: WITHOUT_CONTAINERS }, (t) => {
  // Arrange: an image at a registry that cannot be reached, so that the tool pulls it itself and keeps the output
  const name = `127.0.0.1:1/asf-loop-test/slow-pull-${process.pid}:1`;
  const target = new Target(t, { devContainer: { ...DEFINITION, image: name }, files: { "scripts/gate": "#!/bin/sh\nexit 3\n" } });
  const docker = target.which(ENGINE ?? "docker");
  t.after(() => void spawnSync(docker, ["rmi", name]));
  const slowPull = `if test "$1" = pull; then
  echo "$*" >> @root@/pulls
  sleep 62
  ${docker} tag ${image} ${name} && exit 0
  exit 1
fi`;
  target.wrap("docker", `${slowPull}\nexec ${docker} "$@"`);

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" });

  // Assert
  assert.equal(exitCode, 1, output);
  assert.match(output, /^stopped: the gate is red on the base \(exit code 3\)$/m);
  assert.equal(read(target.notes, "pulls").trimEnd().split("\n").length, 1);
});

test(
  "a run does not wait for ever when the proxy leaves the registry of a feature without an answer",
  { skip: WITHOUT_CONTAINERS },
  async (t) => {
    // Arrange
    const definition = { ...DEFINITION, features: { "ghcr.io/devcontainers/features/github-cli:1": {} } };
    const target = new Target(t, { devContainer: definition, files: { "scripts/gate": gate() } });
    const before = target.state();

    // Act
    const { connections, exitCode, said } = await runBehindSilentProxy(t, target);

    // Assert
    assert.equal(exitCode, 2, said);
    assert.match(said, /^not started: /m);
    assert.ok(connections > 1, said);
    assert.deepEqual(target.state(), before);
  },
);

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
