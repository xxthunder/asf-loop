# asf-loop

The words this repository uses for building one backlog item without a human at hand. The words it
shares with the rest of the Agentic Software Forge stand in the
[glossary of the forge](https://github.com/xxthunder/zettelkasten-template/blob/HEAD/asf/GLOSSARY.md):
item, epic, story, task, closed loop and gate.

## The people and places

**Author**:
The person who refines an item, starts the run and accepts the result.
_Avoid_: user, maintainer, owner

**Target repository**:
The repository whose item a run builds.
_Avoid_: project, client repository

**Dev container**:
The working environment a target repository defines for itself: its system, its tools and how its
dependencies get there.
_Avoid_: Docker image, DevPod, workspace

**Sandbox**:
Where the agents and the gate of a run work, without the author's keys: a dev container of the run's own, or
Bubblewrap where the target repository defines none.
_Avoid_: jail, isolation, environment

**Installation**:
Getting the dependencies a target repository needs before it can be built and tested. Repeated, it only
brings them up to date.
_Avoid_: setup, bootstrap, provisioning

## The run

**Run**:
One execution of the command for one item.
_Avoid_: job, session

**Not started**:
The outcome of a run that was refused before it began and has changed nothing. Only its logs can be
left.
_Avoid_: failed, skipped

**Stop**:
The end of a run that began and did not complete its delivery. What was built stays for the author.
_Avoid_: failure, abort, crash

**Step**:
One part of a run, with a beginning, a result and a log of its own: the sandbox, a gate, a turn of an agent or the
delivery.
_Avoid_: phase, stage

**Run log**:
The lines of the logs of all steps in one file, in their order. The author follows a run with it.
_Avoid_: main log, full log, output

**Base**:
The commit the work starts from: the default branch, with the item In Progress.
_Avoid_: main, starting point

**Delivery**:
Bringing the work to where the target repository wants it.
_Avoid_: release, deployment, landing

**Evidence package**:
What changes, how it was tested and what is left, for a reader who did not follow the run.
_Avoid_: report, summary

**Review round**:
A further turn of the implementer after findings of the reviewer, and then a further turn of the reviewer. Each
continues its session. A run has at most two. They do not count as fix rounds.
_Avoid_: iteration, second review

**Fix round**:
A further turn of the implementer, in the same session, after a red gate on its work. A run has at most two.
No reviewer reads what it changes.
_Avoid_: retry, iteration, attempt

**Review log**:
What happened to the implementer's work in a run, for the author: which changes were undone, what the reviewer
found and left as doubts, how findings were resolved, and what the gate said or why the run stopped before. It
is not part of the evidence package.
_Avoid_: protocol, history

## The agents

**Tester**:
The agent that writes the failing tests, before there is an implementation.
_Avoid_: test agent, QA

**Implementer**:
The agent that makes the tester's tests pass.
_Avoid_: coder, developer, builder

**Reviewer**:
The agent that reads the whole change after the implementer and before the gate. Nothing it changes is delivered.
_Avoid_: critic, checker, approver

**Protected file**:
A file the implementer may not change: one the tester changed, one the gate command names by its path
from the root of the repository, or a CI file.
_Avoid_: locked file, frozen file

**Doubt**:
Something the implementer or the reviewer is not sure about although its work is done, such as an assumption
or a missing test. The reviewer judges the doubts of the implementer; what is left is for the author. A
question ends the run; a doubt does not.
_Avoid_: concern, caveat

**Finding**:
Something the reviewer says the implementer should change, with a severity (critical, important or minor), its
place, and why it matters.
_Avoid_: issue, comment, remark

**Rubric**:
A list of criteria the reviewer judges a change by. The general rubric holds for every repository; a
repository can have one of its own.
_Avoid_: checklist, guideline
