# Architecture Decision Records

Why this repository looks the way it does. One decision per file, at `NNNN-kebab-title.md`.

## Index

| ADR | Title | Status | Date |
|-----|-------|--------|------|
| [0001](0001-a-script-drives-the-run-not-an-agent.md) | A script drives the run, not an agent | Accepted | 2026-12-29 |
| [0002](0002-a-repository-of-its-own-on-top-of-sandcastle.md) | A repository of its own, on top of Sandcastle | Accepted | 2026-12-29 |
| [0003](0003-agents-and-the-gate-inside-the-delivery-outside.md) | Agents and the gate run in the sandbox, the delivery happens outside | Accepted | 2026-12-29 |
| [0004](0004-the-target-repository-says-its-gate-and-delivery-in-fixed-lines.md) | The target repository says its gate and its delivery in fixed lines | Accepted | 2026-12-29 |
| [0005](0005-the-prompts-live-here-and-no-plugins-in-the-sandbox.md) | The prompts live in this repository, and the sandbox has no plugins | Accepted | 2026-12-29 |
| [0006](0006-the-reviewer-works-in-the-shared-worktree.md) | The reviewer works in the shared worktree, and the script resets it | Accepted, narrowed by ADR-0007 | 2026-12-29 |
| [0007](0007-the-gate-runs-in-the-agents-worktree.md) | The gate runs in the agents' worktree | Accepted | 2026-12-30 |
| [0008](0008-the-dev-container-is-the-sandbox-where-a-repository-has-one.md) | The dev container is the sandbox where a repository has one | Accepted | 2026-12-30 |
| [0009](0009-the-script-writes-the-logs-into-the-authors-checkout.md) | The script writes the logs, into the author's checkout | Accepted | 2027-01-02 |

## Notes

- **What gets an ADR**: a decision whose consequences outlive the change, where a competent engineer
  could have chosen otherwise, and whose reason the code does not show. A decision that matters only to
  one change stands in the scope decisions of its backlog item.
- **An accepted ADR stays as it is.** A changed mind is a new ADR that supersedes the old one; only the
  status line of the old one changes. Corrections that change no meaning are fine.
- **Statuses**: Proposed, Accepted, Rejected, Superseded by another ADR, or Accepted and narrowed by
  another ADR. A rejected one stays in the log.
- **Numbers** are sequential and never used again.
- **The index follows the files.** Where they differ, the files are right.
- **Links go one way**: an ADR names the backlog item it came from.
