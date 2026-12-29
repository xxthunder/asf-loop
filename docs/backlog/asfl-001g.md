---
status: Done (2026-12-29)
priority: Medium
component: "the sandbox, the README"
blocked_by: [ASFL-001b]
---

# [ASFL-001g] An agent in the real sandbox cannot reach the author's keys

## Summary

As the author, I want proof that an agent in the real sandbox cannot reach my keys, so that its mistake cannot publish anything.

## Description

The other tests switch the sandbox off, so they cannot show what it hides. This ticket adds a check that runs in the real Bubblewrap sandbox, set up exactly as the command sets it up for an agent and for the gate. It can be repeated, for example after an update of Sandcastle.

It also describes how to set up a machine for the first real run, and gives the token for Claude a fixed place. An assistant that starts a run does not have what the author exported in a terminal, so the command reads the token from a file only the author can read, `~/.config/asf-loop/token`. A token in the environment comes first.

The sandbox starts with an empty environment. On a machine behind a proxy, an agent and the gate therefore reach nothing: the UAT of [ASFL-001b](asfl-001b.md) got through only because its throwaway repository named the variables in a committed `.sandcastle/.env`. That is a property of the machine, so the command has to pass it on, not every target repository.

## Acceptance criteria

- [x] In the real sandbox, the author's SSH keys and the credentials of the forge tools cannot be read, and the ssh agent cannot be reached
- [x] A push from inside the sandbox to a remote that needs the author's credentials fails
- [x] The environment inside holds the token for Claude and no other credential of the author
- [x] Behind a proxy, an agent and the gate reach the network without anything in the target repository: the command passes on the proxy variables (`HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`, in upper and lower case) and the variables that name an extra CA certificate, such as `NODE_EXTRA_CA_CERTS`, and the certificate file can be read inside. Without a proxy nothing is added
- [x] A proxy address that holds a user name or a password is not passed on; the run does not start, with exit 2 and the reason
- [x] The check uses the command's own sandbox setup, not a copy of it, and is one command
- [x] Where Bubblewrap cannot run, macOS and native Windows included, the check fails with that reason instead of passing, and the command does not start a run
- [x] The gate of a repository that uses `uv` runs in the sandbox
- [x] It is known whether a gate that starts Docker containers runs in the sandbox, and what that would open; where it does not run, the README says so
- [x] The command takes the token from the environment, else from the file. Without one the run does not start, with exit 2 and the way to get one; a file that others can read is refused. Tests cover each case
- [x] The token appears in no message and no log the command writes
- [x] The README says how to set up a machine, where the token goes and how to run the check

## Scope decisions

Decided by the author on 2026-12-29:

- **macOS is an item of its own**, [ASFL-001j](asfl-001j.md). It needs a run on a Mac, and the first real item does not have to wait for that.

Decided while building, and confirmed by the author with the UAT on 2026-12-29:

- **A CA certificate is passed on without a proxy too.** "Without a proxy nothing is added" is read as: a variable that is not set outside is not set inside. A network can inspect TLS without a proxy variable, and the certificate is needed there as well.
- **An `origin` that holds a password stops the start.** The sandbox shows the `.git/config` of the target repository, so with such an address a push from inside could sign in. The run is refused as with a password in the proxy address. A user name alone is allowed, because it is common in clone addresses; a token used as a user name is therefore not noticed.

Decided by the author after the UAT on 2026-12-29:

- **The CI fails without Bubblewrap.** It skipped the tests in the real sandbox without a failure there, so a green CI would have said nothing about the sandbox. On the author's machine the skip stays.

## Technical notes

- Bubblewrap gives the sandbox a fresh, empty home and lets it read the directories on `PATH`. A gate therefore downloads what it otherwise finds in a cache in the author's home; Sandcastle can mount such a cache read-only where that is too slow.
- Access to the Docker socket gives an agent control over the host, so opening it for a gate is a decision of the author.

## Evidence

### Item

ASFL-001g: [An agent in the real sandbox cannot reach the author's keys](asfl-001g.md)

### What changes

`npm run check-sandbox` shows that the real sandbox hides the author's keys. It sets the sandbox up with the command's own functions and tries, once as the gate and once as an agent, to read the key files, to reach the ssh agent, to push, and to find a variable that does not belong there. It says `ok` only with proof: a push, for example, has to succeed outside, and inside the remote has to ask for a key.

The command reads the token for Claude from the environment, else from `~/.config/asf-loop/token`, and masks it in its messages and logs. It passes the proxy and CA variables of the machine on into the sandbox, together with the certificate files. The [README](../../README.md) says how to set up a machine and what the check shows.

**Breaking:** a run no longer starts without a token, with a password in a proxy address, or with a password in an address of `origin`.

Where Bubblewrap cannot run, the tests in the real sandbox are skipped, but fail on a CI.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 126 tests, 20 of them in the real sandbox | green, none skipped |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52519407393), the tests in the real sandbox included | green, none skipped |
| Locally, in the real sandbox | the command, behind a proxy, on a repository whose gate runs `uv run --with pyyaml` and that holds no `.sandcastle/.env` | uv loads the package and runs |
| Locally, in the real sandbox | `podman info`, and `docker run` through a wrapper that calls rootless Podman | both fail: Podman does not start there, and no socket of Docker or Podman is there |
| Locally, in the real sandbox | `npm run check-sandbox` with stand-ins for the keys and a local remote | exit 0 |
| Locally, with a `bwrap` that cannot run | `CI=true node --test` on `tests/network.test.ts` and `tests/sandbox.test.ts` | red: 8 tests fail, none skipped. Before the change: green, 20 skipped |
| UAT by the author, on 2026-12-29 | `npm run check-sandbox` with the real keys and the real `origin` over https | no `FAILED`; the keys that exist, the ssh agent, the push and the environment are `ok` |
| UAT by the author, on 2026-12-29 | a run behind a proxy on a throwaway repository, with the token from the file and without a `.sandcastle/.env` | red after the tester, green after the implementer, then `stopped: the pull request was refused`, as expected with a folder as the remote |

The CI runs the tests in the real sandbox, because GitHub's image for the runner brings Bubblewrap. No automated test covers that they fail without it; the run with a `bwrap` that cannot run shows it.

### Your steps

None. The UAT holds, and the item is closed.

### Open

- Docker itself was not tried, because the machine has only Podman. That a gate with Docker does not run follows from the missing socket. No follow-up item.
- A push over ssh was not tried, because `origin` was an https address in the UAT. No follow-up item.
- A token that an agent writes into a file it commits is not searched for, so a delivery could publish it. No follow-up item.
- A command that is killed leaves the log of the running agent unmasked. The log stays on the author's machine. No follow-up item.
- Nothing checks the rest of the target's `.git/config`, which the sandbox shows, nor keys in other places. The README names them. No follow-up item.
- `SSL_CERT_DIR` with several folders is refused, and a link in that folder to a place the sandbox does not show cannot be read inside. No follow-up item.
- That the command does not start on macOS and native Windows is read from Sandcastle's code, not tried. The run on a Mac is [ASFL-001j](asfl-001j.md).
- The repository has no rubric of its own; the review used the general one of the Agentic Software Forge.
