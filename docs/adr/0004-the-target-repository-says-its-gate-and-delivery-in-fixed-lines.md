# ADR-0004: The target repository says its gate and its delivery in fixed lines

**Status**: Accepted
**Date**: 2026-12-29
**Related**: [ASFL-001](../backlog/asfl-001.md), [ASFL-001k](../backlog/asfl-001k.md)

## Context

Repositories differ in what "green" means and in how a change is delivered. The skill `closed-loop` derives a
gate from the CI files when a repository names none, and reads the delivery from prose. Both
are the judgment of an agent. What reaches the default branch depends on both.

## Decision

The script reads the gate and the delivery from fixed lines in the target repository's rule file, or
takes a fixed default. No agent interprets the prose around those lines. A value the script does not
know, or a missing gate, keeps the run from starting. The [README](../../README.md#usage) names the
lines.

## Alternatives considered

- **Let an agent read the rules and derive the gate**, as the skill does. It can read something else out
  of the same text in every run, and a wrong reading decides about the default branch.

## Consequences

- A run that does not start is preferred to one that guesses.
- Every target repository needs an executable `scripts/gate` or a line that names its gate. A repository
  whose only gate is its CI cannot take part.
