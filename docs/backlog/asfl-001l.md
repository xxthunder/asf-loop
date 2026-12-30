---
status: In Progress
priority: Medium
component: "`src/gate.ts`, `src/build.ts`, `src/clone.ts`, the prompts"
---

# [ASFL-001l] The gate runs in the agents' worktree

## Summary

As the owner of a target repository, I want the gate to run where the agents work, so that a run installs the dependencies once, builds incrementally, and copies no large repository for each gate.

## Description

Until now each gate runs on a fresh checkout of the commit, in a sandbox of its own with an empty home. So each gate installs the dependencies again and builds everything from the start. It also copies the files and the whole history again, into the folder for temporary files, which is in memory on many Linux machines.

A run has three gates, and up to five with fix rounds. [ASFL-001h](asfl-001h.md) adds more for each task. Measured on 2026-12-29 with a repository of 2.6 GB of files and 650 MB of history: about 11 seconds for the history, 7 seconds for the files, and 3.3 GB of memory per copy, before the gate builds anything.

From now on the gate runs in the worktree and the sandbox of the agents. Before each gate the script puts the worktree on exactly the commit it judges and removes new files. Files git ignores stay, such as installed dependencies and build results. A gate that installs the dependencies as its first step only checks then that they are up to date.

The delivery does not change: the script still pushes from the delivery clone, which no sandbox sees.

## Acceptance criteria

- [ ] All agents and all gates of a run use the same worktree and the same sandbox; what the first gate installs is there for every agent and every later gate
- [ ] No gate copies the files or the history of the repository
- [ ] When a gate starts, the tracked files are exactly those of the commit it judges, and there is no new file that git does not ignore; what an agent left there cannot make it green
- [ ] What a gate changes in tracked files, or leaves behind as new files, reaches neither the next agent nor the delivery
- [ ] The files of the commit that is delivered are exactly those the last gate was green on
- [ ] The run stops with the reason when the worktree cannot be brought to the commit; git runs in it only inside the sandbox
- [ ] The token for Claude is not among the variables of the gate
- [ ] The prompts tell the agents that the dependencies are installed, and that an agent that changes them installs them again
- [ ] The README names the limits: a file git ignores, or a package installed by hand, can make the gate green although the delivered commit lacks it
- [ ] The time of each gate and the space a run needs are measured before and after with a repository of at least 1 GB, and the result stands in this item

## Scope decisions

Decided by the author on 2026-12-30:

- **The dependencies are installed once in a run**, and later calls only bring them up to date. Neither the tester nor a gate goes through the whole installation again. In the dev container of [asf-closed-loop-demo](https://github.com/xxthunder/asf-closed-loop-demo), a repeated installation took about 3 seconds.
- **The gate runs in the agents' worktree.** This reverses the decision in [ASFL-001b](asfl-001b.md) for a fresh checkout. The reasons are in [ADR-0007](../adr/0007-the-gate-runs-in-the-agents-worktree.md).
- **No repository has to change for this.** There is no line for the installation in the section `Closed loop`, and a gate that installs stays as it is.
- **This item replaces its first version**, "A run copies a large repository cheaply". Without a checkout for each gate, that copy is gone.

## Technical notes

- `reset()` in `src/agent.ts` already does what a gate needs before and after it; the review uses it.
- The gate judges the folded commit today. In the worktree the history has the commits of tester and implementer instead, with the same files. A gate that reads the history sees this difference.
- A process an agent left running can still change files while the gate runs. With Bubblewrap each command is a sandbox process of its own. In a container ([ASFL-001m](asfl-001m.md)) such a process can go on living.
