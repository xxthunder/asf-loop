---
status: Done (2026-12-30)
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

- [x] The reviewer runs after the implementer and before the gate that decides about the delivery; it gets the diff, the item, the repository's rules and its rubric where there is one
- [x] The reviewer judges first whether the change is what the story asks for (missing, too much, misunderstood), then how well it is built. Each finding has a severity and names file and line; what the implementer says about its work counts as a claim to check
- [x] The reviewer also gets the general rubric of the Agentic Software Forge, from a pinned submodule of [zettelkasten-template](https://github.com/xxthunder/zettelkasten-template)
- [x] Doubts the implementer reports go to the reviewer; what is left of them stands under Open
- [x] A review without findings leads straight to the gate
- [x] Findings go to the implementer, and the reviewer reads the result again; there are at most two such rounds
- [x] The implementer's changes to protected files are undone in a review round too
- [x] A change the reviewer makes to a file does not reach the delivery
- [x] Findings still open after two rounds stand under Open in the evidence package, and the run goes on
- [x] The review log names the findings of each round and how each was resolved

## Scope decisions

Decided by the author on 2026-12-29:

- **The reviewer works in the sandbox and the worktree the agents already share**, in a session of its own. A checkout of its own would cost a large repository gigabytes and show the reviewer nothing more. The script notes the commit before the review and resets the worktree to it afterwards, so nothing the reviewer changes reaches the delivery or the implementer.

Decided by the loop while it built the story, on 2026-12-29, and confirmed by the author with the UAT on 2026-12-30:

- **The repository names its rubric in the line `Rubric`** of its section `Closed loop`; without it, `docs/rubric.md` counts, then `CONTRIBUTING.md`. This is the order of the closed loop's contract.
- **Every finding starts a review round, also a minor one.** The script does not interpret the findings: they are text for the implementer and the author.
- **What the implementer cannot change is a doubt, not a finding**, such as a missing test. A round for it would change nothing.
- **A fix round of the gate is not reviewed again.** The gate has the last word.

## Technical notes

- The prompt starts from `task-reviewer-prompt.md` of `superpowers` 7.0.2 (MIT), without what it says to and about a leading agent.

## Evidence

### Item

ASFL-001e: [A reviewer checks the work before the gate](asfl-001e.md)

### What changes

A third agent, the reviewer, reads the whole change after the implementer and before the gate. It judges first whether the change is what the item asks for, then how well it is built, by the item, the repository's rules, the repository's rubric and the general rubric of the forge. It also judges the doubts of the implementer.

Its findings go back to the implementer, and it reads the result again, for at most two review rounds. They use up no fix round of the gate. What is left, findings and doubts, stands under Open in the pull request. The review log names the findings of each round and how each was resolved.

The reviewer works in the worktree the agents share. The script resets it after each review, so nothing the reviewer changes is delivered. [ADR-0006](../adr/0006-the-reviewer-works-in-the-shared-worktree.md) says why it has no checkout of its own. The [README](../../README.md#usage) names the limits.

A clone of this repository needs `git submodule update --init` after the update, because the general rubric comes in a new submodule. Without it, a run does not start.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 242 tests, 66 of them new | green, none skipped |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52581770768), the tests in the real sandbox included | green, 242 tests, none skipped |
| Locally, in the real sandbox with Claude | eight runs of the command on throwaway repositories with a rubric of their own; the last three with the final code | see below |
| Review by independent agents | one round for the single review, one for the whole change | 4 important and 13 minor findings. All were fixed, but for one minor finding that stands under Open. The last fixes had no second review by an independent agent |
| UAT by the author, on 2026-12-30 | a run of the command on a throwaway repository | accepted. The reviewer found two broken rules of the repository's rubric, the implementer fixed both in the first review round, and the gate was green |

The runs with Claude showed:

- In three of the six runs with a sound rubric, the reviewer found that the change broke two rules of the repository's rubric. The implementer fixed both in the first review round, and the reviewer confirmed it.
- In the other three it found nothing, and the run went straight to the gate.
- In two runs a rule of the rubric contradicted the item. The reviewer did not send the implementer into a round, but passed the contradiction on to the author as a doubt.
- The gate was green after every review. No run needed the second review round, and in none did the implementer hold a finding to be wrong: only the tests cover both.

Each delivery ended with `stopped: the pull request was refused`, as expected with a folder as the remote.

### Your steps

None. The author has accepted the change, and the item is closed.

### Open

- Only the reviewer knows the rubrics. The implementer is not told about them, so a review round goes into what it could have done at once. [ASFL-001h](asfl-001h.md) gives them to the tester and the implementer too.
- What a fix round changes, no reviewer reads. The review log names the round. No follow-up item.
- When the reviewer destroys the git directory of a repository inside the worktree, such as a submodule, the reset does not repair it. No follow-up item.
- No test covers a missing submodule for the general rubric; it was tried by hand. No follow-up item.
- The reviewer reports many doubts, some of little weight. Whether that is too much shows in real items. No follow-up item.
- `scripts/gate` of this repository has 66 tests more and takes longer: about four minutes, with other runs going on at the same time. No follow-up item.
