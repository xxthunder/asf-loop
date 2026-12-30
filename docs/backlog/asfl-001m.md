---
status: In Progress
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

- [ ] A run in a repository with a dev container works in a container built from its definition, with its features, its user and its create commands; the first gate starts after they have run
- [ ] The container belongs to one run and is removed at its end, at a stop and when the command is interrupted; two runs and the author's own dev container do not disturb each other
- [ ] The run does not start, and names the reason, when the definition asks for extra mounts, for `privileged` or for Docker Compose, also through `runArgs` or a feature
- [ ] The run does not start, and names the reason, when the container cannot be created. It never uses Bubblewrap instead
- [ ] `initializeCommand` runs outside the container, once, as the base has it, before the first agent starts; nothing an agent writes there has an effect outside
- [ ] The Claude Code installed on the author's machine is in the container, read-only; when it does not start there, the run does not start and says so
- [ ] `npm run check-sandbox` shows for the container what it shows for Bubblewrap: no keys, no ssh agent, no push
- [ ] The token for Claude is among the variables of an agent, not among those of the gate or of the container
- [ ] Behind a proxy on the author's machine, agents and gate reach the network
- [ ] When the work changes the dev container, the section Open of the evidence package says that the run used the old one
- [ ] The gate of [asf-closed-loop-demo](https://github.com/xxthunder/asf-closed-loop-demo) is green in a run on its base. The times to create the container and for each gate stand in this item
- [ ] A repository without a dev container is built as before
- [ ] The start of a run does not check out the whole repository a second time. The space it needs in the folder for temporary files and the time to the first gate are measured before and after with a repository of at least 1 GB, and the result stands in this item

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
