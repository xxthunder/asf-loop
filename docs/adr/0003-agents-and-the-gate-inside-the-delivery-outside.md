# ADR-0003: Agents and the gate run in the sandbox, the delivery happens outside

**Status**: Accepted
**Date**: 2026-12-29
**Related**: [ASFL-001](../backlog/asfl-001.md), [ASFL-001b](../backlog/asfl-001b.md),
[ASFL-001k](../backlog/asfl-001k.md)

## Context

Nobody watches a run. An agent can make a mistake or follow a text it should not follow, and the gate
runs code an agent has just written. A push needs the author's keys.

An agent works in a worktree of the author's repository, so it writes to that worktree and to the git
directory behind it. A git command outside the sandbox can run programs that are named there, for
example a hook.

## Decision

Agents and the gate run in the sandbox, without the author's keys for the forge. The script delivers
from outside, where the keys are.

After the first agent has started, the script's own git works in the delivery clone: a repository of
its own that no sandbox can see. From the author's repository it only fetches the commits, which runs
no hook and no program from the configuration there.

## Alternatives considered

- **Deliver from inside the sandbox.** The keys would have to go in, and an agent's mistake could then
  publish something.
- **Run the gate outside.** It would run code an agent has just written with the author's rights.
- **Deliver from the author's repository.** What an agent planted there could run outside the sandbox,
  with the author's keys.

## Consequences

- Settings in the target repository's own git configuration, such as `core.sshCommand`, do not count
  for the delivery. The author puts what a push needs into the global configuration.
- The token for Claude has to be in the sandbox of the agents, so an agent can read it.
- The network is open in the sandbox. The author accepts this as long as every item is picked by hand.
