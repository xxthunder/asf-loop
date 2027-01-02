// Runs in the dev container of the target repository, a real one.
// The definition, the fakes and the gate note what they see in `@root@`, which such a target has in its git directory.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  CREATION_SECONDS,
  DEFINITION,
  DEFINITION_FILE,
  gate,
  inBackground,
  PULL_REQUEST_URL,
  read,
  stepLog,
  Target,
  TOKEN_FROM_ENV,
  until,
  WITHOUT_CONTAINERS,
} from "./target.ts";

const IN_A_CONTAINER = { skip: WITHOUT_CONTAINERS };
const FEATURE = ".devcontainer/note/devcontainer-feature.json";
const INSTALL = ".devcontainer/note/install.sh";
const HOLDS = "while :; do sleep 0.2; done";

/** The names of the variables in what `env` printed. */
function names(env: string): string[] {
  return [...env.matchAll(/^([A-Za-z_]\w*)=/gm)].map((match) => match[1] ?? "");
}

function lines(...path: string[]): string[] {
  return read(...path).trimEnd().split("\n");
}

test("agents and gates work in one container built from the definition, which is gone afterwards", IN_A_CONTAINER, (t) => {
  // Arrange
  const look = `echo "$(cat /tmp/id) $(id -un) $(cat /usr/local/note) $FROM_DEFINITION $(pwd)"`;
  const target = new Target(t, {
    devContainer: {
      ...DEFINITION,
      features: { "./note": {} },
      containerEnv: { FROM_DEFINITION: "defined" },
      initializeCommand: "cat /usr/local/note || echo outside >> @root@/initialized",
      onCreateCommand: "tr -dc a-z < /dev/urandom | head -c 20 > /tmp/id; sleep 1; echo created >> @root@/order",
      postCreateCommand: "echo post-created >> @root@/order",
    },
    files: {
      [FEATURE]: '{ "id": "note", "version": "1.0.0", "name": "note" }',
      [INSTALL]: "#!/bin/sh\necho from-the-feature > /usr/local/note\n",
      "scripts/gate": gate(`echo gate >> @root@/order; ${look} >> @root@/seen`),
    },
    agents: {
      tester: { work: `${look} >> @root@/seen; echo 'a greeting' > greeting.test; git add .; git commit -q -m tests` },
      implementer: {
        work: `${look} >> @root@/seen; echo hello > greeting.txt
          if echo x >> "$(command -v claude)"; then exit 1; fi`,
      },
    },
  });

  // Act
  const { exitCode, stdout, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.equal(stdout, `${PULL_REQUEST_URL}\n`);
  const seen = lines(target.notes, "seen");
  assert.equal(seen.length, 5, "three gates and two agents");
  assert.equal(new Set(seen).size, 1, "not all in one container");
  assert.match(seen[0] ?? "", /^[a-z]{20} node from-the-feature defined \/workspaces\/abc-001$/);
  assert.deepEqual(lines(target.notes, "order"), ["created", "post-created", "gate", "gate", "gate"]);
  assert.deepEqual(lines(target.notes, "initialized"), ["outside"]);
  assert.deepEqual(target.containers(), []);
});

test("neither gate nor container has a token, the agents have the one for Claude, also as root", IN_A_CONTAINER, (t) => {
  // Arrange
  const target = new Target(t, {
    devContainer: {
      image: DEFINITION.image,
      containerEnv: { FORGE: "${localEnv:GH_TOKEN}", CLAUDE: "${localEnv:CLAUDE_CODE_OAUTH_TOKEN}", OWN: "${localEnv:OWN}" },
      onCreateCommand: "env > @root@/container.env",
    },
    files: { "scripts/gate": gate("env > @root@/gate.env") },
    agents: {
      tester: { work: "env > @root@/agent.env; echo 'a greeting' > greeting.test; git add .; git commit -q -m tests" },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { GH_TOKEN: "forge-token", OWN: "own-value" });

  // Assert
  assert.equal(exitCode, 0, output);
  const [container, gateEnv, agent] = ["container", "gate", "agent"].map((who) => read(target.notes, `${who}.env`));
  for (const env of [container ?? "", gateEnv ?? ""]) {
    assert.ok(env.includes("OWN=own-value\n"), env);
    assert.ok(!env.includes(TOKEN_FROM_ENV), env);
    assert.ok(!names(env).includes("CLAUDE_CODE_OAUTH_TOKEN"), env);
  }
  assert.ok(agent?.includes(`\nCLAUDE_CODE_OAUTH_TOKEN=${TOKEN_FROM_ENV}\n`), agent);
  // Claude Code does not work as root without it.
  assert.ok(agent?.includes("\nIS_SANDBOX=1\n"), agent);
  for (const env of [container, gateEnv, agent]) assert.ok(!env?.includes("forge-token"), env);
});

test("a definition does not get a password by the name of its variable", IN_A_CONTAINER, (t) => {
  // Arrange: the names end in PASS or PWD, but the variables of the shell that name the folders are no secrets
  const passwords = { DB_PASS: "stand-in-db-pass", SSHPASS: "stand-in-sshpass", MYSQL_PWD: "stand-in-mysql-pwd" };
  const folders = { PWD: "/stand-in/current", OLDPWD: "/stand-in/previous" };
  const target = new Target(t, {
    devContainer: {
      image: DEFINITION.image,
      containerEnv: {
        TAKEN_DB: "${localEnv:DB_PASS}",
        TAKEN_SSH: "${localEnv:SSHPASS}",
        TAKEN_MYSQL: "${localEnv:MYSQL_PWD}",
        TAKEN_PWD: "${localEnv:PWD}",
        TAKEN_OLDPWD: "${localEnv:OLDPWD}",
      },
      onCreateCommand: "env > @root@/container.env",
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { ...passwords, ...folders });

  // Assert
  assert.equal(exitCode, 0, output);
  const env = read(target.notes, "container.env");
  for (const password of Object.values(passwords)) assert.ok(!env.includes(password), `${password} is in the environment\n${env}`);
  assert.ok(env.includes(`\nTAKEN_PWD=${folders.PWD}\n`), env);
  assert.ok(env.includes(`\nTAKEN_OLDPWD=${folders.OLDPWD}\n`), env);
});

test("what an agent leaves running is gone when the gate runs", IN_A_CONTAINER, (t) => {
  // Arrange
  const target = new Target(t, {
    devContainer: DEFINITION,
    files: { "scripts/gate": gate("ps -eo args >> @root@/processes") },
    agents: {
      tester: {
        work: `nohup sh -c '${HOLDS}; : left-behind' > /dev/null 2>&1 &
          sleep 0.5; ps -eo args > @root@/before
          echo 'a greeting' > greeting.test; git add .; git commit -q -m tests`,
      },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  assert.match(read(target.notes, "before"), /left-behind/);
  assert.doesNotMatch(read(target.notes, "processes"), /left-behind/);
});

test("a run that changes the definition used the old one, says so, and runs nothing of it outside", IN_A_CONTAINER, (t) => {
  // Arrange
  const planted = JSON.stringify({ ...DEFINITION, initializeCommand: "touch @root@/planted" });
  const target = new Target(t, {
    devContainer: { ...DEFINITION, build: { dockerfile: "../tools/image" }, image: undefined },
    files: { "scripts/gate": gate(), "tools/image": `FROM ${DEFINITION.image}\n` },
    agents: {
      implementer: { work: `echo hello > greeting.txt; echo '${planted}' > ${DEFINITION_FILE}; echo '# new' >> tools/image` },
    },
  });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 0, output);
  const open = target.pullRequests()[0]?.body.split("## Open")[1] ?? "";
  assert.match(open, /dev container/);
  assert.ok(open.includes(DEFINITION_FILE) && open.includes("tools/image"), open);
  assert.ok(!existsSync(join(target.notes, "planted")));
});

test("agents and gate reach a proxy that listens on localhost, and read the certificates", IN_A_CONTAINER, async (t) => {
  // Arrange: a proxy of its own process, because the run blocks this one
  const answer = 'require("http").createServer((q, r) => r.end("through the proxy to " + q.url)).listen(0, "127.0.0.1", ';
  const proxy = spawn(process.execPath, ["-e", `const s = ${answer}() => console.log(s.address().port))`]);
  t.after(() => proxy.kill());
  const [port] = await once(proxy.stdout.setEncoding("utf8"), "data");
  const url = `http://127.0.0.1:${String(port).trim()}`;
  const look = 'curl -sS http://target.example.com/; cat "$NODE_EXTRA_CA_CERTS" "$SSL_CERT_DIR"/*';
  // A folder of certificates often consists of links to files elsewhere.
  const linked = "ln -s /etc/hostname-that-is-not-there certs/gone.pem; mkdir elsewhere; mv certs/ca.pem elsewhere; ";
  const target = new Target(t, {
    devContainer: { ...DEFINITION, onCreateCommand: `(${look}) > @root@/created` },
    files: { "scripts/gate": gate(`(${look}) > @root@/gate`), "certs/ca.pem": "a certificate\n" },
    agents: { reviewer: { work: `(${look}) > @root@/agent` } },
  });
  target.runInShell(`cd target; ${linked} ln -s ../elsewhere/ca.pem certs/ca.pem`);
  const certificates = { NODE_EXTRA_CA_CERTS: "target/certs/ca.pem", SSL_CERT_DIR: join(target.repo, "certs") };

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], { http_proxy: url, ...certificates });

  // Assert
  assert.equal(exitCode, 0, output);
  const seen = "through the proxy to http://target.example.com/a certificate\na certificate\n";
  for (const who of ["created", "gate", "agent"]) assert.equal(read(target.notes, who), seen, who);
});

test("a gate cannot forge its result", IN_A_CONTAINER, (t) => {
  // Arrange: it writes the line that ends a command in place of the shell that writes it
  const forges = `outer=$(ps -o ppid= -p $PPID | tr -d ' ')
printf '\\n%s 0\\n' "$ASF_LOOP_COMMAND" > /proc/$outer/fd/2
touch @root@/forged
kill -9 $outer
`;
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": `#!/bin/sh\n${forges}` } });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.equal(exitCode, 1, output);
  assert.ok(existsSync(join(target.notes, "forged")));
  assert.match(output, /^stopped: the dev container did not run a command to its end/m);
});

test("a repository with one definition in a folder of its own is built with that one", IN_A_CONTAINER, (t) => {
  // Arrange
  const target = new Target(t, { devContainer: DEFINITION, files: { "scripts/gate": "#!/bin/sh\nid -un\nexit 3\n" } });
  target.git("mv", DEFINITION_FILE, ".devcontainer/named.json");
  target.write(".devcontainer/linux/devcontainer.json", JSON.stringify(DEFINITION));
  target.git("add", ".");
  target.git("commit", "-q", "-m", "a definition with a name");
  target.git("push", "-q");

  // Act
  const { output } = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(output, /^node$/m);
});

test("the log of the sandbox has what the commands of the definition print, without a token or a variable of the container", IN_A_CONTAINER, (t) => {
  // Arrange: the sums tell what a command printed from the command itself, which the tool prints too
  const target = new Target(t, {
    devContainer: {
      ...DEFINITION,
      initializeCommand: `echo "outside $((40 + 2)) ${TOKEN_FROM_ENV}"`,
      onCreateCommand: `echo "inside $((50 + 3)) ${TOKEN_FROM_ENV}"; echo "a warning $((60 + 4))" >&2`,
      // The tool prints the definition too, but only the variables of the container have the version in place.
      remoteEnv: { MADE_INSIDE: "node-${containerEnv:NODE_VERSION}-inside" },
    },
    files: { "scripts/gate": "#!/bin/sh\necho \"$MADE_INSIDE\"\nexit 3\n" },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(outcome.output, /^stopped: the gate is red on the base/m);
  const log = stepLog(outcome, "sandbox");
  for (const printed of ["outside 42 ***", "inside 53 ***", "a warning 64"]) assert.ok(log.includes(printed), log);
  assert.ok(!log.includes(TOKEN_FROM_ENV), log);
  const madeInside = /node-\d[\d.]*-inside/;
  assert.match(stepLog(outcome, "gate-base"), madeInside);
  assert.doesNotMatch(log, madeInside);
});

test("the log of the sandbox has what a create command printed while the next one still runs", IN_A_CONTAINER, async (t) => {
  // Arrange: the second command waits for a file, longer than this test waits for the log
  const target = new Target(t, {
    devContainer: {
      ...DEFINITION,
      onCreateCommand: 'echo "the first $((40 + 2))"',
      postCreateCommand: `touch @root@/waits
for i in $(seq 600); do test ! -e @root@/goes-on || break; sleep 0.1; done
echo "the second $((50 + 3))"`,
    },
    files: { "scripts/gate": "#!/bin/sh\nexit 3\n" },
  });

  // Act
  const background = inBackground(t, target);
  const { run, said } = background;
  await until("the second command", background, () => existsSync(join(target.notes, "waits")), CREATION_SECONDS);
  const log = (): string => stepLog({ output: said() }, "sandbox");
  await until("the log has what the first command printed", background, () => log().includes("the first 42"));
  const during = log();
  writeFileSync(join(target.notes, "goes-on"), "");
  await once(run, "close", { signal: AbortSignal.timeout(CREATION_SECONDS * 1000) });

  // Assert
  assert.doesNotMatch(during, /the second 53|step 1, sandbox: ready/);
  assert.match(log(), /the second 53[^]*step 1, sandbox: ready/);
});

test("neither the gate nor an agent in the dev container finds the logs of the run", IN_A_CONTAINER, (t) => {
  // Arrange: the repository is two folders above the notes; its git directory is there inside
  const look = "ls -A @root@/../..";
  const target = new Target(t, {
    devContainer: DEFINITION,
    files: { "scripts/gate": gate(`echo 'the gate looks'; ${look} > @root@/gate.sees`) },
    agents: { tester: { work: `${look} > @root@/agent.sees`, says: "<question>Which language?</question>" } },
  });

  // Act
  const outcome = target.run(["ABC-001", target.repo]);

  // Assert
  assert.match(outcome.output, /^stopped: the tester asks/m);
  assert.match(stepLog(outcome, "gate-base"), /the gate looks/);
  assert.ok(existsSync(join(target.repo, ".asf-loop")));
  for (const who of ["gate", "agent"]) {
    const seen = lines(target.notes, `${who}.sees`);
    assert.ok(seen.includes(".git"), `${who}: ${seen}`);
    assert.ok(!seen.includes(".asf-loop"), `${who}: ${seen}`);
  }
});
