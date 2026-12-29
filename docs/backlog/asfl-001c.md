---
status: In Progress
priority: Medium
component: "the command, the prompt of the implementer, the review log"
blocked_by: [ASFL-001b]
---

# [ASFL-001c] The implementer cannot touch the tests and gets two tries at a red gate

## Summary

As the author, I want the tests to stay out of the implementer's reach and a red gate to go back to it, so that a green gate says something and a small mistake does not end the run.

## Description

After each turn of the implementer the script undoes what it changed in the tester's files, the gate script and the CI files. Only then does the gate run. A red gate sends its output back to the implementer, for at most two fix rounds. The same implementer goes on in its own session, so it still knows what it did.

A story is one task until [ASFL-001h](asfl-001h.md), so these two rounds are those of the task and of the story at once.

The review log starts here, with the fix rounds. ASFL-001d and ASFL-001e add to it.

## Acceptance criteria

- [ ] A change the implementer makes to a file of the tester, the gate script or a CI file is undone before the gate runs, also in a fix round; tests cover a changed, a deleted and a renamed file, and one already committed by the implementer
- [ ] The implementer's other changes are kept
- [ ] A red gate gives the implementer the gate's output; when a fix round turns the gate green, the run delivers
- [ ] A fix round continues the implementer's session
- [ ] A gate still red after two fix rounds stops the run with exit 1, with branch and worktree in place
- [ ] The review log names each fix round and each undone change; the command says where it is, also at a stop
