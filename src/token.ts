import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** What Claude Code signs in with. The command passes nothing else of its environment on. */
const VARIABLES = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];

/**
 * The variables an agent signs in with: those of the environment, else the token of the author's
 * file, because an assistant that starts a run lacks what the author exported in a terminal. Throws
 * when there is no token or others can get at the file.
 */
export function readTokens(): Record<string, string> {
  const fromEnv = VARIABLES.flatMap((name) => {
    // Without a line break at its end, which would keep it from being found and masked.
    const value = process.env[name]?.trim();
    return value ? [[name, value]] : [];
  });
  if (fromEnv.length > 0) return Object.fromEntries(fromEnv);
  const file = join(homedir(), ".config", "asf-loop", "token");
  const stats = statSync(file, { throwIfNoEntry: false });
  if (stats !== undefined && (stats.mode & 0o077) !== 0) {
    throw new Error(`others can access the token file ${file}: run chmod 600 ${file}`);
  }
  const token = stats === undefined ? "" : readFileSync(file, "utf8").trim();
  if (token === "") {
    throw new Error(
      `no token for Claude: get one with \`claude setup-token\` and put it into ${file}, ` +
        `or set ${VARIABLES.join(" or ")}`,
    );
  }
  return { CLAUDE_CODE_OAUTH_TOKEN: token };
}

/** The text without the tokens, for what the run shows or keeps. */
export function masked(text: string, tokens: Record<string, string>): string {
  return Object.values(tokens).reduce((result, token) => result.replaceAll(token, "***"), text);
}
