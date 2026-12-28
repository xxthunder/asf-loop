---
status: In Progress
priority: Medium
component: "the command, the test setup, the gate and the CI"
---

# [ASFL-001a] A run that cannot start says why, and one that can starts from a green gate

## Summary

As the author, I want the command to refuse an item it cannot build and to start every other one from a green gate, so that a later red comes from the work and a refused run leaves nothing behind.

## Description

This is the first code of the repository. The command takes the ID of an item and its repository and goes through the steps Check, Pull and Base of the parent. The gate already runs in the Bubblewrap sandbox.

There are no agents yet: after a green base the run stops and says so, with branch and worktree in place.

Until ASFL-001f is done, the check refuses a repository whose delivery is `fast-forward`: it must not get a pull request it did not ask for.

The ticket also sets up what every later one builds on: the TypeScript project, the test setup described under Testing in the parent, `scripts/gate` and the CI.

## Acceptance criteria

- [ ] The run does not start for an item that is missing, an epic, or neither Open nor In Progress; for a repository without a gate; for an unknown delivery; and when the branch or worktree of an earlier run is still there. It exits 2 and says what is missing or in the way; a test covers each case
- [ ] A run that does not start leaves the item, the branches and the remote unchanged
- [ ] The gate is the one the `Gate` line names, else an executable `scripts/gate`; tests cover both
- [ ] The delivery is the one the `Delivery` line names, else `pull-request`; tests cover both. `fast-forward` is recognised and refused as not supported yet, with exit 2
- [ ] Both lines are read from `AGENTS.md`, or from `CLAUDE.md` where there is no `AGENTS.md`, as the default branch on the remote has them
- [ ] An Open item is In Progress on the remote's default branch before the gate runs; an item already In Progress is accepted and gets no further commit
- [ ] A gate that is red on the base stops the run with exit 1 and the reason; branch and worktree stay
- [ ] The tests run the command against a throwaway repository with a local bare remote and look only at what it leaves behind
- [ ] This repository has a `scripts/gate` of its own, and its CI runs the same checks on a pull request
