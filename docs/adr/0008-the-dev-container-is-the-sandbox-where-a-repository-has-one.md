# ADR-0008: The dev container is the sandbox where a repository has one

**Status**: Accepted
**Date**: 2026-12-30
**Related**: [ASFL-001m](../backlog/asfl-001m.md)

## Context

Agents and the gate need the tools of the target repository. The Bubblewrap sandbox shows the system of the
author's machine without the author's home. Tools that are installed in the home are missing there. A
repository with a dev container already defines the environment its work needs.

A definition of a dev container can also reach the author's machine: it can run a command there, mount
folders and ask for more rights.

## Decision

When the target repository has a dev container, the run creates a container of its own from that definition,
and agents and gate work in it. The container is removed when the run ends. A repository without a dev
container gets the Bubblewrap sandbox.

The author's keys stay outside, as [ADR-0003](0003-agents-and-the-gate-inside-the-delivery-outside.md) says.
A definition that could show them to the container keeps the run from starting. A container that cannot be
created does so too: the run does not change over to Bubblewrap.

The official tool for dev containers reads the definition. The script does not interpret it on its own.

## Alternatives considered

- **Show the Bubblewrap sandbox more of the author's home, read-only.** An installation writes, so this
  serves only tools that are already there. The environment would still be the one of the author's machine.
- **Use the dev container the author already has.** It holds the author's own checkout and is shared by all
  sessions there. An agent could change what others are working on.
- **DevPod.** It creates a workspace of its own for each container and changes the author's SSH
  configuration by default.
- **Build the image ourselves and start it with Sandcastle.** The features, the user and the create commands
  of the definition would have to be built again here.

## Consequences

- The command that a definition runs on the author's machine is executed outside the sandbox. It comes from
  the base, before an agent has written anything. The author trusts the repository that far when starting
  the run.
- A run whose work changes the dev container still uses the old one.
- Each run installs the dependencies in full once.
- There are two kinds of sandbox, and the check that the keys are hidden has to cover both.
- The project depends on a second tool from outside, next to Sandcastle.
