import type { Built } from "./build.ts";
import type { DeliveryClone } from "./clone.ts";
import { git } from "./exec.ts";
import { DEFINITION_PLACES } from "./definition.ts";
import { CI_FILES } from "./protection.ts";
import type { Run } from "./start.ts";
import { pathList, quote } from "./text.ts";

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
| Sandbox, on the files of the delivered commit | ${gate} | green (exit code ${built.green.exitCode}) |

## Your steps

1. Try the change: \`git fetch origin && git switch --detach origin/${run.branch}\`
2. Merge the pull request once it holds
3. Close ${id} in the backlog

## Open

${open(built, containerChanges(run, built, clone), git(clone.dir, "ls-tree", "--name-only", built.commit, "--", ...CI_FILES))}
`;
}

function itemLink({ item, originUrl, defaultBranch }: Run): string {
  const repository = /^(?:https:\/\/|ssh:\/\/|)(?:[^@/]+@)?github\.com[:/](.+?)(?:\.git)?\/?$/.exec(originUrl)?.[1];
  if (repository === undefined) return `\`${item.file}\``;
  return `[${item.file}](https://github.com/${repository}/blob/${defaultBranch}/${item.file})`;
}

/** The files of the dev container that the work changes. */
function containerChanges(run: Run, { commit }: Built, clone: DeliveryClone): string[] {
  const places = [...new Set([...DEFINITION_PLACES, ...run.containerFiles])];
  const changed = git(clone.dir, "--literal-pathspecs", "diff", "--name-only", "-z", run.base, commit, "--", ...places);
  return changed.split("\0").filter(Boolean);
}

function open({ findings, doubts, unreadDoubts }: Built, containerFiles: readonly string[], ciFiles: string): string {
  const said = [
    ["The findings of the reviewer that are left:", findings],
    ["The doubts the reviewer leaves:", doubts],
    ["The doubts of the implementer from its last fix round, which no reviewer has read:", unreadDoubts],
  ] as const;
  const quotes = said.flatMap(([title, text]) => (text === "" ? [] : [title, quote(text)]));
  const container =
    containerFiles.length === 0
      ? []
      : [
          "The work changes the dev container. The agents and the gate still ran in the environment from before this " +
            `change, so nothing has checked these files:\n\n${pathList(containerFiles)}`,
        ];
  return [...quotes, ...container, openChecks(ciFiles)].join("\n\n");
}

function openChecks(ciFiles: string): string {
  if (ciFiles === "") return "The run found no CI file it knows, so the gate above is the only check it can name.";
  const files = ciFiles.split("\n").map((file) => `- \`${file}\``);
  return `The run did not wait for the CI checks of:\n\n${files.join("\n")}`;
}
