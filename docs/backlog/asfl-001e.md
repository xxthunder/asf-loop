---
status: Open
priority: Medium
component: "the command, the prompt of the reviewer, the review log, the evidence package"
blocked_by: [ASFL-001c]
---

# [ASFL-001e] A reviewer checks the work before the gate

## Summary

As the author, I want a reviewer to read the change before the gate decides, so that what no test can see is found and fixed.

## Description

The step Review of the parent. The reviewer reads the diff against the item, the repository's rules and its rubric, and answers with a list of findings. The implementer fixes them, in at most two rounds. The findings do not stop the run: what is left goes into the evidence package, and the gate has the last word.

The review rounds have their own count and use up no fix round of the gate.

## Acceptance criteria

- [ ] The reviewer runs after the implementer and before the gate that decides about the delivery; it gets the diff, the item, the repository's rules and its rubric where there is one
- [ ] A review without findings leads straight to the gate
- [ ] Findings go to the implementer, and the reviewer reads the result again; there are at most two such rounds
- [ ] The implementer's changes to protected files are undone in a review round too
- [ ] A change the reviewer makes to a file does not reach the delivery
- [ ] Findings still open after two rounds stand under Open in the evidence package, and the run goes on
- [ ] The review log names the findings of each round and how each was resolved
