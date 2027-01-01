---
status: Done (2027-01-01)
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

- [x] With Docker running as root and a container whose user is root, a start whose create command writes files and then fails leaves no container, no branch and no worktree, and names the error of the create command. The same holds when the author interrupts the create command. Tests cover both and run on the CI
- [x] When the worktree cannot be removed after a failed start, the message names the reason of the start first, and then what is left
- [x] A repository whose `.devcontainer` is a symbolic link is built in its dev container, or the run does not start and names the link; it never uses Bubblewrap. A test covers it
- [x] A variable whose name ends in `PASS` or `PWD` is missing for the definition, and the check of the sandbox looks for its value. `PWD` and `OLDPWD` of the shell are not affected
- [x] When files of root cannot be given back at the end of a run, a warning names the folders
- [x] A change on the default branch during the start is treated the same for an item that is Open and one that is In Progress, and the architecture says what happens
- [x] It is tried whether reading the definition can hang behind a proxy that does not answer, with a feature from a registry. If it can, it gets the same limit as the creation; if not, the result stands in this item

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
- Point 6, tried on 2026-12-31: reading the definition can hang. Behind a proxy that takes the connection and never answers, `read-configuration --include-merged-configuration` with the feature `ghcr.io/devcontainers/features/github-cli:1` still waited after 100 seconds, with one connection open to `ghcr.io:443`. Without a feature, or without the merged configuration, it opened no connection and ended after about 0.25 seconds. So reading has the limit of the creation: a minute of silence, three tries. The limit is off while the tool pulls an image that it cannot read at its registry, because it pulls in silence.

## Evidence

### Item

ASFL-001n: [A run with a dev container cleans up after a failed start and overlooks no definition](asfl-001n.md)

### What changes

A start that fails with a dev container leaves nothing behind, also with Docker running as root and a container whose user is root. After the container is gone, a second, short container gives the files of root to the author. It is made from the same image, has no network, and can write nothing that the first one could only read, such as the hooks and the config of git. When giving the files back fails, a warning names the folders.

The message of a failed start names its reason first. What could not be taken back follows in lines `left behind: ...`.

A `.devcontainer` that is a symbolic link or a submodule stops the start, and the message names it. Variables whose names end in `PASS` or `PWD` count as secrets, except `PWD` and `OLDPWD`.

The start looks at the default branch again as its last step, for an item In Progress as for an Open one. After a change to other items of the backlog it goes on from the new tip; after any other change it does not start. The pull of an Open item never puts back what somebody has dropped from the default branch meanwhile, and a pull that the remote has taken without an answer counts.

Reading the definition has a time limit, as the technical notes above say. The [architecture](../architecture.md) and the [README](../../README.md#dev-containers) describe all of this.

**Breaking**: a run in a repository whose `.devcontainer` is a link, or that holds a link and no definition, does not start any more. Before, it went on without that dev container.

**Side effect**: when there is something to give back, older files of other users in the worktree and the git directory become the author's too.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase, with Docker running as root | `scripts/gate`: typecheck and all tests, those in a container included | green, none skipped |
| Locally, with Docker running as root | a run on a throwaway repository whose create command writes files as root and then fails | exit code 2 with the error of the create command; no container, branch or worktree left, and nothing pushed |
| Locally | a run on the same repository with `.devcontainer` as a symbolic link | exit code 2, and the message names the link |
| Review by independent agents | one round for each of the six parts, one for the whole change, and one after each round of fixes | all important findings fixed, among them two ways in which an image could have run code with the author's rights; both are closed and have a test |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52977911940), with Docker, the tests in a container included | green, 354 tests, none skipped |
| UAT by the author on 2027-01-01, with Docker running as root | `npm run check-sandbox` for asf-closed-loop-demo | every line `ok` or `nothing to hide` |
| UAT by the author on 2027-01-01, with Docker running as root | the two runs on the throwaway repository | both did not start and named the reason; the first left no container, branch, worktree or file of root |

### Your steps

In one terminal, on a machine with Docker running as root, because the first bug shows only there. Steps 3 to 5 share the variable `$U`.

1. Get the change, so that you test the new code: `git -C ~/dev/xxthunder/asf-loop pull --ff-only`, `git -C ~/dev/xxthunder/asf-loop submodule update --init`, then `npm --prefix ~/dev/xxthunder/asf-loop ci`
2. Check the sandbox: `npm --prefix ~/dev/xxthunder/asf-loop run check-sandbox -- ~/dev/xxthunder/asf-closed-loop-demo`. Each line starts with `ok` or `nothing to hide`.

   It creates the dev container of the demo as a run does and tries to get at your keys and tokens from inside. This proves that a dev container still works after the change and still hides them.

3. Make a throwaway repository whose create command writes files and then fails. It has a local folder as its remote, one item, and a gate that is always green. This proves nothing yet; it prepares step 4:

   ```bash
   U=$(mktemp -d) && git init -q --bare -b main $U/remote.git && git clone -q $U/remote.git $U/work 2>/dev/null
   mkdir -p $U/work/docs/backlog $U/work/scripts $U/work/.devcontainer
   printf -- '---\nstatus: Open\npriority: Low\ncomponent: demo\n---\n\n# [UAT-001] Try it\n\n## Summary\n\nx\n\n## Acceptance criteria\n\n- [ ] x\n' > $U/work/docs/backlog/uat-001.md
   printf '# Backlog\n\n## Table of Contents\n\n## Notes\n\n- **ID prefix**: UAT\n' > $U/work/docs/backlog/README.md
   printf '#!/bin/sh\ntrue\n' > $U/work/scripts/gate && chmod +x $U/work/scripts/gate
   echo '{ "image": "node:24-bookworm", "onCreateCommand": "mkdir -p out && echo x > out/file && exit 7" }' > $U/work/.devcontainer/devcontainer.json
   git -C $U/work add -A && git -C $U/work commit -qm start && git -C $U/work push -q origin HEAD:main
   ```

4. Start a run with `node ~/dev/xxthunder/asf-loop/src/main.ts UAT-001 $U/work`. It ends with `not started: the dev container cannot be created: ...`. Then `ls $U` shows only `remote.git` and `work`, `git -C $U/work branch` only `main`, and `docker ps -a` no new container.

   The create command writes a file as root into the worktree and fails. Before the change nobody but root could delete that file, so branch and worktree stayed and blocked the next run. This proves that the first bug is fixed; `not started` is the success here.

5. Turn the dev container into a link and start the same run again. It ends with `not started: .devcontainer is a symbolic link ...`. Before the change the run used Bubblewrap without a word. This proves that the second bug is fixed:

   ```bash
   git -C $U/work mv .devcontainer dc && ln -s dc $U/work/.devcontainer
   git -C $U/work add -A && git -C $U/work commit -qm link && git -C $U/work push -q origin HEAD:main
   node ~/dev/xxthunder/asf-loop/src/main.ts UAT-001 $U/work
   ```

6. Close ASFL-001n when it holds

The tests cover the other changes, such as the moved default branch and the proxy that does not answer, because they are hard to provoke by hand.

### Open

None of these has an item yet; whether one is worth it is the author's decision.

- **Time limits**: the creation has none once the tool has said something, and reading has none for the rest of a try in which the tool pulls an image. A hang there lasts until the author interrupts it. No test shows that output starts the minute again, or what happens after the third silent try.
- **After a kill**: when the command is killed while the tool reads the definition behind a proxy that does not answer, that process can stay. Folders `/tmp/sandcastle-records-*` stay after a kill too.
- **No warning after an interrupt or a kill** of a run that has started, when the files of root cannot be given back then. The README says so.
- **A pull that the remote has taken** still ends as "not started" when somebody pushes on top of it at the same moment, or when the look at the remote fails. A new start works.
- **The first container** can write the config or the hooks of git when the author runs `git config` in that repository during the run, or when `.git/hooks` is a link. This comes from how Sandcastle protects these paths and was so before.
- **Images**: the tests leave images `vsc-abc-001-*` in Docker.
- **Rootless Docker and Podman** were not tried with this change.
