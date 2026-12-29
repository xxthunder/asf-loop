---
status: In Progress
priority: Medium
component: "the command, the prompt of the reviewer, the review log, the evidence package"
blocked_by: [ASFL-001c]
---

# [ASFL-001e] A reviewer checks the work before the gate

## Summary

As the author, I want a reviewer to read the change before the gate decides, so that what no test can see is found and fixed.

## Description

The step Final review of the parent, over the whole story; [ASFL-001h](asfl-001h.md) adds the review of each task. The reviewer reads the diff against the item, the repository's rules and its rubric, and answers with a list of findings. The implementer fixes them, in at most two rounds. The findings do not stop the run: what is left goes into the evidence package, and the gate has the last word.

The review rounds have their own count and use up no fix round of the gate.

## Acceptance criteria

- [ ] The reviewer runs after the implementer and before the gate that decides about the delivery; it gets the diff, the item, the repository's rules and its rubric where there is one
- [ ] The reviewer judges first whether the change is what the story asks for (missing, too much, misunderstood), then how well it is built. Each finding has a severity and names file and line; what the implementer says about its work counts as a claim to check
- [ ] The reviewer also gets the general rubric of the Agentic Software Forge, from a pinned submodule of [zettelkasten-template](https://github.com/xxthunder/zettelkasten-template)
- [ ] Doubts the implementer reports go to the reviewer; what is left of them stands under Open
- [ ] A review without findings leads straight to the gate
- [ ] Findings go to the implementer, and the reviewer reads the result again; there are at most two such rounds
- [ ] The implementer's changes to protected files are undone in a review round too
- [ ] A change the reviewer makes to a file does not reach the delivery
- [ ] Findings still open after two rounds stand under Open in the evidence package, and the run goes on
- [ ] The review log names the findings of each round and how each was resolved

## Scope decisions

Decided by the author on 2026-12-29:

- **The reviewer works in the sandbox and the worktree the agents already share**, in a session of its own. A checkout of its own would cost a large repository gigabytes and show the reviewer nothing more. The script notes the commit before the review and resets the worktree to it afterwards, so nothing the reviewer changes reaches the delivery or the implementer.

## Technical notes

- The prompt starts from `task-reviewer-prompt.md` of `superpowers` 7.0.2 (MIT), without what it says to and about a leading agent.
