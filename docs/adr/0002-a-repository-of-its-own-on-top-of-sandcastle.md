# ADR-0002: A repository of its own, on top of Sandcastle

**Status**: Accepted
**Date**: 2026-12-29
**Related**: [ASFL-001](../backlog/asfl-001.md), [ASFL-001k](../backlog/asfl-001k.md)

## Context

The script needs agents that work one after another in the same worktree, their commits, and commands
in a sandbox with their exit code. The skill it replaces is part of a plugin, next to the scripts for
the backlog and the pull request that the script needs too.

## Decision

The script lives in a repository of its own and builds on
[Sandcastle](https://github.com/mattpocock/sandcastle), which starts the agents and provides the
sandbox. Only what Sandcastle lacks is built here: the order of a run, the gate and the delivery. The
version of Sandcastle is fixed. The scripts of the plugin come in as a submodule.

## Alternatives considered

- **Make it part of the plugin.** Every change there needs a version, a release and an update on each
  machine. Sandcastle is a TypeScript library, and the scripts of the plugin are Python.
- **Build directly on Bubblewrap.** This would mean building again what Sandcastle already has: several
  agents in one worktree, their commits, commands in the sandbox, and Seatbelt as the way to macOS.

## Consequences

- The project depends on a young library. A new version is taken on purpose, and
  `npm run check-sandbox` has to show after each one that the sandbox still hides the keys.
- What Sandcastle does not support is not possible without more work, such as a gate that needs Windows.
- A change to the scripts of the plugin arrives here only when the submodule is moved.
