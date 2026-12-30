---
status: Open
priority: Medium
component: "the command, the delivery"
blocked_by: [ASFL-001c]
---

# [ASFL-001f] A run delivers onto the default branch where the repository says fast-forward

## Summary

As the owner of a repository that lands changes without pull requests, I want the run to push its commit onto the default branch, so that the loop follows my way of working.

## Description

The second way of the parent's section Delivery, beside `pull-request`: fetch, rebase onto the default branch, evidence package into the item, gate, push without force. The refusal of `fast-forward` from ASFL-001a goes.

A conflict of the rebase goes to the implementer, under the same protection as every turn of it. Whether it raises a question of scope, the implementer says with the answer ASFL-001b gave it.

## Acceptance criteria

- [ ] With `fast-forward`, the default branch on the remote gets the work as one commit, without a merge commit and without force; the feature branch never reaches the remote and no pull request is opened
- [ ] The run exits 0 with the link to the commit
- [ ] After the rebase the gate runs once, with the evidence package in place; the push happens only when it was green on exactly that commit
- [ ] The evidence package is the last section `Evidence` of the item, with the sections of the parent one heading level deeper; the item stays In Progress
- [ ] A default branch that moved during the run is handled: the run fetches, rebases and runs the gate again
- [ ] After three refused attempts because the default branch moved, the run stops with exit 1 and gives the command that is left to run. A push refused for another reason stops at once
- [ ] The implementer resolves a conflict of the rebase; one that raises a question of scope stops the run
- [ ] A red gate after the rebase uses the fix rounds that are left of the two at the end of the story; with none left the run stops
- [ ] After the push, worktree and branch are removed; at a stop both stay
- [ ] Tests cover the straight way, a moved default branch, a conflict, a question of scope, a red gate after the rebase and each refused push

## Scope decisions

Decided by the author on 2026-12-28:

- **At most three attempts to push** when the default branch keeps moving. The parent sets no limit; each attempt costs a gate run, and a busy branch could keep the run going forever.
- **The two fix rounds at the end of the story count** before and after the rebase together. Those of the tasks are apart.

Decided by the author on 2026-12-30:

- **One gate run after the rebase, not two.** The evidence package is written before the gate and says that the gate is green. That is no guess: a commit with a red gate is never pushed. The package names the command and the result, not the figures of that run, such as the number of tests. The other order, gate, then package, then gate again, ran the whole gate a second time for a change of text.
