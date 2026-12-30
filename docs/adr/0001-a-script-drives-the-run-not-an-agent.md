# ADR-0001: A script drives the run, not an agent

**Status**: Accepted
**Date**: 2026-12-29
**Related**: [ASFL-001](../backlog/asfl-001.md), [ASFL-001k](../backlog/asfl-001k.md)

## Context

The closed loop began as a skill, `closed-loop` in
[xxthunder-agentic-skills](https://github.com/xxthunder/xxthunder-agentic-skills): prose that an agent
reads and follows. At every step the agent decides what comes next, whether a rule applies and when it
is done. Nothing but the text keeps it to the order. It also runs on the author's machine with the
author's keys.

The author wants to walk away from a run and come back to a result the gate has confirmed. For that,
the order and the end must not depend on what an agent makes of a text.

## Decision

A script decides the order of the steps and when a run ends. Agents do the work inside the steps, each
with a prompt of its own. An agent's report that it is done decides nothing; the exit code of the gate
does.

The script replaces the skill for every repository whose gate runs where the script does. The skill
stays for repositories whose gate needs Windows, because Sandcastle has no sandbox that runs such a
gate.

## Alternatives considered

- **Keep the skill as it is.** Its rules proved themselves, and the script is to enforce them one by
  one: tester and implementer apart, protected tests, the end on the gate. In the skill only prose does.
- **Start the skill inside a sandbox.** This solves the problem of the keys alone. The agent would still
  decide the order and the end.

## Consequences

- A rule of the loop becomes code with a test. Until it does, it stands only in a prompt.
- The script handles only the cases it was written for. At any other it stops and leaves the decision
  to the author.
- Nobody rules between the reviewer and the implementer. In the skill, the leading session sets minor
  findings aside, rules on a finding that contradicts the plan, and rules on what is left after the last
  round. The script passes on every finding. The implementer can object, the reviewer decides again, and
  what is left goes to the author. A reviewer that insists on a wrong finding can therefore cost a round or
  a wrong change.
- The skill and the script exist side by side, and the skill has to be kept working.
