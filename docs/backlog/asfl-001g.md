---
status: In Progress
priority: Medium
component: "the sandbox, the README"
blocked_by: [ASFL-001b]
---

# [ASFL-001g] An agent in the real sandbox cannot reach the author's keys

## Summary

As the author, I want proof that an agent in the real sandbox cannot reach my keys, so that its mistake cannot publish anything.

## Description

The other tests switch the sandbox off, so they cannot show what it hides. This ticket adds a check that runs in the real Bubblewrap sandbox, set up exactly as the command sets it up for an agent and for the gate. It can be repeated, for example after an update of Sandcastle.

On macOS the command uses Seatbelt, which comes with the system, instead of Bubblewrap; today it does not start there. The check runs on both.

It also describes how to set up a machine for the first real run, and gives the token for Claude a fixed place. An assistant that starts a run does not have what the author exported in a terminal, so the command reads the token from a file only the author can read, `~/.config/asf-loop/token`. A token in the environment comes first.

The sandbox starts with an empty environment. On a machine behind a proxy, an agent and the gate therefore reach nothing: the UAT of [ASFL-001b](asfl-001b.md) got through only because its throwaway repository named the variables in a committed `.sandcastle/.env`. That is a property of the machine, so the command has to pass it on, not every target repository.

## Acceptance criteria

- [ ] In the real sandbox, the author's SSH keys and the credentials of the forge tools cannot be read, and the ssh agent cannot be reached
- [ ] A push from inside the sandbox to a remote that needs the author's credentials fails
- [ ] The environment inside holds the token for Claude and no other credential of the author
- [ ] Behind a proxy, an agent and the gate reach the network without anything in the target repository: the command passes on the proxy variables (`HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`, in upper and lower case) and the variables that name an extra CA certificate, such as `NODE_EXTRA_CA_CERTS`, and the certificate file can be read inside. Without a proxy nothing is added
- [ ] A proxy address that holds a user name or a password is not passed on; the run does not start, with exit 2 and the reason
- [ ] The check uses the command's own sandbox setup, not a copy of it, and is one command
- [ ] On macOS the command and the check use Seatbelt, and the criteria above hold there too, or the README names what Seatbelt does not hide
- [ ] Where neither Bubblewrap nor Seatbelt can run, native Windows included, the check fails with that reason instead of passing, and the command does not start a run
- [ ] The gate of a repository that uses `uv` runs in the sandbox
- [ ] It is known whether a gate that starts Docker containers runs in the sandbox, and what that would open; where it does not run, the README says so
- [ ] The command takes the token from the environment, else from the file. Without one the run does not start, with exit 2 and the way to get one; a file that others can read is refused. Tests cover each case
- [ ] The token appears in no message and no log the command writes
- [ ] The README says how to set up a machine, where the token goes and how to run the check

## Technical notes

- Bubblewrap gives the sandbox a fresh, empty home and lets it read the directories on `PATH`. A gate therefore downloads what it otherwise finds in a cache in the author's home; Sandcastle can mount such a cache read-only where that is too slow.
- Sandcastle says not to rely on Seatbelt to keep an agent away from the macOS Keychain. Seatbelt needs macOS 14 or later.
- Access to the Docker socket gives an agent control over the host, so opening it for a gate is a decision of the author.
- The criterion for macOS needs a run on a Mac.
