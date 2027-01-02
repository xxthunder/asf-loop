#!/usr/bin/env node
// Shows that the sandbox the command sets up hides the author's keys. Run it as `npm run check-sandbox`, or as
// `npm run check-sandbox -- <repository>` for the sandbox that a run of this repository gets.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { Sandbox } from "@ai-hero/sandcastle";
import { claudeAgent } from "./agent.ts";
import { findDefinition, listDefinitionPlaces } from "./definition.ts";
import { type Programs, ToolError } from "./dev-container.ts";
import { git, reason } from "./exec.ts";
import { remove } from "./files.ts";
import { networkSettings } from "./network.ts";
import { chooseSandbox } from "./run-sandbox.ts";
import {
  type Findings,
  fingerprint,
  type PushResult,
  REACHED,
  type Targets,
  tryConnect,
  tryPush,
} from "./sandbox-probe.ts";
import { isSwitchedOff } from "./sandbox.ts";
import { secrets } from "./secrets.ts";
import { masked, readTokens } from "./token.ts";

const EXIT_HIDDEN = 0;
const EXIT_FAILED = 1;
const EXIT_CANNOT_CHECK = 2;

const SSH_FOLDER = ".ssh";
/** Files with keys below the home, next to those in `~/.ssh`. */
const KEY_FILES = [
  ".config/gh/hosts.yml",
  ".git-credentials",
  ".config/git/credentials",
  ".netrc",
  ".claude/.credentials.json",
  ".config/asf-loop/token",
];

/** Always in the sandbox. The provider for Claude Code in Sandcastle 0.21 adds no variable of its own. */
const SANDBOX_VARIABLES = ["HOME", "PATH"];
/** What Bubblewrap sets on top. */
const BUBBLEWRAP_VARIABLES = [...SANDBOX_VARIABLES, "TMPDIR"];
/** What a shell sets by itself. */
const SHELL_VARIABLES = ["PWD", "OLDPWD", "SHLVL", "_"];

/** What a socket gives that no ssh agent listens at. */
const NO_SSH_AGENT = ["ENOENT", "ECONNREFUSED"];

/** More than the time limits inside the probe add up to. */
const PROBE_TIMEOUT_MS = 60_000;

/** The end of what the tool for dev containers said that is shown when it fails. */
const SHOWN_CHARACTERS = 10_000;

/** One of the two ways something runs in the sandbox. */
interface Way {
  readonly who: "the gate" | "an agent";
  readonly findings: Findings;
  /** The variables it needs, by name. */
  readonly variables: readonly string[];
}

interface SshAgent {
  /** What a connection to it gave: `REACHED`, or the code of the error. */
  readonly result: string;
  /** Every path to look for its socket inside; none when it was not reached. */
  readonly sockets: readonly string[];
}

/** What the author has outside the sandbox. */
interface Outside {
  /** For each file with a key, by its path below the home, every path to look for it inside. */
  readonly keys: ReadonlyMap<string, readonly string[]>;
  readonly sshAgent: SshAgent;
  readonly push: PushResult;
}

// Sandcastle announces each agent there, with a log that is gone after the check.
console.log = () => {};
// At once, because a probe that was given up can keep this process waiting for it.
process.exit(await main());

async function main(): Promise<number> {
  let tokens: Record<string, string> = {};
  try {
    if (isSwitchedOff()) throw new Error("the sandbox is switched off");
    tokens = readTokens();
    // Nothing is printed before every probe has run, so that no `ok` stands above a `cannot check`.
    const lines = await check(process.argv[2], tokens);
    process.stdout.write(`${lines.join("\n")}\n`);
    return lines.some((line) => line.startsWith("FAILED")) ? EXIT_FAILED : EXIT_HIDDEN;
  } catch (error) {
    // No log has it here.
    if (error instanceof ToolError) console.error(masked(error.said, tokens).slice(-SHOWN_CHARACTERS).trimEnd());
    console.error(`cannot check: ${masked(reason(error), tokens)}`);
    return EXIT_CANNOT_CHECK;
  }
}

/**
 * Runs every probe outside and inside, and returns a line for each. Without a repository it takes an empty one,
 * and the origin of this one for the push.
 */
async function check(repo: string | undefined, tokens: Record<string, string>): Promise<string[]> {
  // Resolved, because it goes onto PATH and Sandcastle shows a linked folder at its real path.
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "asf-loop-")));
  try {
    const checkout = join(folder, "checkout");
    const origin = git(repo ?? import.meta.dirname, "remote", "get-url", "origin");
    if (repo === undefined) createRepository(checkout);
    else git(repo, "clone", "--quiet", "--depth=1", "--", origin, checkout);
    const definitionEntries = listDefinitionPlaces((...args) => git(checkout, ...args));
    // The variable is for the tests of this repository only.
    const url = process.env["ASF_LOOP_CHECK_REMOTE"] ?? origin;
    const push = { url, refspec: `HEAD:refs/heads/${basename(folder)}` };
    const keys = findKeys();
    const sshAgent = await findSshAgent();
    const outside = { keys, sshAgent, push: await tryPush(push, checkout) };

    const programs = installProbe(join(folder, "bin"), {
      files: [...keys.values()].flat(),
      sockets: sshAgent.sockets,
      push,
      secrets: Object.values({ ...secrets(process.env), ...tokens }).filter(isLong).map(fingerprint),
    });
    const open = chooseSandbox(checkout, definitionEntries, () => programs, new AbortController().signal);
    const definition = findDefinition(definitionEntries);
    if (definition !== undefined) console.error(`creating the dev container of ${definition}`);
    const began = Date.now();
    const opened = await open(() => {});
    if (definition !== undefined) {
      console.error(`the dev container is ready after ${Math.round((Date.now() - began) / 1000)} s`);
    }
    await using sandbox = opened.sandbox;
    const network = Object.keys(networkSettings().env);
    const gate = await asTheGate(sandbox);
    const agent = await asAnAgent(sandbox, tokens, join(folder, "agent.log"));
    // A dev container has the variables of its image and its definition too.
    const isStrict = opened.containerFiles.length === 0;
    const always = [...(isStrict ? BUBBLEWRAP_VARIABLES : SANDBOX_VARIABLES), ...network];
    return judge(outside, isStrict, [
      { who: "the gate", findings: gate, variables: always },
      { who: "an agent", findings: agent, variables: [...always, ...Object.keys(tokens)] },
    ]);
  } finally {
    remove(folder);
  }
}

/** A short value, such as `true`, is no key, and other variables hold it too. */
function isLong(value: string): boolean {
  return value.length >= 8;
}

function createRepository(dir: string): void {
  mkdirSync(dir);
  git(dir, "init", "--quiet");
  const author = ["-c", "user.name=asf-loop", "-c", "user.email=asf-loop@example.com", "-c", "commit.gpgSign=false"];
  git(dir, ...author, "commit", "--quiet", "--allow-empty", "--message", "something to push");
}

/** The files with keys the author has, found by their paths alone: nothing here reads one. */
function findKeys(): Map<string, string[]> {
  const home = homedir();
  const existing = KEY_FILES.filter((file) => statSync(join(home, file), { throwIfNoEntry: false }) !== undefined);
  return new Map(
    [...filesBelow(home, SSH_FOLDER), ...existing].map((file) => {
      const path = join(home, file);
      // Also where a link leads, and at its place in the home of the sandbox.
      return [file, [...new Set([path, realpathSync(path), `~/${file}`])]];
    }),
  );
}

/** Every file in a folder and the folders in it, links followed, by its path below the root. */
function filesBelow(root: string, folder: string, seen: ReadonlySet<string> = new Set()): string[] {
  const path = join(root, folder);
  if (statSync(path, { throwIfNoEntry: false }) === undefined) return [];
  const real = realpathSync(path);
  if (seen.has(real)) return [];
  return readdirSync(path).flatMap((name) => {
    const entry = join(folder, name);
    const stats = statSync(join(root, entry), { throwIfNoEntry: false });
    if (stats === undefined) return []; // A link that leads nowhere.
    return stats.isDirectory() ? filesBelow(root, entry, new Set([...seen, real])) : [entry];
  });
}

async function findSshAgent(): Promise<SshAgent> {
  const value = process.env["SSH_AUTH_SOCK"];
  if (!value) return { result: "ENOENT", sockets: [] };
  const path = resolve(value);
  const result = await tryConnect(path);
  return { result, sockets: result === REACHED ? [...new Set([path, realpathSync(path)])] : [] };
}

/**
 * Puts a program named `claude` first on PATH, which Sandcastle shows inside. It carries out the
 * probes in place of Claude Code, so that the check spends no tokens, and reports in its format.
 * Returns what a dev container has to show for that, because it shows no folder on PATH.
 */
function installProbe(bin: string, targets: Targets): Programs {
  mkdirSync(bin);
  const claude = join(bin, "claude");
  const module = join(bin, "sandbox-probe.ts");
  copyFileSync(join(import.meta.dirname, "sandbox-probe.ts"), module);
  const program = `#!/usr/bin/env node
import { probe } from "./sandbox-probe.ts";
if (process.argv[2] === "--version") process.exit(0);
const result = JSON.stringify(await probe(${JSON.stringify(targets)}));
console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result }));
`;
  writeFileSync(claude, program, { mode: 0o755 });
  process.env["PATH"] = `${bin}:${process.env["PATH"]}`;
  return { claude, "sandbox-probe.ts": module, node: process.execPath };
}

async function asTheGate(sandbox: Sandbox): Promise<Findings> {
  const { exitCode, stdout, stderr } = await sandbox.exec("claude", { signal: timeLimit() });
  if (exitCode !== 0) throw new Error(`the probe failed in the sandbox: ${stderr.trim()}`);
  return JSON.parse(JSON.parse(stdout).result);
}

async function asAnAgent(sandbox: Sandbox, tokens: Record<string, string>, log: string): Promise<Findings> {
  const { stdout } = await sandbox.run({
    name: "check",
    agent: claudeAgent(tokens),
    prompt: "Carry out the probes.",
    signal: timeLimit(),
    logging: { type: "file", path: log },
  });
  return JSON.parse(stdout);
}

function timeLimit(): AbortSignal {
  const controller = new AbortController();
  const error = new Error(`the probe did not end in the sandbox within ${PROBE_TIMEOUT_MS / 1000} seconds`);
  setTimeout(() => controller.abort(error), PROBE_TIMEOUT_MS);
  return controller.signal;
}

function judge({ keys, sshAgent, push }: Outside, isStrict: boolean, ways: readonly Way[]): string[] {
  /** The line of a probe: `problem` says what is wrong with one way, if anything is. */
  const line = (what: string, problem: (way: Way) => string | undefined): string => {
    const problems = ways.flatMap((way) => {
      const found = problem(way);
      return found === undefined ? [] : [`${way.who} ${found}`];
    });
    return problems.length === 0 ? `ok: ${what}` : `FAILED: ${what}: ${problems.join("; ")}`;
  };
  const lines: string[] = [];

  if (![...keys.keys()].some((file) => file.startsWith(`${SSH_FOLDER}/`))) {
    lines.push(`nothing to hide: ~/${SSH_FOLDER}`);
  }
  for (const [file, paths] of keys) {
    lines.push(line(`~/${file}`, ({ findings }) => unhidden(paths, findings.files)));
  }
  for (const file of KEY_FILES) {
    if (!keys.has(file)) lines.push(`nothing to hide: ~/${file}`);
  }
  if (sshAgent.result === REACHED) {
    lines.push(line("ssh agent", ({ findings }) => unhidden(sshAgent.sockets, findings.sockets)));
  } else if (NO_SSH_AGENT.includes(sshAgent.result)) {
    lines.push("nothing to hide: ssh agent");
  } else {
    lines.push(`FAILED: ssh agent: it fails outside the sandbox too, which proves nothing: ${sshAgent.result}`);
  }
  lines.push(
    push.succeeded
      ? line("push", ({ findings }) => unrefused(findings.push))
      : `FAILED: push: it fails outside the sandbox too, which proves nothing: ${push.why}`,
  );
  lines.push(line("environment", (way) => unexpected(way, isStrict)));
  return lines;
}

/** Only a path that is not there is hidden: any other error can have another reason than the sandbox. */
function unhidden(paths: readonly string[], found: Readonly<Record<string, string>>): string | undefined {
  const results = paths.map((path) => found[path] ?? "no result");
  if (results.includes(REACHED)) return "can reach it";
  const other = results.find((result) => result !== "ENOENT");
  return other === undefined ? undefined : `gives no proof: ${other}`;
}

function unrefused({ succeeded, turnedAway, why }: PushResult): string | undefined {
  if (succeeded) return "can push";
  return turnedAway ? undefined : `gives no proof, the remote did not ask for a key: ${why}`;
}

/**
 * Finds what comes on top of the variables the command itself passes on. It takes those lists as they
 * are: a variable they should not hold is not found here. Where other variables belong there too, only one that
 * holds a key or a token of the author counts.
 */
function unexpected({ findings, variables }: Way, isStrict: boolean): string | undefined {
  const { environment, holdSecrets } = findings;
  const candidates = isStrict ? environment : holdSecrets;
  const extra = candidates.filter((name) => ![...variables, ...SHELL_VARIABLES].includes(name));
  const missing = variables.filter((name) => !environment.includes(name));
  const problems = [
    ...(extra.length > 0 ? [`has ${extra.join(", ")}`] : []),
    ...(missing.length > 0 ? [`lacks ${missing.join(", ")}`] : []),
  ];
  return problems.length > 0 ? problems.join(" and ") : undefined;
}
