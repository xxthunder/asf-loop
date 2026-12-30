---
status: Done (2026-12-30)
priority: Medium
component: "`src/sandbox.ts`, `src/check-sandbox.ts`, `src/start.ts`"
blocked_by: [ASFL-001l]
---

# [ASFL-001m] A run works in the dev container of its repository

## Summary

As the owner of a repository with a dev container, I want a run to work in that container, so that the agents and the gate find the environment my repository defines.

## Description

A repository with a `.devcontainer/devcontainer.json` says there which system, tools and dependencies its work needs. A run ignores this until now. It uses Bubblewrap, which shows the tools of the author's machine but not what lies in the author's home. The gate of [asf-closed-loop-demo](https://github.com/xxthunder/asf-closed-loop-demo) does not run there.

From now on a run creates a container of its own from that definition, on its worktree. All agents and all gates of the run work in it. Creating it runs the commands the definition names for that, such as `onCreateCommand`, and so installs the dependencies. At the end the script removes the container, also at a stop. A repository without a dev container gets the Bubblewrap sandbox as before.

A dev container that the author already has for the repository is not touched.

The start of a run gets lighter as well. To read the item and the rules, it checks out the whole repository into the folder for temporary files, which is in memory on many Linux machines. With the repository of 1.2 GB measured in [ASFL-001l](asfl-001l.md), this takes 1.2 GB there. From now on the start gets only the files it reads.

## Acceptance criteria

- [x] A run in a repository with a dev container works in a container built from its definition, with its features, its user and its create commands; the first gate starts after they have run
- [x] The container belongs to one run and is removed at its end, at a stop and when the command is interrupted; two runs and the author's own dev container do not disturb each other
- [x] The run does not start, and names the reason, when the definition asks for extra mounts, for `privileged` or for Docker Compose, also through `runArgs` or a feature
- [x] The run does not start, and names the reason, when the container cannot be created. It never uses Bubblewrap instead
- [x] `initializeCommand` runs outside the container, once, as the base has it, before the first agent starts; nothing an agent writes there has an effect outside
- [x] The Claude Code installed on the author's machine is in the container, read-only; when it does not start there, the run does not start and says so
- [x] `npm run check-sandbox` shows for the container what it shows for Bubblewrap: no keys, no ssh agent, no push
- [x] The token for Claude is among the variables of an agent, not among those of the gate or of the container
- [x] Behind a proxy on the author's machine, agents and gate reach the network
- [x] When the work changes the dev container, the section Open of the evidence package says that the run used the old one
- [x] The gate of [asf-closed-loop-demo](https://github.com/xxthunder/asf-closed-loop-demo) is green in a run on its base. The times to create the container and for each gate stand in this item
- [x] A repository without a dev container is built as before
- [x] The start of a run does not check out the whole repository a second time. The space it needs in the folder for temporary files and the time to the first gate are measured before and after with a repository of at least 1 GB, and the result stands in this item

## Scope decisions

Decided by the author on 2026-12-30:

- **The dev container is the sandbox where a repository has one.** The reasons are in [ADR-0008](../adr/0008-the-dev-container-is-the-sandbox-where-a-repository-has-one.md).
- **The official tool creates the container**: [`@devcontainers/cli`](https://github.com/devcontainers/cli), in a fixed version. The script removes the container itself, because the tool cannot.
- **`initializeCommand` is allowed; extra mounts, `privileged` and Docker Compose are not.** The first is common, and the author's own tools run it too. The others could show the container the author's keys, or need more than one container.
- **No repository has to change for a run**, and nothing is installed into its image for Claude Code.
- **The checkout at the start of a run belongs to this item**, because both change how a run starts.
- Not included: a cache for downloads between runs. The built image is used again, but the create commands run in full once in each run. If the measured time is too long, a cache becomes an item of its own.

## Technical notes

- Try first whether `@devcontainers/cli` works with rootless Podman, a git worktree and `--docker-path`. This was not tried before the story was written.
- The git directory of a worktree lies outside of it, so the container needs it as a further mount.
- Sandcastle has providers for Podman and Docker, but they start a container from an image and do not read a `devcontainer.json`. Its interface `createBindMountSandboxProvider` takes a provider of our own.
- A proxy that listens on `localhost` can be reached only from the network of the author's machine. The Bubblewrap sandbox shares that network already.
- Claude Code 2.1.352 from the author's machine started in the image of asf-closed-loop-demo on 2026-12-30, asked only for its version. An image with another processor type or without glibc, such as Alpine, probably cannot start it.

## Evidence

### Item

ASFL-001m: [A run works in the dev container of its repository](asfl-001m.md)

### What changes

In a repository with a dev container, a run creates a container of its own from that definition. All agents and all gates of the run work in it. The container starts with the features, the user and the create commands of the definition, and is removed at the end, at a stop and after an interrupt. A repository without a dev container gets the Bubblewrap sandbox as before.

The official tool `@devcontainers/cli` creates the container. A small process next to the run removes it, also when the run is killed. The [architecture](../architecture.md) shows how the parts work together, and the [README](../../README.md#dev-containers) names what a run refuses and what a dev container protects less well than Bubblewrap.

A run also refuses what would show the container more of the machine in another way than the item names: a build context or a workspace outside the repository, devices, the processes of the machine, and capabilities such as `SYS_ADMIN`.

The start gets only the files it reads. Two runs can start at the same time: when another run has pushed the pull of its item meanwhile, the start makes its own pull again on top.

`npm run check-sandbox -- <repository>` checks the sandbox that a run of this repository gets.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 320 tests | green, none skipped, in about 7.5 minutes. Before this change it took about 4 |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52803027820), with Docker, the tests in a container included | green, 320 tests, none skipped, in 5 minutes |
| Locally, on copies with a fault built in | the tests of this change against 19 faults, such as a container that is not removed | each fault turns at least one test red |
| Locally, with rootless Podman | `npm run check-sandbox` for asf-closed-loop-demo, and without a repository for Bubblewrap | no key, no ssh agent, no push and no token in either |
| Locally, with rootless Podman | one run on a copy of asf-closed-loop-demo, with stand-ins for the agents | the gate is green on the base. No container was left |
| Locally, with rootless Podman and Claude | one run on a throwaway repository with a small dev container of its own | one review round, the last gate green. No container was left |
| UAT, with Docker running as root | `npm run check-sandbox` for asf-closed-loop-demo | exit code 0: no key, no ssh agent, no push and no token |
| UAT, with Docker running as root and Claude | a run on DEMO-012 of asf-closed-loop-demo | [pull request 14](https://github.com/xxthunder/asf-closed-loop-demo/pull/14) after 19 minutes, one review without findings, the last gate green. The container was gone, the author's own ones were as before, and the token is in no log |
| Review by an independent agent | one round over the whole change | 5 important and 13 minor findings: 15 fixed, 3 minor ones left as they are. The fixes had no second review |

A gate before the last one was red: one test hung while its container was created. The tool downloads a list from containers.dev without a time limit, and a proxy that does not answer makes it wait for ever. This is reproduced and has a test; whether it was the cause in that gate cannot be shown any more. A start now begins again when the tool says nothing for a minute.

The two runs ended with a refused pull request, as expected with a folder as the remote.

The change was built by hand in one session, not by the closed loop: one agent wrote tests and code, the tests first.

The tests in a container need Docker or Podman. Without either they are skipped with the reason, and then nothing in this list checks the dev container.

### Measurements

One run each on 2026-12-30, on one machine with rootless Podman. The agents in the first two tables are stand-ins that take no time.

A run on the base of asf-closed-loop-demo. The image of the dev container was already there; its create commands ran in full:

| | Time |
| --- | --- |
| Create the container, with its create commands | 122 s |
| First gate, on the base | 79 s, green |
| Gate after the tester | 55 s, red as it should be |
| Last gate | 55 s, green |

The start with a repository of 1.2 GB in 12,000 files that do not compress, and as much history, without a dev container:

| | Before | After |
| --- | --- | --- |
| Most space used in the folder for temporary files | 1.23 GB | less than 0.01 GB |
| From the start of the run to the first gate | 16.4 s | 13.6 s |

In the run with Claude the small dev container took 55 s to create, its image included.

In the UAT, on another machine and with Docker, the dev container of asf-closed-loop-demo took 198 s to create, its image already there. Two containers created at the same time before that took 27 and 37 minutes, because each downloads the tools of the repository in full and the network was slow.

### Your steps

1. Get the change: `git -C ~/dev/xxthunder/asf-loop pull --ff-only`, `git -C ~/dev/xxthunder/asf-loop submodule update --init`, then `npm --prefix ~/dev/xxthunder/asf-loop ci`
2. Check the sandbox: `npm --prefix ~/dev/xxthunder/asf-loop run check-sandbox -- ~/dev/xxthunder/asf-closed-loop-demo`. Each line starts with `ok` or `nothing to hide`
3. Start a run on an open item of asf-closed-loop-demo: `node ~/dev/xxthunder/asf-loop/src/main.ts <ITEM-ID> ~/dev/xxthunder/asf-closed-loop-demo`. This pushes the pull of the item and opens a pull request there
4. While it runs, `podman ps` or `docker ps` shows one more container. After it, that container is gone, and your own one is as before
5. Close ASFL-001m when it holds

### Open

- Only the beginning of the creation has a time limit. A build or a create command that hangs holds up the run until the author interrupts it.
- With Docker running as root and a container whose user is root, a start that fails in a create command leaves branch and worktree behind. Found by a review and reproduced during the UAT; [ASFL-001n](asfl-001n.md) fixes it, with the other findings of that review.
- A process that hides from the script can go on after its agent has ended, until the container is removed. The README names it.
- With `overrideCommand: false`, a start command that has the option `-p` can be changed by the script that stands in for Docker. `-itp` in `runArgs` makes a second run at the same time fail, because the port is in use. Both are rare.
