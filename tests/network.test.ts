// What of the author's environment reaches the real sandbox: the proxy and the CA, nothing else, and not the logs.
// The start goes on after this sandbox is open, and can be interrupted there or fail.
// The gate looks around in there and is red, so that the command prints what it saw.
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  inBackground,
  logFolder,
  namedLog,
  NETWORK_VARIABLES,
  type Outcome,
  refuses,
  stepLog,
  Target,
  TOKEN_FROM_ENV,
  until,
  WITHOUT_BUBBLEWRAP,
} from "./target.ts";

const REAL_SANDBOX: NodeJS.ProcessEnv = { ASF_LOOP_SANDBOX: "" };
const IN_THE_SANDBOX = { skip: WITHOUT_BUBBLEWRAP };

const PROXIES: NodeJS.ProcessEnv = {
  HTTPS_PROXY: "http://proxy.example.com:3128",
  HTTP_PROXY: "http://proxy.example.com:3129",
  NO_PROXY: "localhost,.example.com",
  https_proxy: "http://proxy.example.com:3130",
  http_proxy: "proxy.example.com:3131",
  no_proxy: "127.0.0.1",
};

/** A target whose gate runs a shell command and is red on the base. */
function looking(t: TestContext, command: string): Target {
  return new Target(t, { files: { "scripts/gate": `#!/bin/sh\n${command}\nexit 1\n` } });
}

/** The gate ran and the run stopped on it, so what is missing in the output was missing inside. */
function assertLooked({ exitCode, output }: Outcome): void {
  assert.equal(exitCode, 1, output);
  assert.match(output, /the gate is red on the base/);
}

/** The names of the variables `env` printed. */
function names(output: string): string[] {
  return [...output.matchAll(/^([A-Za-z_]\w*)=/gm)].map((match) => match[1] ?? "");
}

/**
 * The CA variables, each naming a file or folder in a place the sandbox does not show on its own.
 * Two name the same file, as they often do. Every file says which one it is.
 */
function certificates(target: Target): NodeJS.ProcessEnv {
  const folder = join(target.root, "certs");
  mkdirSync(join(folder, "dir"), { recursive: true });
  const file = (name: string): string => {
    const path = join(folder, name);
    writeFileSync(path, `certificate in ${name}\n`);
    return path;
  };
  file("dir/in-dir.pem");
  const bundle = file("bundle.pem");
  return {
    NODE_EXTRA_CA_CERTS: file("node.pem"),
    SSL_CERT_FILE: bundle,
    SSL_CERT_DIR: join(folder, "dir"),
    REQUESTS_CA_BUNDLE: bundle,
    CURL_CA_BUNDLE: file("curl.pem"),
    PIP_CERT: file("pip.pem"),
    GIT_SSL_CAINFO: file("git.pem"),
  };
}

test("the gate in the sandbox gets every proxy and CA variable that is set", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(t, "env");
  const env = { ...PROXIES, ...certificates(target) };

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, ...env });

  // Assert
  assertLooked(outcome);
  const lines = outcome.output.split("\n");
  for (const name of NETWORK_VARIABLES) assert.ok(lines.includes(`${name}=${env[name]}`), `${name}\n${outcome.output}`);
});

test("the gate in the sandbox reads the files the CA variables name, also without a proxy", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(
    t,
    `cat "$NODE_EXTRA_CA_CERTS" "$SSL_CERT_FILE" "$SSL_CERT_DIR"/* "$REQUESTS_CA_BUNDLE"
cat "$CURL_CA_BUNDLE" "$PIP_CERT" "$GIT_SSL_CAINFO"`,
  );
  const env = certificates(target);

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, ...env });

  // Assert
  assertLooked(outcome);
  for (const file of ["node.pem", "bundle.pem", "dir/in-dir.pem", "curl.pem", "pip.pem", "git.pem"]) {
    assert.ok(outcome.output.includes(`certificate in ${file}\n`), `${file}\n${outcome.output}`);
  }
});

test("without a proxy or a CA the gate in the sandbox gets none of their variables", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(t, "env");

  // Act
  const outcome = target.run(["ABC-001", target.repo], REAL_SANDBOX);

  // Assert
  assertLooked(outcome);
  const inside = names(outcome.output);
  assert.ok(inside.includes("PATH"), outcome.output);
  assert.deepEqual(inside.filter((name) => NETWORK_VARIABLES.includes(name)), []);
});

test("a proxy or CA variable that is empty is not set in the sandbox", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(t, "env");
  const env = Object.fromEntries(NETWORK_VARIABLES.map((name) => [name, ""]));

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, ...env });

  // Assert
  assertLooked(outcome);
  assert.deepEqual(names(outcome.output).filter((name) => NETWORK_VARIABLES.includes(name)), []);
});

test("the gate in the sandbox gets no other secret of the author, not even the token", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(t, "env");

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, SOME_API_KEY: "secret-value" });

  // Assert
  assertLooked(outcome);
  const inside = names(outcome.output);
  assert.ok(inside.includes("PATH"), outcome.output);
  assert.ok(!inside.includes("SOME_API_KEY"), outcome.output);
  assert.ok(!inside.includes("CLAUDE_CODE_OAUTH_TOKEN"), outcome.output);
  assert.ok(!outcome.output.includes("secret-value"), outcome.output);
  assert.ok(!outcome.output.includes(TOKEN_FROM_ENV), outcome.output);
});

/** A link to a certificate in a folder the sandbox shows, as `update-ca-certificates` leaves them. */
function linkedSystemCertificate(): string | undefined {
  const folder = "/etc/ssl/certs";
  const entries = statSync(folder, { throwIfNoEntry: false }) === undefined ? [] : readdirSync(folder);
  return entries
    .map((name) => join(folder, name))
    .find((path) => lstatSync(path).isSymbolicLink() && statSync(path, { throwIfNoEntry: false })?.isFile());
}

const SYSTEM_LINK = linkedSystemCertificate();
const WITH_A_SYSTEM_LINK = {
  skip: WITHOUT_BUBBLEWRAP || (SYSTEM_LINK === undefined && "no linked certificate in /etc/ssl/certs"),
};

test("the gate in the sandbox reads a certificate named by a link in a system folder", WITH_A_SYSTEM_LINK, (t) => {
  // Arrange
  const target = looking(t, 'cat "$NODE_EXTRA_CA_CERTS"');
  const link = SYSTEM_LINK ?? "";
  const certificate = readFileSync(link, "utf8");

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, NODE_EXTRA_CA_CERTS: link });

  // Assert
  assertLooked(outcome);
  assert.ok(outcome.output.includes(certificate), outcome.output);
});

test("the gate in the sandbox reads a certificate named by a link to another folder", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(t, 'cat "$NODE_EXTRA_CA_CERTS"');
  const file = join(target.root, "store", "real.pem");
  const link = join(target.root, "certs", "link.pem");
  mkdirSync(join(target.root, "store"));
  mkdirSync(join(target.root, "certs"));
  writeFileSync(file, "certificate behind a link\n");
  symlinkSync(file, link);

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, NODE_EXTRA_CA_CERTS: link });

  // Assert
  assertLooked(outcome);
  assert.ok(outcome.output.includes("certificate behind a link\n"), outcome.output);
});

test("the gate in the sandbox reads a certificate named relative to where the run starts", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = looking(t, 'cat "$NODE_EXTRA_CA_CERTS"');
  certificates(target);

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, NODE_EXTRA_CA_CERTS: "certs/node.pem" });

  // Assert
  assertLooked(outcome);
  assert.ok(outcome.output.includes("certificate in node.pem\n"), outcome.output);
});

for (const [name, address] of [
  ["HTTPS_PROXY", "http://user:secret@proxy.example.com:3128"],
  ["http_proxy", "user:secret@proxy.example.com:3128"],
] as const) {
  refuses(
    `with a password in ${name}, and does not repeat it`,
    { unsaid: "secret", arrange: () => ({ [name]: address }) },
    "ABC-001",
    new RegExp(`not started: .*${name}`),
  );
}

refuses(
  "with a slash in the password of HTTPS_PROXY, and repeats neither part of it",
  { unsaid: ["sec", "ret"], arrange: () => ({ HTTPS_PROXY: "http://user:sec/ret@proxy.example.com:3128" }) },
  "ABC-001",
  /not started: .*HTTPS_PROXY/,
);

refuses(
  "when NODE_EXTRA_CA_CERTS names a file that does not exist",
  { arrange: () => ({ NODE_EXTRA_CA_CERTS: "/no/such/ca.pem" }) },
  "ABC-001",
  /not started: .*NODE_EXTRA_CA_CERTS/,
  /\/no\/such\/ca\.pem/,
);

test("the gate in the sandbox does not find the logs of the run", IN_THE_SANDBOX, (t) => {
  // Arrange: the git directory of the repository is there inside
  const target = looking(t, "ls -A @root@/target | sed 's/^/the gate sees /'");

  // Act
  const outcome = target.run(["ABC-001", target.repo], REAL_SANDBOX);

  // Assert
  assertLooked(outcome);
  assert.ok(readdirSync(target.repo).includes(".asf-loop"));
  const log = stepLog(outcome, "gate-base");
  assert.match(log, /the gate sees \.git$/m);
  assert.doesNotMatch(log, /the gate sees \.asf-loop/);
});

test("a run does not start when the sandbox would show the logs, because the checkout is on PATH", IN_THE_SANDBOX, (t) => {
  // Arrange
  const target = new Target(t);
  const before = target.state();
  const PATH = [join(target.root, "fakes"), target.repo, process.env["PATH"]].join(":");

  // Act
  const outcome = target.run(["ABC-001", target.repo], { ...REAL_SANDBOX, PATH });

  // Assert
  assert.equal(outcome.exitCode, 2, outcome.output);
  const folder = logFolder(outcome);
  assert.ok(outcome.output.includes(`\nnot started: the sandbox shows ${folder}`), outcome.output);
  assert.equal(namedLog(outcome), join(folder, "01-sandbox.log"));
  assert.match(stepLog(outcome, "sandbox"), /the sandbox shows [^]*step 1, sandbox: failed/);
  assert.deepEqual(target.events(), []);
  assert.deepEqual(target.state(), before);
});

/** Lets a program do something else first when its arguments, or where the run is, fit a condition of the shell. */
function wrapWhen(target: Target, program: string, condition: string, first: string): void {
  const real = target.which(program);
  target.wrap(program, `if ${condition}; then\n${first}\nfi\nexec ${real} "$@"`);
}

/** Only the question whether the sandbox shows the logs names their folder to Bubblewrap. */
const ASKS_FOR_THE_LOGS = 'case "$*" in *.asf-loop/abc-001/*) true ;; *) false ;; esac';
/** Git has no worktree for the run before the sandbox is opened, and asks the remote only after that. */
const LOOKS_AGAIN = `test -d @root@/target.worktrees/abc-001 && case "$*" in *ls-remote*) true ;; *) false ;; esac`;
/** Says that it is there and waits until the test lets it go on, for at most a minute. */
const WAITS = `touch @root@/waits
for i in $(seq 600); do test ! -e @root@/goes-on || break; sleep 0.1; done`;

for (const { when, program, condition, signal, step } of [
  { when: "while the sandbox is asked for the logs", program: "bwrap", condition: ASKS_FOR_THE_LOGS, signal: "SIGINT", step: "interrupted" },
  { when: "at the second look at the default branch", program: "git", condition: LOOKS_AGAIN, signal: "SIGTERM", step: "ready" },
] as const) {
  test(`a run ended by ${signal} ${when} does not start and leaves nothing but its log`, IN_THE_SANDBOX, async (t) => {
    // Arrange
    const target = new Target(t);
    const before = target.state();
    wrapWhen(target, program, condition, WAITS);
    const temporary = join(target.root, "temporary");
    mkdirSync(temporary);
    const background = inBackground(t, target, { env: { ...REAL_SANDBOX, TMPDIR: temporary } });
    const { run, said } = background;
    await until("it waits", background, () => existsSync(join(target.root, "waits")));

    // Act: the command hears the signal at once or when git returns, and Bubblewrap can be ended only when it runs
    run.kill(signal);
    writeFileSync(join(target.root, "goes-on"), "");
    const [exitCode] = await once(run, "close", { signal: AbortSignal.timeout(30_000) });

    // Assert
    const outcome = { output: said() };
    assert.equal(exitCode, 2, said());
    assert.match(said(), /^not started: .*interrupted/m);
    assert.match(stepLog(outcome, "sandbox"), new RegExp(`step 1, sandbox: ${step} after \\d+ s\\n$`));
    const named = step === "interrupted" ? join(logFolder(outcome), "01-sandbox.log") : undefined;
    assert.equal(namedLog(outcome), named);
    assert.deepEqual(target.state(), before);
    assert.deepEqual(readdirSync(temporary).filter((name) => name.startsWith("asf-loop-")), []);
  });
}

if (!WITHOUT_BUBBLEWRAP) {
  refuses(
    "when the sandbox cannot be asked whether it shows the logs",
    {
      arrange: (target) => {
        wrapWhen(target, "bwrap", ASKS_FOR_THE_LOGS, "echo 'no room for a sandbox' >&2\nexit 1");
        return REAL_SANDBOX;
      },
    },
    "ABC-001",
    /^not started: .*no room for a sandbox/m,
    /^log: .*01-sandbox\.log$/m,
  );
}
