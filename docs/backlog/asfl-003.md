---
status: Open
priority: Medium
component: "`src/gate.ts`, `src/build.ts`, `src/rules.ts`, `src/pull-request.ts`, `README.md`"
related: [ASFL-001, ASFL-001m]
---

# [ASFL-003] A run builds a repository whose tests start containers, with its CI as the gate

## Summary

As the owner of a repository whose tests start containers, I want a run to take the verdict of my CI, so that the script can build my items too.

## Description

This is an idea and not refined yet.

A gate that starts containers does not run in the sandbox: the socket of Docker is not there, Podman does not start inside Bubblewrap, and a dev container that asks for the socket or for `privileged` is refused. When the gate needs containers, it is red on the base and the run stops. When it skips those tests, as the gate of this repository does, it is green although they never ran.

This concerns this repository and those that test with Molecule, such as [ansible-role-openhab](https://github.com/xxthunder/ansible-role-openhab), [ansible-role-dev-stack](https://github.com/xxthunder/ansible-role-dev-stack) and [ansible-role-tailscale](https://github.com/xxthunder/ansible-role-tailscale). Until this item is built, they keep the skill `closed-loop`.

The idea: what can run in the sandbox runs there and gives the agents quick feedback. The container tests run on the CI. The script pushes the branch, opens the pull request and waits for the CI. A red CI sends its output back to the implementer, as a fix round. The run ends when the CI is green. The contract of the skill has the same rule, "CI as the gate".

## Acceptance criteria

- [ ] A repository can say that its CI is the gate, in its section `Closed loop`
- [ ] Such a run ends with exit code 0 only when the checks of the pull request are green on exactly the commit that is delivered
- [ ] A red check goes back to the implementer with its output, within the limit of two fix rounds; after that the run stops and names the check
- [ ] The evidence package says which checks ran in the sandbox and which on the CI
- [ ] The run waits for the CI outside the sandbox, and no agent gets a key of the forge

## Scope decisions

Decided by the author on 2026-12-30:

- **This limit has to go, but not now.** Until then such a repository keeps the skill `closed-loop`.
- **The CI is the way to look at.** A repository whose tests start containers has a CI that runs them.

## Technical notes

Open questions for the refinement:

- What shows that the tester's tests are red when only the CI can run them? One more wait for the CI, or no proof?
- How does a repository with the delivery `fast-forward` get a verdict before the push? The contract of the skill opens a pull request there too when the CI is the gate.
- How long does the run wait, and what does it do with a check that never ends or fails for a reason of its own?
- The alternative is a container engine inside the sandbox, such as rootless Podman or a small virtual machine for each run. It would keep the feedback local. It was not tried.
