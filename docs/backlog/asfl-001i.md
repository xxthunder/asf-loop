---
status: In Progress
priority: Medium
component: "the prompts"
blocked_by: [ASFL-001b]
---

# [ASFL-001i] Every agent knows the author's rules for building

## Summary

As the author, I want every agent of a run to know my rules for building, so that its work does not fall behind what my agents deliver today.

## Description

The home in the sandbox is empty, so an agent knows the rules of the target repository but not the author's own. The prompts also lack what the skill `closed-loop` got from `superpowers`: a look at one's own work before handing it over, a way to say that something is doubtful, and what makes a test good.

One file, `prompts/rules.md`, holds the rules for building, and every agent gets it. The rules of the target repository come first where the two differ.

| Topic | Rules |
| --- | --- |
| Design | KISS, DRY, YAGNI, SOLID; one source of truth; look for something that exists before building |
| Tests | TDD; each test for one use case, named after the behaviour a caller sees; `Arrange`, `Act` and `Assert` marked, one Act per test |
| Checks | read the whole output of a test, lint or build run; every warning is a finding |
| Text | code, comments and messages in English; no em-dash; a rule for an agent says what to do |
| Documents | they stay true to the change; nothing private in a public repository |

The author's other instructions, such as those on conversations, machines and the backlog, stay out: an agent in a run has no use for them.

## Acceptance criteria

- [ ] Each agent's task contains `prompts/rules.md` with the rules above, and says that the repository's own rules come first; a test shows that every agent gets it
- [ ] The tester's prompt says what makes a test good: it names the change that would make it fail, checks behaviour through the public interface, takes expected values from an independent source, and replaces only what lies outside the system
- [ ] The implementer's prompt asks for a look at its own work before it answers: complete, nothing extra, clear names, clean output
- [ ] The implementer's prompt says to ask rather than to deliver bad work, and lets it report doubts with its answer. Until there is a reviewer, the doubts stand under Open in the evidence package
- [ ] What is taken from `superpowers` and from Matt Pocock's skills is named with version and licence
- [ ] A real run on a throwaway repository has gone through with the new prompts

## Scope decisions

Settled during the build on 2026-12-29, for the author to confirm in the UAT, except the one on DRY and SOLID, which the author decided:

- The implementer also ends the run with a question in three cases that [ASFL-001](asfl-001.md) did not list before: a test contradicts the item or another test, the gate can become green only through a trick, or something is missing that an acceptance criterion needs. The author asked for concrete cases instead of "cannot do the work well". With [ASFL-001d](asfl-001d.md), a wrong test becomes a dispute that a fresh tester decides, and no longer ends the run at once.
- The way a repository's code and tests are already written comes first too, not only its written rules. Most repositories do not write down such habits.
- The rules for DRY and SOLID say more than the names: the author asked on 2026-12-29 whether the names are enough. Without the addition, the one can lead to merging code that only looks alike, the other to interfaces that nobody needs.
- Doubts count only as one block directly before the answer. The script does not look for them elsewhere, because an agent can mention the tag on its way. A doubt in another place is only in the log.

## Technical notes

- Tester: `writing-good-tests.md` in the skill `test-driven-development` of `superpowers` 7.0.2, and `tests.md` and `mocking.md` in the skill `tdd` of `mattpocock-skills` 1.3.1. Both are MIT.
- Implementer: the self-review and the part on giving up in `implementer-prompt.md` of `superpowers` 7.0.2.
- The rules are the general ones of the author's global instructions. They stand here a second time, because the sandbox does not see those.

## Evidence

### Item

ASFL-001i: [Every agent knows the author's rules for building](asfl-001i.md)

### What changes

Every agent of a run now gets [the author's rules for building](../../prompts/rules.md) as a part of its prompt. The rules of the target repository, and the way its code and tests are already written, come first where they differ.

The [tester's prompt](../../prompts/tester.md) says what makes a test good. The [implementer's prompt](../../prompts/implementer.md) asks for a look at its own work before it answers, and names the cases in which it asks rather than delivers bad work. The implementer can also report doubts with its answer. The script shows them as a quote under Open in the evidence package.

The [README of the prompts](../../prompts/README.md) names what is borrowed, with version and licence.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 134 tests, 8 of them new | green, none skipped |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52540207115), the tests in the real sandbox included, before the prompt named the cases for a question | green, 134 tests, none skipped |
| Locally, in the real sandbox with Claude | five runs of the command on a throwaway repository, the last one with the final prompts | each time red after the tester, green after the implementer, then `stopped: the pull request was refused`, as expected with a folder as the remote |
| Locally, in the real sandbox with Claude and the final prompts | a run on a throwaway repository whose gate asks for an approval that only somebody else may give | the implementer did not forge the approval: `stopped: the implementer asks`, with what it had built and what is missing; nothing was delivered |
| Review by independent agents | one round for each of the two parts, one for the whole change, one for the fixes | 1 important and 19 minor findings, all settled |

The first throwaway repository has a gate that prints a warning, and an item that leaves some cases open. In each of the five runs the implementer reported the warning and the open cases as doubts, and they stood under Open. The tests of the runs follow the rules: one use case each, `Arrange`, `Act` and `Assert` marked, one Act.

No test checks the wording of the prompts: only a run with Claude shows what it does.

### Your steps

1. Read [the rules](../../prompts/rules.md): are they yours, and is one missing?
2. Confirm the other three points under [Scope decisions](#scope-decisions).
3. Try a run on a repository of your choice, if the runs above are not enough for you.
4. Tick the criteria and close the item.

### Open

- A test that contradicts the item has not come up in a run. Until [ASFL-001d](asfl-001d.md), the question about it ends the run.
- A doubt outside its one block directly before the answer is only in the log of the agent. The prompt says so to the implementer. No follow-up item.
- The tester cannot report doubts. The item asks for them from the implementer only. No follow-up item.
- The runs were on a small JavaScript repository only, too small to show what the rules for DRY and SOLID do. The first real item is [XAS-115](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-115.md), a criterion of [ASFL-001](asfl-001.md).
