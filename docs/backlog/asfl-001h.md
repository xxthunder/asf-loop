---
status: Open
priority: Medium
component: "the command, the prompts, the review log, the evidence package"
blocked_by: [ASFL-001c, ASFL-001e, ASFL-001l, ASFL-001m]
---

# [ASFL-001h] A run works through the tasks of a story

## Summary

As the author, I want a run to build a story task by task, so that each agent has a small step in front of it and a mistake shows where it was made.

## Description

Until now the whole story is one task: one tester writes all tests, one implementer writes all code. This story adds the task loop of the parent. The script reads the chapter `## Tasks` and takes each task through tester, implementer and reviewer before it starts the next one. The final review and the gate of the story come after the last task.

A task looks like this in the story:

```markdown
## Tasks

### 1. The parser accepts a date without a time

A few sentences on what works afterwards.

### 2. Move the date functions into a module of their own

Tests: none

Nothing changes for a caller.
```

A task without new behaviour, such as a refactoring or a change to documents, has the line `Tests: none`. It gets no tester, and its gate has to stay green. The author approves that line with the story; no agent decides it.

What a later task has to know about an earlier one reaches it through notes: each implementer ends its task with a short one on what exists now and what it decided.

## Acceptance criteria

- [ ] The tasks are built in their order, each with a tester, an implementer and a reviewer of its own; a story without the chapter is built as one task
- [ ] A chapter `## Tasks` the script cannot read keeps the run from starting, with exit 2 and the reason
- [ ] The agents of a task get the story, the text of their task and the notes of the earlier tasks
- [ ] A task with `Tests: none` runs without a tester, and a red gate after it leads to a fix round like any other
- [ ] The task gate is the one the line `Task gate` names, else the gate
- [ ] When the task gate is green after the tester, the full gate runs. Red there makes it the gate of this task; green stops the run
- [ ] Each task has two fix rounds and two review rounds of its own, and the end of the story has two of each again
- [ ] The tests of all tasks so far are protected from every later implementer
- [ ] A stop in a later task delivers nothing; the finished tasks stay on the branch, and the message names the task the run stopped at
- [ ] The story is delivered as one commit whose message describes the whole change
- [ ] The full gate has the last word on exactly what is delivered, also where every task gate was green
- [ ] The review log names the task of each round, dispute and undone change
- [ ] The tester and the implementer of each task get the general rubric and the name of the repository's rubric, as the reviewer does; a story without the chapter `## Tasks` is no exception

## Scope decisions

Decided by the author on 2026-12-29: the task loop, `Tests: none`, the task gate, the limits per task, the notes between the tasks; see the parent.

Decided by the author on 2026-12-30:

- **The tester and the implementer get the rubrics too.** Until now only the reviewer has them. In the UAT of [ASFL-001e](asfl-001e.md), both findings came from the repository's rubric, which nobody had named to the implementer. In the skill `closed-loop` the rubrics are among the constraints of the plan. This comes before the comparisons with the skill in the parent, or the script would be charged with findings the skill avoids.

Proposed with this story:

- **A story of one task gets only the final review.** The review of the task would read the same change a second time.
- **The implementer of the last task writes the commit message** for the whole story, from the notes.
