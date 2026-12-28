---
status: Open
priority: Medium
component: "the sandbox, the README"
blocked_by: [ASFL-001b]
---

# [ASFL-001g] An agent in the real sandbox cannot reach the author's keys

## Summary

As the author, I want proof that an agent in the real sandbox cannot reach my keys, so that its mistake cannot publish anything.

## Description

The other tests switch the sandbox off, so they cannot show what it hides. This ticket adds a check that runs in the real Bubblewrap sandbox, set up exactly as the command sets it up for an agent and for the gate. It can be repeated, for example after an update of Sandcastle.

It also describes how to set up a machine for the first real run, the token for Claude included.

## Acceptance criteria

- [ ] In the real sandbox, the author's SSH keys and the credentials of the forge tools cannot be read, and the ssh agent cannot be reached
- [ ] A push from inside the sandbox to a remote that needs the author's credentials fails
- [ ] The environment inside holds the token for Claude and no other credential of the author
- [ ] The check uses the command's own sandbox setup, not a copy of it, and is one command
- [ ] Where Bubblewrap cannot run, the check fails with that reason instead of passing, and the command does not start a run
- [ ] The gate of a repository that uses `uv` runs in the sandbox
- [ ] The README says how to set up a machine, where the token goes and how to run the check

## Technical notes

- Bubblewrap gives the sandbox a fresh, empty home and lets it read the directories on `PATH`. A gate therefore downloads what it otherwise finds in a cache in the author's home; Sandcastle can mount such a cache read-only where that is too slow.
