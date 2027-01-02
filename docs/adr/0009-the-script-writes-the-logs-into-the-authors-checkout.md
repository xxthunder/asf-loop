# ADR-0009: The script writes the logs, into the author's checkout

**Status**: Accepted
**Date**: 2027-01-02
**Related**: [ASFL-001o](../backlog/asfl-001o.md)

## Context

The author wants to follow a run and to find out afterwards what happened in each step. Only the agents had a log,
written by Sandcastle. The sandbox, the gates and the delivery had none.

What an agent says or a gate prints can hold the token for Claude. The logs are of use only when no agent can
change them, and when they are still there after the next run of the item.

## Decision

The script writes all logs itself, one for each step. Every line goes through one place, which masks the token
before the line is on the disk. Sandcastle only reports what an agent says and its
calls of some tools.

The logs of a run are in `.asf-loop/<item-id>/<time>/` in the author's own checkout. A `.gitignore` in
`.asf-loop/` makes git ignore the folder and itself, so the target repository needs no change. The script never
deletes a log.

## Alternatives considered

- **Sandcastle writes the logs of the agents.** They can only be masked when the turn has ended, so the token is on
  the disk until then, and stays there when the command is killed. The other steps have no such log.
- **A folder next to the worktree of the run.** No sandbox shows it either, but it is out of the author's sight.
- **The worktree of the run.** The agents can change everything in it, and it is deleted before the next run of the
  item.

## Consequences

- A log shows only what the script passes on. Of the tools of an agent, Sandcastle reports Bash, WebSearch, WebFetch,
  Agent and Skill; that an agent reads or edits a file with its own tools for that is not in the log. Neither is what
  Sandcastle notes for itself, such as that an agent is silent.
- The author's checkout gets a folder that git does not show. The logs add up until the author deletes them, and
  `git clean -x` removes them too.
- A line gets into the log when it is complete. The last, unfinished one follows at the end of the step, and is lost
  when the command is killed.
- The delivery clone is in the same folder, where no sandbox shows it, as long as the run needs it.
