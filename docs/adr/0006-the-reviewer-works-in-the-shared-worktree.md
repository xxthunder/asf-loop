# ADR-0006: The reviewer works in the shared worktree, and the script resets it

**Status**: Accepted, narrowed by [ADR-0007](0007-the-gate-runs-in-the-agents-worktree.md)
**Date**: 2026-12-29
**Related**: [ASFL-001e](../backlog/asfl-001e.md)

## Context

The reviewer reads the implementer's work and may change nothing in it. It needs the whole repository and its
history, and it may run a test to answer a question. An agent can write wherever it works, so a prompt that
forbids a change does not prevent one.

## Decision

The reviewer works in the sandbox and the worktree that tester and implementer use, in a session of its own.
The script notes the implementer's commit before each review. Afterwards it puts the worktree back on the
run's branch at that commit and removes new files, also when the reviewer fails. When that does not work,
the run stops.

## Alternatives considered

- **A checkout of its own.** It would cost a large repository gigabytes, and installed dependencies would be
  missing there. It would show the reviewer nothing more than the worktree does.

## Consequences

- Nothing the reviewer changes in a tracked or a new file reaches the delivery or the implementer.
- Files that git ignores stay as the reviewer left them, and the implementer goes on working with them. To
  delete them would cost the implementer its installed dependencies. The gate does not see them, because it
  runs on a fresh checkout.
- Branches, tags and stashes the reviewer creates stay in the author's repository. They are not delivered.
- The reviewer and the implementer cannot work at the same time.
