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

## The run

**Run**:
One execution of the command for one item.
_Avoid_: job, session

**Not started**:
The outcome of a run that was refused before it began and has changed nothing.
_Avoid_: failed, skipped

**Stop**:
The end of a run that began and did not complete its delivery. What was built stays for the author.
_Avoid_: failure, abort, crash

**Base**:
The commit the work starts from: the default branch, with the item In Progress.
_Avoid_: main, starting point

**Delivery**:
Bringing the work to where the target repository wants it.
_Avoid_: release, deployment, landing

**Evidence package**:
What changes, how it was tested and what is left, for a reader who did not follow the run.
_Avoid_: report, summary

**Fix round**:
A further turn of the implementer, in the same session, after a red gate on its work. A run has at most two.
_Avoid_: retry, iteration, attempt

**Review log**:
What came of each turn of the implementer in a run, for the author: which changes were undone, and what the
gate said or why the run stopped before. It is not part of the evidence package.
_Avoid_: protocol, history

## The agents

**Tester**:
The agent that writes the failing tests, before there is an implementation.
_Avoid_: test agent, QA

**Implementer**:
The agent that makes the tester's tests pass.
_Avoid_: coder, developer, builder

**Protected file**:
A file the implementer may not change: one the tester changed, one the gate command names by its path
from the root of the repository, or a CI file.
_Avoid_: locked file, frozen file

**Doubt**:
Something the implementer is not sure about although its work is done, such as an assumption or a missing
test. A question ends the run; a doubt does not.
_Avoid_: concern, caveat
