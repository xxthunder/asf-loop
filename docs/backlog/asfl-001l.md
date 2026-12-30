---
status: Done (2026-12-30)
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

- [x] All agents and all gates of a run use the same worktree and the same sandbox; what the first gate installs is there for every agent and every later gate
- [x] No gate copies the files or the history of the repository
- [x] When a gate starts, the tracked files are exactly those of the commit it judges, and there is no new file that git does not ignore; what an agent left there cannot make it green
- [x] What a gate changes in tracked files, or leaves behind as new files, reaches neither the next agent nor the delivery
- [x] The files of the commit that is delivered are exactly those the last gate was green on
- [x] The run stops with the reason when the worktree cannot be brought to the commit; git runs in it only inside the sandbox
- [x] The token for Claude is not among the variables of the gate
- [x] The prompts tell the agents that the dependencies are installed, and that an agent that changes them installs them again
- [x] The README names the limits: a file git ignores, or a package installed by hand, can make the gate green although the delivered commit lacks it
- [x] The time of each gate and the space a run needs are measured before and after with a repository of at least 1 GB, and the result stands in this item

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

## Evidence

### Item

ASFL-001l: [The gate runs in the agents' worktree](asfl-001l.md)

### What changes

All agents and all gates of a run work in one worktree and one sandbox. What the first gate installs or builds is there for every agent and every later gate. No gate copies the repository any more.

Before each gate the script puts the worktree on exactly the commit to judge, as it does after a review, and after the gate it does so again. This also covers repositories nested in each other, files git was told to skip, commits an agent replaced, and read-only folders. When it does not work, the run stops with the reason.

The prompts tell the agents that the dependencies are installed. The [README](../../README.md#usage) names what a gate can no longer notice, such as a file git ignores. [ADR-0007](../adr/0007-the-gate-runs-in-the-agents-worktree.md) has the reasons.

The start now brings `origin/<default branch>` up to date in the author's repository, because agents and gates compare with it.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 260 tests | green, none skipped |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52761003487), the tests in the real sandbox included | green, 260 tests, none skipped |
| Locally, on copies with a fault built in | the tests of this change against six faults, such as a missing reset before the gate | each fault turns at least one test red |
| Locally, in the real sandbox with Claude | one run of the command on a throwaway repository whose gate installs for 20 seconds | one installation, then seven gates by the script and the agents, none of which installed again. The run ended with a refused pull request, as expected with a folder as the remote |
| Review by an independent agent | one round over the whole change | 2 important and 10 minor findings, all fixed. The fixes had no second review |
| UAT by the author, on 2026-12-30 | a run of the command on a throwaway repository whose gate installs for 20 seconds | accepted: one installation, six gates by the script and the agents, the last one green |

The change was built by hand in one session, not by the closed loop: one agent wrote tests and code, the tests first.

### Measurements

One run each on 2026-12-30, with a repository of 1.2 GB in 12,000 files that do not compress, and as much history. The agents and the gate are stand-ins that take no time, so the numbers show only what the command itself needs.

| | Before | After |
| --- | --- | --- |
| Whole run | 52 s | 17.5 s |
| From the start of the run to the first gate | 26 s | 14 s |
| From the end of the tester to the start of its gate | 12.3 s | 0.3 s |
| From the end of the reviewer to the start of the last gate | 11.0 s | 0.5 s |
| Most space used in the folder for temporary files | 2.4 GB | 1.2 GB |
| Most space used next to the repository, for worktree and delivery clone | 2.4 GB | 2.4 GB |

Installing and building come on top. Before, each gate did both from the start.

One reset with 200,000 small files takes 0.4 s; before this change it took 2.2 s.

### Your steps

None. The author has accepted the change, and the item is closed.

### Open

- The start of a run still checks the whole repository out once into the folder for temporary files, to read the item and the rules. That is the 1.2 GB in the table. No follow-up item yet.
- A process an agent left running can change files while the gate runs. With Bubblewrap each command is a sandbox process of its own. In a container it can go on living: see [ASFL-001m](asfl-001m.md).
