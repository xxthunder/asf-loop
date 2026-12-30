# ADR-0007: The gate runs in the agents' worktree

**Status**: Accepted
**Date**: 2026-12-30
**Related**: [ASFL-001l](../backlog/asfl-001l.md)
**Narrows**: [ADR-0006](0006-the-reviewer-works-in-the-shared-worktree.md), for its consequence that the gate does not see the files git ignores

## Context

A run has several gates. In many repositories the gate can only work after the dependencies are installed
and everything is built, and both write into the checkout. A gate on a fresh checkout does all of this
again each time, and a large repository is copied each time.

A fresh checkout has one advantage: it holds only what is committed. A file that git ignores, or a package
that an agent installed by hand, cannot make the gate green there.

## Decision

The gate runs in the worktree and the sandbox the agents use. Before each gate the script puts the worktree
on the commit to judge and removes new files. Files git ignores stay. The dependencies are therefore
installed once in a run, and builds are incremental.

The push still comes from the delivery clone, which no sandbox sees.

## Alternatives considered

- **A fresh checkout for each gate.** It finds what is missing in the commit, but each gate installs and
  builds from the start and copies the repository.
- **One checkout for all gates of a run, apart from the agents.** It keeps most of that advantage. But the
  dependencies are installed twice in a run, and a large repository lies on the disk once more.
- **A line in the target repository that names its installation command.** The script could then run it once
  on its own. But existing repositories would have to change because of the loop, and a repeated installation
  is quick where the tools work incrementally.

## Consequences

- The gate can be green although the delivered commit lacks an ignored file or an undeclared package. A CI
  that starts from an empty checkout finds this. A repository without a CI has no such check.
- The gate sees the ignored files that the agents left, also those of the reviewer.
- What a gate changes has to be taken back before the next agent works, or it would become a part of the
  work.
- The gate relies on incremental installation and builds. In a repository where these are not reliable, a
  gate can be wrong in both directions.
