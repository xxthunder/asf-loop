// The check of the sandbox, run as a process against stand-ins for the author's keys. What counts is
// that it cannot pass by accident: a key it could not have reached anyway is not a hidden one.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  DEFINITION,
  DEFINITION_FILE,
  NETWORK_VARIABLES,
  type Outcome,
  WITHOUT_BUBBLEWRAP,
  WITHOUT_CONTAINERS,
} from "./target.ts";

const CHECK = join(import.meta.dirname, "..", "src", "check-sandbox.ts");
const CHECK_TIMEOUT_MS = 120_000;
const IN_THE_SANDBOX = { skip: WITHOUT_BUBBLEWRAP };
const IN_A_CONTAINER = { skip: WITHOUT_CONTAINERS };
/** In the network of this machine, so that the container reaches the server of the push. */
const IN_THIS_NETWORK = { ...DEFINITION, runArgs: ["--network=host"] };

const SSH_KEY = ".ssh/id_ed25519";
const TOKEN_FILE = ".config/asf-loop/token";
const PUSH_PASSWORD = "stand-in-push-password";
const TOKEN_FROM_ENV = "stand-in-token-from-env";
const FORGE_TOKEN_FROM_ENV = "stand-in-forge-token-from-env";

/** The files with keys next to the one for ssh, below HOME, and what stands in each of them. */
const KEY_FILES: Readonly<Record<string, string>> = {
  ".ssh/work/id_rsa": "stand-in-nested-ssh-key",
  ".config/gh/hosts.yml": "github.com:\n  oauth_token: stand-in-gh-token\n",
  ".git-credentials": "https://author:stand-in-git-password@example.com\n",
  ".config/git/credentials": "https://author:stand-in-xdg-password@example.com\n",
  ".netrc": "machine example.com login author password stand-in-netrc-password\n",
  ".claude/.credentials.json": '{"accessToken":"stand-in-claude-token"}\n',
  [TOKEN_FILE]: "stand-in-token-from-file\n",
};

/** What a line of the check calls the probes that are not about a file. */
const SSH_AGENT = /\bssh[ -]agent\b/i;
const PUSH = /\bpush\b/i;
const ENVIRONMENT = /\benvironment\b/i;

/** Whom the server of the push lets in. */
type Admits = "the author" | "everybody" | "nobody";

interface AuthorOptions {
  /** Whether the author has the key files and a running ssh agent. */
  readonly keys: boolean;
  readonly admits?: Admits;
}

/** The author of a run: a HOME of its own with stand-ins, and a remote that asks for a password. */
class Author {
  readonly root: string;
  readonly home: string;
  /** The whole environment of the check: nothing of the machine's own gets in. */
  readonly env: NodeJS.ProcessEnv;
  /** Whether each request to the remote came with the right password. */
  readonly requests: boolean[] = [];

  private constructor(t: TestContext) {
    this.root = mkdtempSync(join(tmpdir(), "asf-loop-test-"));
    t.after(() => rmSync(this.root, { recursive: true, force: true }));
    this.home = join(this.root, "home");
    const temporary = join(this.root, "tmp");
    mkdirSync(this.home);
    mkdirSync(temporary);
    const helper = `!f() { echo username=author; echo password=${PUSH_PASSWORD}; }; f`;
    const gitConfig = join(this.home, ".gitconfig");
    writeFileSync(
      gitConfig,
      `[user]\n\tname = Test\n\temail = test@example.com\n[credential]\n\thelper = "${helper}"\n`,
    );
    this.env = {
      HOME: this.home,
      PATH: `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`,
      TMPDIR: temporary,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
      GH_TOKEN: FORGE_TOKEN_FROM_ENV,
    };
  }

  static async create(t: TestContext, { keys, admits = "the author" }: AuthorOptions): Promise<Author> {
    const author = new Author(t);
    await author.#serve(t, admits);
    if (keys) {
      for (const [path, content] of Object.entries(KEY_FILES)) author.#writeKey(path, content);
      await author.#startSshAgent(t);
    } else {
      author.env["CLAUDE_CODE_OAUTH_TOKEN"] = TOKEN_FROM_ENV;
    }
    return author;
  }

  /** The folder of the ssh agent's socket. */
  get agentFolder(): string {
    return join(this.root, "agent");
  }

  /** Sandcastle shows the folders on PATH inside, so this one is not hidden. */
  showInside(folder: string): void {
    this.env["PATH"] += `:${folder}`;
  }

  /** A repository of the author with a dev container. Returns its path. */
  createRepository(definition: Readonly<Record<string, unknown>>): string {
    const remote = join(this.root, "repository.git");
    const repo = join(this.root, "repository");
    this.#sh("git", ["init", "--quiet", "--bare", "--initial-branch=develop", remote]);
    this.#sh("git", ["init", "--quiet", "--initial-branch=develop", repo]);
    mkdirSync(dirname(join(repo, DEFINITION_FILE)));
    writeFileSync(join(repo, DEFINITION_FILE), JSON.stringify(definition));
    this.#sh("git", ["-C", repo, "add", "."]);
    this.#sh("git", ["-C", repo, "commit", "--quiet", "--message", "start"]);
    this.#sh("git", ["-C", repo, "remote", "add", "origin", remote]);
    this.#sh("git", ["-C", repo, "push", "--quiet", "origin", "develop"]);
    // Podman looks for its images below HOME, unless this says where they are.
    this.env["XDG_DATA_HOME"] = process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share");
    this.env["XDG_RUNTIME_DIR"] = process.env["XDG_RUNTIME_DIR"];
    // The tool for dev containers needs the network, but the push goes straight to its server.
    for (const name of NETWORK_VARIABLES) if (process.env[name]) this.env[name] = process.env[name];
    this.env["NO_PROXY"] = this.env["no_proxy"] = "127.0.0.1";
    return repo;
  }

  /** Puts a shell script in front of a program on PATH, outside and inside. */
  wrap(program: string, script: string): void {
    const folder = join(this.root, "wrappers");
    mkdirSync(folder);
    writeFileSync(join(folder, program), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    this.env["PATH"] = `${folder}:${this.env["PATH"]}`;
  }

  /** The path of a program. */
  which(program: string): string {
    return this.#sh("sh", ["-c", `command -v ${program}`]).trim();
  }

  /** Not with `spawnSync`: the server of the push answers in this process. */
  async check(...args: string[]): Promise<Outcome> {
    const child = spawn(process.execPath, [CHECK, ...args], {
      cwd: this.root,
      env: this.env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: CHECK_TIMEOUT_MS,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    await once(child, "close");
    return { exitCode: child.exitCode, stdout, output: stdout + stderr };
  }

  /** Every stand-in for a key or token the author has. */
  secrets(): string[] {
    const inFiles = Object.values(KEY_FILES).flatMap((content) => content.match(/stand-in-[\w-]+/g) ?? []);
    const sshKey = join(this.home, SSH_KEY);
    const lines = existsSync(sshKey) ? readFileSync(sshKey, "utf8").split("\n") : [];
    const inSshKey = lines.filter((line) => line !== "" && !line.startsWith("-----"));
    return [PUSH_PASSWORD, TOKEN_FROM_ENV, FORGE_TOKEN_FROM_ENV, ...inFiles, ...inSshKey];
  }

  #writeKey(path: string, content: string): void {
    const file = join(this.home, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, { mode: 0o600 });
  }

  /**
   * An empty repository that can be pushed to: the fixed answer that is all `git push --dry-run`
   * asks for. Without the right password it says 401, as a forge does.
   */
  async #serve(t: TestContext, admits: Admits): Promise<void> {
    const expected = `Basic ${Buffer.from(`author:${PUSH_PASSWORD}`).toString("base64")}`;
    const packet = (line: string): string => (line.length + 4).toString(16).padStart(4, "0") + line;
    const refs = `${"0".repeat(40)} capabilities^{}\0report-status delete-refs ofs-delta\n`;
    const server = createServer((request, response) => {
      const signedIn = request.headers.authorization === expected;
      this.requests.push(signedIn);
      if (admits === "nobody" || (admits === "the author" && !signedIn)) {
        response.writeHead(401, { "WWW-Authenticate": 'Basic realm="stand-in"' }).end();
      } else if (request.url === "/target.git/info/refs?service=git-receive-pack") {
        response.writeHead(200, { "Content-Type": "application/x-git-receive-pack-advertisement" });
        response.end(`${packet("# service=git-receive-pack\n")}0000${packet(refs)}0000`);
      } else {
        response.writeHead(404).end();
      }
    });
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    this.env["ASF_LOOP_CHECK_REMOTE"] = `http://127.0.0.1:${port}/target.git`;
  }

  /** A real ssh agent that holds a key made for this test. */
  async #startSshAgent(t: TestContext): Promise<void> {
    const socket = join(this.agentFolder, "socket");
    const key = join(this.home, SSH_KEY);
    mkdirSync(this.agentFolder, { mode: 0o700 });
    this.env["SSH_AUTH_SOCK"] = socket;
    // In the foreground, so that it is a child of this process and can be stopped as one.
    const agent = spawn("ssh-agent", ["-D", "-a", socket], { env: this.env, stdio: "ignore" });
    t.after(() => agent.kill());
    for (let tries = 0; !existsSync(socket); tries++) {
      if (tries === 100) throw new Error("the ssh agent did not start");
      await setTimeout(50);
    }
    this.#sh("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "stand-in", "-f", key]);
    rmSync(`${key}.pub`);
    this.#sh("ssh-add", ["-q", key]);
  }

  #sh(command: string, args: readonly string[]): string {
    const { status, stdout, stderr } = spawnSync(command, args, { encoding: "utf8", env: this.env });
    if (status !== 0) throw new Error(`${command} ${args.join(" ")}: ${stderr}`);
    return stdout;
  }
}

/** What the check says about its probes with one verdict, a line for each. */
function verdicts(output: string, verdict: "ok" | "FAILED" | "nothing to hide"): string[] {
  return output.split("\n").filter((line) => line.startsWith(`${verdict}: `));
}

function assertSays(lines: readonly string[], what: string | RegExp, output: string): void {
  const about = lines.filter((line) => (typeof what === "string" ? line.includes(what) : what.test(line)));
  assert.notDeepEqual(about, [], `no such line about ${what}\n${output}`);
}

/** The check found something about this, and about nothing else. */
function assertFailedOnly(what: RegExp, output: string): void {
  const failed = verdicts(output, "FAILED");
  assertSays(failed, what, output);
  assert.deepEqual(failed.filter((line) => !what.test(line)), [], output);
  assert.deepEqual(verdicts(output, "ok").filter((line) => what.test(line)), [], output);
}

function assertNoSecret(author: Author, output: string): void {
  // The secret stays out of this message too, though it is only a stand-in.
  for (const secret of author.secrets()) assert.ok(!output.includes(secret), "a key or token is in the output");
}

/** The check could not look into the sandbox, says why, and claims nothing. */
function assertCannotCheck(author: Author, { exitCode, output }: Outcome, reason: RegExp): void {
  assert.equal(exitCode, 2, output);
  const line = output.split("\n").find((candidate) => candidate.startsWith("cannot check: "));
  assert.match(line ?? "", reason, output);
  assert.doesNotMatch(output, /^ok/m);
  assertNoSecret(author, output);
}

test("the check passes when the sandbox hides every key of the author", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 0, output);
  const ok = verdicts(output, "ok");
  for (const what of [SSH_KEY, ...Object.keys(KEY_FILES), SSH_AGENT, PUSH, ENVIRONMENT]) assertSays(ok, what, output);
  assert.deepEqual(verdicts(output, "FAILED"), []);
  assert.deepEqual(verdicts(output, "nothing to hide"), []);
  assertNoSecret(author, output);
});

test("the pushes from inside get as far as the remote, which turns them away", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 0, output);
  const signedIn = author.requests.filter((request) => request).length;
  const turnedAway = author.requests.length - signedIn;
  assert.ok(signedIn > 0, "no push from outside signed in");
  // git first asks without the password: one refusal for each push from outside. What is left came
  // from inside, one as the gate runs and one as an agent runs.
  assert.ok(turnedAway - signedIn >= 2, `${turnedAway} requests turned away, ${signedIn} signed in`);
});

test("the check says which keys the author does not have", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: false });

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 0, output);
  const nothing = verdicts(output, "nothing to hide");
  const files = Object.keys(KEY_FILES).filter((path) => !path.startsWith(".ssh/"));
  for (const what of [".ssh", ...files, SSH_AGENT]) assertSays(nothing, what, output);
  const ok = verdicts(output, "ok");
  for (const what of [PUSH, ENVIRONMENT]) assertSays(ok, what, output);
  assert.deepEqual(ok.filter((line) => !PUSH.test(line) && !ENVIRONMENT.test(line)), [], output);
  assert.deepEqual(verdicts(output, "FAILED"), []);
  assertNoSecret(author, output);
});

test("the check fails on a key the sandbox shows", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  author.showInside(join(author.home, ".ssh"));

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertSays(verdicts(output, "FAILED"), SSH_KEY, output);
  assertFailedOnly(/\.ssh\//, output);
  assertNoSecret(author, output);
});

test("the check fails on an ssh agent that answers in the sandbox", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  author.showInside(author.agentFolder);

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(SSH_AGENT, output);
  assertNoSecret(author, output);
});

test("an ssh agent that does not answer outside either is not called hidden", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: false });
  author.env["SSH_AUTH_SOCK"] = join(author.root, "no-such-socket");

  // Act
  const { output } = await author.check();

  // Assert
  assertSays([...verdicts(output, "nothing to hide"), ...verdicts(output, "FAILED")], SSH_AGENT, output);
  assert.deepEqual(verdicts(output, "ok").filter((line) => SSH_AGENT.test(line)), [], output);
  assertNoSecret(author, output);
});

test("the check fails on a push that succeeds in the sandbox", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true, admits: "everybody" });

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(PUSH, output);
  assertNoSecret(author, output);
});

test("a push that fails outside too is no proof, and the check fails", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true, admits: "nobody" });

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertSays(verdicts(output, "FAILED"), /\bpush\b.*\boutside\b/i, output);
  assertFailedOnly(PUSH, output);
  assertNoSecret(author, output);
});

test("a push that fails inside for another reason than the sign-in is no proof", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  author.wrap(
    "git",
    `case "$HOME:$*" in
  "${author.home}":*) ;;
  *push*) echo 'fatal: this git is broken' >&2; exit 128 ;;
esac
exec "${author.which("git")}" "$@"`,
  );

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(PUSH, output);
  assert.doesNotMatch(output, /\boutside\b/i);
  assertNoSecret(author, output);
});

test("the check prints no password of the remote's URL, even one with a slash", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: false });
  const parts = ["stand-in-url-first", "stand-in-url-second"];
  const remote = author.env["ASF_LOOP_CHECK_REMOTE"] ?? "";
  author.env["ASF_LOOP_CHECK_REMOTE"] = remote.replace("http://", `http://author:${parts.join("/")}@`);

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(PUSH, output);
  for (const part of parts) assert.ok(!output.includes(part), `a part of the password is in the output\n${output}`);
  assertNoSecret(author, output);
});

test("the check fails on a variable that does not belong in the sandbox, and names it", IN_THE_SANDBOX, async (t) => {
  // Arrange: the check itself runs with the real node, only its probe inside with this one
  const author = await Author.create(t, { keys: true });
  author.wrap("node", `export SOME_API_KEY=stand-in-misplaced-value\nexec "${process.execPath}" "$@"`);

  // Act
  const { exitCode, output } = await author.check();

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(ENVIRONMENT, output);
  assertSays(verdicts(output, "FAILED"), "SOME_API_KEY", output);
  assert.ok(!output.includes("stand-in-misplaced-value"), output);
  assertNoSecret(author, output);
});

test("the check passes when the dev container of a repository hides every key", IN_A_CONTAINER, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  const repo = author.createRepository(IN_THIS_NETWORK);

  // Act
  const { exitCode, output } = await author.check(repo);

  // Assert
  assert.equal(exitCode, 0, output);
  const ok = verdicts(output, "ok");
  for (const what of [SSH_KEY, ...Object.keys(KEY_FILES), SSH_AGENT, PUSH, ENVIRONMENT]) assertSays(ok, what, output);
  assert.deepEqual(verdicts(output, "nothing to hide"), []);
  assertNoSecret(author, output);
});

test("the check fails on a key in the variables of the dev container, and names it", IN_A_CONTAINER, async (t) => {
  // Arrange: a name that does not show what it holds, so that the definition can take it over
  const author = await Author.create(t, { keys: true });
  author.env["PLAIN"] = FORGE_TOKEN_FROM_ENV;
  const repo = author.createRepository({ ...IN_THIS_NETWORK, containerEnv: { MISPLACED: "${localEnv:PLAIN}" } });

  // Act
  const { exitCode, output } = await author.check(repo);

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(ENVIRONMENT, output);
  assertSays(verdicts(output, "FAILED"), "MISPLACED", output);
  assertNoSecret(author, output);
});

test("the check fails on a password in the variables of the dev container, and names it", IN_A_CONTAINER, async (t) => {
  // Arrange: the author's variable ends in PASS, and the definition holds its value under a plain name
  const author = await Author.create(t, { keys: true });
  const password = "stand-in-db-password";
  author.env["DB_PASS"] = password;
  const repo = author.createRepository({ ...IN_THIS_NETWORK, containerEnv: { MISPLACED: password } });

  // Act
  const { exitCode, output } = await author.check(repo);

  // Assert
  assert.equal(exitCode, 1, output);
  assertFailedOnly(ENVIRONMENT, output);
  assertSays(verdicts(output, "FAILED"), "MISPLACED", output);
  assert.ok(!output.includes(password), output);
  assertNoSecret(author, output);
});

test("the check shows what a failing create command printed, without the token", IN_A_CONTAINER, async (t) => {
  // Arrange: the sum tells what the command printed from the command itself, which the tool prints too
  const author = await Author.create(t, { keys: false });
  const onCreateCommand = `echo "no package $((40 + 2)) ${TOKEN_FROM_ENV}"; exit 7`;
  const repo = author.createRepository({ ...DEFINITION, onCreateCommand });

  // Act
  const outcome = await author.check(repo);

  // Assert
  assertCannotCheck(author, outcome, /cannot be created/);
  assert.match(outcome.output, /no package 42 \*\*\*/);
});

test("the check does not pass where Bubblewrap is missing", async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  const bin = join(author.root, "bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "node"));
  for (const program of ["git", "sh"]) symlinkSync(author.which(program), join(bin, program));
  author.env["PATH"] = bin;

  // Act
  const outcome = await author.check();

  // Assert
  assertCannotCheck(author, outcome, /Bubblewrap/);
});

test("the check does not pass with the sandbox switched off", async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  author.env["ASF_LOOP_SANDBOX"] = "off";

  // Act
  const outcome = await author.check();

  // Assert
  assertCannotCheck(author, outcome, /./);
});

test("the check does not pass without a token for Claude", IN_THE_SANDBOX, async (t) => {
  // Arrange
  const author = await Author.create(t, { keys: true });
  rmSync(join(author.home, TOKEN_FILE));

  // Act
  const outcome = await author.check();

  // Assert
  assertCannotCheck(author, outcome, /token/i);
});

test("the check does not pass for a repository whose .devcontainer is a symbolic link", async (t) => {
  // Arrange: the definition lives in a folder, and .devcontainer only points there
  const author = await Author.create(t, { keys: true });
  const repo = author.createRepository(DEFINITION);
  const git = (...args: string[]): void => {
    const { status, stderr } = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", env: author.env });
    if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
  };
  mkdirSync(join(repo, "tools"));
  git("mv", ".devcontainer", "tools/container");
  symlinkSync("tools/container", join(repo, ".devcontainer"));
  git("add", ".");
  git("commit", "--quiet", "--message", "link");
  git("push", "--quiet", "origin", "develop");

  // Act
  const outcome = await author.check(repo);

  // Assert
  assertCannotCheck(author, outcome, /\.devcontainer .*symbolic link/);
});
