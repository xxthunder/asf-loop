// What of the author's environment reaches the real sandbox: the proxy and the CA, nothing else.
// The gate looks around in there and is red, so that the command prints what it saw.
import assert from "node:assert/strict";
import {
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
  NETWORK_VARIABLES,
  type Outcome,
  refuses,
  Target,
  TOKEN_FROM_ENV,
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
