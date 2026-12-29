# ADR-0005: The prompts live in this repository, and the sandbox has no plugins

**Status**: Accepted
**Date**: 2026-12-29
**Related**: [ASFL-001](../backlog/asfl-001.md), [ASFL-001i](../backlog/asfl-001i.md),
[ASFL-001k](../backlog/asfl-001k.md)

## Context

Other projects publish good prompts for testers, implementers and reviewers, for example as skills in a
plugin. They are written for an agent that leads other agents. Here a script leads, and each agent does
one step.

## Decision

Each agent has one prompt file in this repository. No setting maps an agent to a skill, and no plugins
are installed in the sandbox. What proved itself in somebody else's prompt is copied once into ours,
and the copy names its source and its licence.

## Alternatives considered

- **Load the prompts of a plugin when a run starts.** They are written for an agent that leads others,
  and an update of the plugin would change the loop unnoticed.

## Consequences

- A prompt changes with a commit in this repository, so it can be reviewed and undone.
- An improvement in somebody else's prompt has to be noticed and copied by hand.
- The author's own instructions do not reach the agents by themselves. What an agent has to know stands
  in its prompt or in the rules of the target repository.
