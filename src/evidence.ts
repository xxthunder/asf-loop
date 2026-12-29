import type { Built } from "./build.ts";
import type { DeliveryClone } from "./clone.ts";
import { git } from "./exec.ts";
import type { Run } from "./start.ts";

const CI_FILES = [".github/workflows/", ".gitea/workflows/", ".forgejo/workflows/", "Jenkinsfile", "pypeline.yaml"];

/** The evidence package: what changes, how it was tested and what is left, for a reader who did not follow the run. */
export function evidence(run: Run, built: Built, clone: DeliveryClone): string {
  const { id, title } = run.item;
  const [subject = "", ...text] = built.message.split("\n");
  // In a table a pipe ends the cell, also in code.
  const gate = `\`${run.gate.replaceAll("|", "\\|")}\``;
  return `## Item

${id}: ${title} (${itemLink(run)})

## What changes

${quote(text.join("\n").trim() || subject)}

## Tests

| Where | What ran | Result |
| --- | --- | --- |
| Sandbox, with the new tests only | ${gate} | red (exit code ${built.red.exitCode}) |
| Sandbox, on the delivered commit | ${gate} | green (exit code ${built.green.exitCode}) |

## Your steps

1. Try the change: \`git fetch origin && git switch --detach origin/${run.branch}\`
2. Merge the pull request once it holds
3. Close ${id} in the backlog

## Open

${openDoubts(built.doubts)}${openChecks(git(clone.dir, "ls-tree", "--name-only", built.commit, "--", ...CI_FILES))}
`;
}

/** As a blockquote, so that no Markdown in an agent's text can swallow or imitate a section. */
function quote(text: string): string {
  return text.split(/\r\n?|\n/).map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");
}

function itemLink({ item, originUrl, defaultBranch }: Run): string {
  const repository = /^(?:https:\/\/|ssh:\/\/|)(?:[^@/]+@)?github\.com[:/](.+?)(?:\.git)?\/?$/.exec(originUrl)?.[1];
  if (repository === undefined) return `\`${item.file}\``;
  return `[${item.file}](https://github.com/${repository}/blob/${defaultBranch}/${item.file})`;
}

function openDoubts(doubts: string): string {
  return doubts === "" ? "" : `The implementer reports these doubts:\n\n${quote(doubts)}\n\n`;
}

function openChecks(ciFiles: string): string {
  if (ciFiles === "") return "The run found no CI file it knows, so the gate above is the only check it can name.";
  const files = ciFiles.split("\n").map((file) => `- \`${file}\``);
  return `The run did not wait for the CI checks of:\n\n${files.join("\n")}`;
}
