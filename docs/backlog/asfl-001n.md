---
status: In Progress
priority: Medium
component: "`src/dev-container.ts`, `src/definition.ts`, `src/secrets.ts`, `src/start.ts`"
related: [ASFL-001m]
---

# [ASFL-001n] A run with a dev container cleans up after a failed start and overlooks no definition

## Summary

As the author, I want a run that does not start to leave nothing behind, and a dev container never to be overlooked, so that I can rely on what the README says about dev containers.

## Description

A review of [ASFL-001m](asfl-001m.md) on 2026-12-30, after its code had reached `develop`, found two bugs and four minor points. All six come from reading the code. The first one was reproduced on the same day, the others were not yet.

### Bugs

1. **A failed start can leave a worktree the author cannot delete.** This needs Docker running as root and a dev container whose user is root, which is the default of many images. What the create commands write into the worktree then belongs to root. The step that gives it back to the author is prepared only after the container has been created. When a create command fails, or the author interrupts it, that step is missing. Removing the worktree fails, its error hides the real reason, and branch and worktree stay although exit code 2 promises that nothing changed. The next run of the item refuses to start because of them.
2. **A `.devcontainer` folder that is a symbolic link is overlooked.** The search for the definition goes through the paths git lists, and git lists only the link. The run then uses Bubblewrap without a word. [ASFL-001m](asfl-001m.md) rules that out, and `npm run check-sandbox` makes the same choice, so it does not show the mistake.

### Minor points

3. **Variables such as `DB_PASS`, `SSHPASS` or `MYSQL_PWD` do not count as secrets.** A definition can take them over with `${localEnv:...}`, and the check of the sandbox still says `ok`.
4. **Nobody learns that giving the files back has failed.** At the end of a run its result is ignored, for example when the container has already stopped. The author finds files of root only when a later git command fails.
5. **An item that is already In Progress starts from an old base unnoticed.** The start compares the default branch with the remote only when it pushes the pull of the item. The [architecture](../architecture.md) says that a run does not start after another change on the default branch.
6. **Reading the definition has no time limit.** Only the creation of the container begins again when the tool says nothing for a minute. The two calls before it, which read the definition, can wait for ever when a proxy accepts a connection and does not answer.

## Acceptance criteria

- [ ] With Docker running as root and a container whose user is root, a start whose create command writes files and then fails leaves no container, no branch and no worktree, and names the error of the create command. The same holds when the author interrupts the create command. Tests cover both and run on the CI
- [ ] When the worktree cannot be removed after a failed start, the message names the reason of the start first, and then what is left
- [ ] A repository whose `.devcontainer` is a symbolic link is built in its dev container, or the run does not start and names the link; it never uses Bubblewrap. A test covers it
- [ ] A variable whose name ends in `PASS` or `PWD` is missing for the definition, and the check of the sandbox looks for its value. `PWD` and `OLDPWD` of the shell are not affected
- [ ] When files of root cannot be given back at the end of a run, a warning names the folders
- [ ] A change on the default branch during the start is treated the same for an item that is Open and one that is In Progress, and the architecture says what happens
- [ ] It is tried whether reading the definition can hang behind a proxy that does not answer, with a feature from a registry. If it can, it gets the same limit as the creation; if not, the result stands in this item

## Scope decisions

Decided by the author on 2026-12-31:

- **A `.devcontainer` that is a symbolic link stops the start**, and the message names the link. The run does not follow it: that is simpler, and a link that leads out of the repository would have to be refused anyway.
- **An item that is In Progress follows the rule of an Open one** when the default branch moves during the start. Changes to other items of the backlog do not matter. After any other change the run does not start and says to start it again. What moves later in the run is not part of this item.

## Technical notes

- Bug 1: `openDevContainer` in `src/dev-container.ts` calls `handBackFiles` after `createContainer` and after the check for git. The remover finds the container by its label, so it could give the files back itself before each removal. `removeWork` in `src/start.ts` throws inside the `catch` and so replaces the first error.
- Bug 1, reproduced with Docker running as root: the image `node:24-bookworm` without a user of its own, and an `onCreateCommand` that creates a folder and ends with exit code 7. The run ended with exit code 2 and the message `not started: error: failed to delete '<worktree>': Permission denied`. The container was gone. The branch and the worktree stayed, with the folder of root in it, and git no longer listed the worktree.
- Bug 1 did not show before because the trials by hand used rootless Podman, and the tests for a failed or interrupted creation use the user `node`.
- Bug 2: `findDefinition` in `src/definition.ts` gets the list from `PartialCheckout.list`. `PartialCheckout.bring` already follows links for the rule files.
- Point 3: the pattern `SECRET` in `src/secrets.ts` is used for the definition and for the check.
- Point 5: `start` in `src/start.ts` calls `pushPull` only when the base is not the tip it read.
