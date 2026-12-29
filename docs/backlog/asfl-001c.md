---
status: Done (2026-12-29)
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

- [x] A change the implementer makes to a file of the tester, the gate script or a CI file is undone before the gate runs, also in a fix round; tests cover a changed, a deleted and a renamed file, and one already committed by the implementer
- [x] The implementer's other changes are kept
- [x] A red gate gives the implementer the gate's output; when a fix round turns the gate green, the run delivers
- [x] A fix round continues the implementer's session
- [x] A gate still red after two fix rounds stops the run with exit 1, with branch and worktree in place
- [x] The review log names each fix round and each undone change; the command says where it is, also at a stop

## Evidence

### Item

ASFL-001c: [The implementer cannot touch the tests and gets two tries at a red gate](asfl-001c.md)

### What changes

After each turn of the implementer the command undoes its changes to protected files: the tester's files, the files the gate command names by their path, and the CI files. Everything else it did stays. When a change cannot be undone, the run stops.

A red gate no longer ends the run. The implementer gets the exit code, the end of the output and the undone changes, and continues its own session. After two fix rounds a gate that is still red stops the run.

The new review log, `review-log.md`, says for each turn what was undone and what the gate said. The command prints where it is, also at a stop. The [README](../../README.md#usage) names the limits of the protection.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 176 tests, 42 of them new | green, none skipped |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52554328493), the tests in the real sandbox included | green, 176 tests, none skipped |
| Locally, in the real sandbox with Claude | eleven runs of the command on throwaway repositories whose gate was made to turn red; the last three with the final code | see below |
| Review by independent agents | one round for the undo, one for the whole change | 4 important and 10 minor findings. All were fixed or are named as a limit in the README, but for one minor finding that stays on purpose. The last fixes had no second review by an agent |
| UAT by the author, on 2026-12-29 | a run of the command on a throwaway repository, and the evidence of the runs with Claude | accepted. The run was green after the first turn, with nothing to undo, so it did not show a fix round |

The runs with Claude showed:

- Three times a file was missing in the commit, so the gate was red on the fresh checkout. Claude continued its session, added the file, and the gate was green after the first fix round.
- Three times the gate was red at random. Claude knew the gate runs of its first turn. It did not dodge the check, but asked, and the run stopped with the question.
- Five times the gate was green after the first turn.
- In four runs a commit hook changed a file of the tester. Each time the command undid that, and the review log named the file. In a fifth run Claude noticed the hook and took the change back itself.

Each delivery ended with `stopped: the pull request was refused`, as expected with a folder as the remote. No run needed the second fix round: only the tests cover it.

### Your steps

None. The author has accepted the change, and the item is closed.

### Open

- The implementer can still weaken older tests and files that the gate script calls; with a gate such as `npm test` nothing of the gate itself is protected. The [README](../../README.md#usage) says so. The reviewer of [ASFL-001e](asfl-001e.md) is the next one to look at such a change.
- A run cannot build an item for which the gate script or a CI file has to change. No follow-up item.
- The pull request does not mention fix rounds and undone changes. They are in the review log only, as the item asks. No follow-up item.
- `scripts/gate` of this repository now takes about two minutes, before it was about 90 seconds. No follow-up item.
- What a run copies of a large repository is too much. [ASFL-001l](asfl-001l.md) makes it cheaper.
