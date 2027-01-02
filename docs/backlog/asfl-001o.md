---
status: In Progress
priority: Medium
component: "`src/`, `README.md`, `docs/architecture.md`"
related: [ASFL-001h, ASFL-001p]
---

# [ASFL-001o] A run can be followed step by step, and each step has its log

## Summary

As the author, I want to see what a run does while it does it, and to find the log of each step afterwards, so that I can analyse runs and show the loop in a demo.

## Description

The first run on DEMO-002, described in [ASFL-001](asfl-001.md#the-run-on-demo-002), showed what is missing:

- **The order of the steps is not visible.** The terminal names an agent when it starts, and says nothing about a gate or the delivery.
- **Five of the ten steps left no log**: the creation of the container, the three gates and the delivery. The output of a gate stands only in the review log, and only when it was red and went back to the implementer.
- **The logs are hard to follow.** Each agent writes a file of its own, which `tail` finds only when it starts after the agent.
- **Nothing says which file belongs to which step**, or where to begin reading.

### The steps of a run and their logs

Each step that runs writes one file, and the number gives the order. This is the DEMO-002 run with the new names:

| Step | What it does | Log |
| --- | --- | --- |
| 1 | Create the sandbox, here the dev container | `01-sandbox.log` |
| 2 | Gate on the base: has to be green | `02-gate-base.log` |
| 3 | The tester writes the failing tests | `03-tester.log` |
| 4 | Gate on the tests: has to be red | `04-gate-tests.log` |
| 5 | The implementer makes them pass | `05-implementer.log` |
| 6 | The reviewer reads the change | `06-reviewer.log` |
| 7 | Review round 1: the implementer fixes the findings | `07-implementer-review-1.log` |
| 8 | Review round 1: the reviewer reads the result | `08-reviewer-review-1.log` |
| 9 | Last gate: has to be green | `09-gate-final.log` |
| 10 | Delivery: push the branch, open the pull request | `10-delivery.log` |

Steps 7 and 8 come only with findings, for at most two rounds. A red last gate adds the implementer's fix and a gate for each fix round, for at most two. `review.md`, today `review-log.md`, tells the findings, how they were resolved and the verdicts.

## Acceptance criteria

- [ ] Each step of a run writes a log file of its own, whose name begins with the number of the step and says which step it is. Tests cover a run without findings, one with a review round and one with a fix round
- [ ] The log of a gate holds the command, its whole output and its exit code; the log of the sandbox holds the output of its creation; the log of the delivery says what was pushed and opened. No log contains a token
- [ ] A step that fails keeps its log, also when the run does not start, and the message names the file
- [ ] All logs and `review.md` of a run are in `.asf-loop/<item-id>/<time>/` in the work tree of the author's own checkout. Git ignores it without a change to the files of the target repository, and no step of the run deletes or delivers it
- [ ] No sandbox shows the directory, so an agent can neither read nor change a log
- [ ] The terminal shows a line when a step begins and when it ends, with its number, its result and its time
- [ ] One command follows a whole run, steps that begin later included
- [ ] The README says which steps a run has, which log each of them writes, where the logs are and how to follow a run

## Scope decisions

Decided by the author on 2027-01-02:

- **Every step has a log file.**
- **The order of the steps is documented.** The README does it here; [ASFL-001p](asfl-001p.md) makes it a page of the site.
- **All logs and the review log are in a dedicated directory, which git ignores**, in the work tree of the author's own checkout. The worktree of the run is not the place: it is deleted before the next run of the item and after a failed start, and the agents can change everything in it.
- **The documentation with its requirements is a story of its own**, [ASFL-001p](asfl-001p.md). The logs are useful for a demo without it.

## Technical notes

- **Ignoring without touching the repository**: a `.gitignore` with `*` inside `.asf-loop/` makes git ignore the directory and that file itself.
- **The delivery clone is in the folder of the run today**, `<repository>.worktrees/<item-id>.runs/<time>/clone`, and after a refused delivery so is what is left to deliver. No sandbox may see the clone.
- [ASFL-001h](asfl-001h.md) adds steps for each task of a story. Whichever of the two comes second gives these steps their logs.
