---
status: Done (2026-12-28)
priority: Medium
component: "the command, the test setup, the gate and the CI"
---

# [ASFL-001a] A run that cannot start says why, and one that can starts from a green gate

## Summary

As the author, I want the command to refuse an item it cannot build and to start every other one from a green gate, so that a later red comes from the work and a refused run leaves nothing behind.

## Description

This is the first code of the repository. The command takes the ID of an item and its repository and goes through the steps Check, Pull and Base of the parent. The gate already runs in the Bubblewrap sandbox.

There are no agents yet: after a green base the run stops and says so, with branch and worktree in place.

Until ASFL-001f is done, the check refuses a repository whose delivery is `fast-forward`: it must not get a pull request it did not ask for.

The ticket also sets up what every later one builds on: the TypeScript project, the test setup described under Testing in the parent, `scripts/gate` and the CI.

## Acceptance criteria

- [x] The run does not start for an item that is missing, an epic, or neither Open nor In Progress; for a repository without a gate; for an unknown delivery; and when the branch or worktree of an earlier run is still there. It exits 2 and says what is missing or in the way; a test covers each case
- [x] A run that does not start leaves the item, the branches and the remote unchanged
- [x] The gate is the one the `Gate` line names, else an executable `scripts/gate`; tests cover both
- [x] The delivery is the one the `Delivery` line names, else `pull-request`; tests cover both. `fast-forward` is recognised and refused as not supported yet, with exit 2
- [x] Both lines are read from `AGENTS.md`, or from `CLAUDE.md` where there is no `AGENTS.md`, as the default branch on the remote has them
- [x] An Open item is In Progress on the remote's default branch before the gate runs; an item already In Progress is accepted and gets no further commit
- [x] A gate that is red on the base stops the run with exit 1 and the reason; branch and worktree stay
- [x] The tests run the command against a throwaway repository with a local bare remote and look only at what it leaves behind
- [x] This repository has a `scripts/gate` of its own, and its CI runs the same checks on a pull request

## Evidence

### Item

ASFL-001a: [A run that cannot start says why, and one that can starts from a green gate](asfl-001a.md)

### What changes

The repository gets its first code. `src/main.ts <item-id> <path of its repository>` checks the item, its repository's gate and delivery, and what an earlier run left behind. It then creates branch and worktree, sets an Open item to In Progress on the remote's default branch, and runs the gate in the Bubblewrap sandbox. A run that does not start exits 2 and changes nothing. After a green base the run stops with exit 1, because there are no agents yet.

`backlog.py` comes from a pinned submodule of `xxthunder-agentic-skills`. Sandcastle is pinned to 0.21.0; the parent item was written against 0.20.0.

The code landed on `develop` without a pull request, as the section `Integration` of [AGENTS.md](../../AGENTS.md) says. The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 35 tests | green |
| Locally, in the real sandbox | the command on a throwaway copy of `develop`, with this repository's own gate | green base, exit 1; a second run and an epic refused with exit 2 |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52348780765) | green |
| UAT by the author, 2026-12-28 | the commands under Your steps | holds |

The tests switch the sandbox off, so only the second row shows the gate inside it. ASFL-001g adds a repeatable check of what the sandbox hides.

### Your steps

1. The UAT on `develop`. It works on a throwaway copy, so nothing reaches GitHub:

   ```bash
   cd ~/dev/xxthunder/asf-loop && npm ci
   T=$(mktemp -d)
   git clone -q --bare . $T/remote.git && git clone -q $T/remote.git $T/asf-loop
   src/main.ts ASFL-001b $T/asf-loop   # green base, stops with exit 1
   src/main.ts ASFL-001b $T/asf-loop   # exit 2: the worktree is still there
   src/main.ts ASFL-001 $T/asf-loop    # exit 2: an epic
   ```

2. Close ASFL-001a.

Both are done.

### Open

- A branch made by hand with a lowercase item ID is not recognised as one of an earlier run. No follow-up item.
- A `Delivery` line that starts with `*` instead of `-` is ignored, and the delivery is then `pull-request`. No follow-up item.
- `fast-forward` is refused until [ASFL-001f](asfl-001f.md).
