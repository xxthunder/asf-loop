---
status: In Progress
priority: Medium
component: "`src/`, `README.md`, `docs/architecture.md`"
related: [ASFL-001h, ASFL-001p]
---

# [ASFL-001o] A run can be followed step by step, and each step has its log

## Summary

As the author, I want to see what a run does while it does it, and to find the log of each step afterwards, so that I can analyse runs and show the loop in a demo.

## Description

The first run on DEMO-002, described in [ASFL-001](asfl-001.md#the-run-on-demo-002), showed what is missing:

- **The order of the steps is not visible.** The terminal names an agent when it starts, and says nothing about a gate or the delivery.
- **Five of the ten steps left no log**: the creation of the container, the three gates and the delivery. The output of a gate stands only in the review log, and only when it was red and went back to the implementer.
- **The logs are hard to follow.** Each agent writes a file of its own, which `tail` finds only when it starts after the agent.
- **Nothing says which file belongs to which step**, or where to begin reading.

### The steps of a run and their logs

Each step that runs writes one file, and the number gives the order. This is the DEMO-002 run with the new names:

| Step | What it does | Log |
| --- | --- | --- |
| 1 | Create the sandbox, here the dev container | `01-sandbox.log` |
| 2 | Gate on the base: has to be green | `02-gate-base.log` |
| 3 | The tester writes the failing tests | `03-tester.log` |
| 4 | Gate on the tests: has to be red | `04-gate-tests.log` |
| 5 | The implementer makes them pass | `05-implementer.log` |
| 6 | The reviewer reads the change | `06-reviewer.log` |
| 7 | Review round 1: the implementer fixes the findings | `07-implementer-review-1.log` |
| 8 | Review round 1: the reviewer reads the result | `08-reviewer-review-1.log` |
| 9 | Last gate: has to be green | `09-gate-final.log` |
| 10 | Delivery: push the branch, open the pull request | `10-delivery.log` |

Steps 7 and 8 come only with findings, for at most two rounds. A red last gate adds the implementer's fix and a gate for each fix round, for at most two. `review.md`, today `review-log.md`, tells the findings, how they were resolved and the verdicts.

## Acceptance criteria

- [ ] Each step of a run writes a log file of its own, whose name begins with the number of the step and says which step it is. Tests cover a run without findings, one with a review round and one with a fix round
- [ ] The log of a gate holds the command, its whole output and its exit code; the log of the sandbox holds the output of its creation; the log of the delivery says what was pushed and opened. No log contains a token
- [ ] A step that fails keeps its log, also when the run does not start, and the message names the file
- [ ] All logs and `review.md` of a run are in `.asf-loop/<item-id>/<time>/` in the work tree of the author's own checkout. Git ignores it without a change to the files of the target repository, and no step of the run deletes or delivers it
- [ ] No sandbox shows the directory, so an agent can neither read nor change a log
- [ ] The terminal shows a line when a step begins and when it ends, with its number, its result and its time
- [ ] One command follows a whole run, steps that begin later included
- [ ] The README says which steps a run has, which log each of them writes, where the logs are and how to follow a run

## Scope decisions

Decided by the author on 2027-01-02:

- **Every step has a log file.**
- **The order of the steps is documented.** The README does it here; [ASFL-001p](asfl-001p.md) makes it a page of the site.
- **All logs and the review log are in a dedicated directory, which git ignores**, in the work tree of the author's own checkout. The worktree of the run is not the place: it is deleted before the next run of the item and after a failed start, and the agents can change everything in it.
- **The documentation with its requirements is a story of its own**, [ASFL-001p](asfl-001p.md). The logs are useful for a demo without it.

Made by the agent that built this item on 2027-01-02, for the author to confirm:

- **"No log contains a token" means the token for Claude**, the only one the command handles. It is masked in every log. What an agent, a gate or a command of the dev container prints can hold other keys that nobody can recognize for sure, and the README says so.

## Technical notes

- **Ignoring without touching the repository**: a `.gitignore` with `*` inside `.asf-loop/` makes git ignore the directory and that file itself.
- **The delivery clone is in the folder of the run today**, `<repository>.worktrees/<item-id>.runs/<time>/clone`, and after a refused delivery so is what is left to deliver. No sandbox may see the clone.
- [ASFL-001h](asfl-001h.md) adds steps for each task of a story. Whichever of the two comes second gives these steps their logs.

## Evidence

### Item

ASFL-001o: [A run can be followed step by step, and each step has its log](asfl-001o.md)

### What changes

Each step of a run has a number, a line on the terminal when it begins and when it ends, and a log of its own. All logs and the review log, now `review.md`, are in `.asf-loop/<item-id>/<time>/` in the author's own checkout, where git ignores them. Every line has its time, in UTC.

Before the first step the run shows a line `follow: tail ...`. That command, in a second terminal, prints the whole run as it comes and ends with it. It reads `run.log`, which holds the lines of all steps.

The log of the sandbox has the output from creating the dev container. Once the sandbox is open, the run asks inside whether the logs can be seen. If they can, or if there is no answer, the run does not start. When the script undoes a change of the implementer, the log of that step says so.

An interrupt while the start goes on after Bubblewrap is open now takes the start back. Before, the branch and the worktree stayed, and the next run of the item was refused.

The [README](../../README.md#usage) describes the steps, the logs and how to follow a run; [ADR-0009](../adr/0009-the-script-writes-the-logs-into-the-authors-checkout.md) says why the script writes the logs itself and where they are.

**Breaking**: the folder `<repository>.worktrees/<item-id>.runs` and the name `review-log.md` are gone. A run does not start when the checkout, or a folder above it, is on `PATH`, or when the checkout is inside its own git directory, because Bubblewrap would show the logs then.

The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase, with Docker running as root | `scripts/gate`: typecheck and all tests, those in a container included | green, none skipped |
| Locally, with Bubblewrap and the real Claude | two runs on throwaway repositories, one without findings and one with a review round | 8 and 10 logs with the names of the table above; after the first run, `follow` printed all lines of the logs in their order and ended; both stop at the delivery, because these repositories are not on GitHub |
| Locally, with Docker running as root | a run on a throwaway repository with a create command that fails | exit code 2, the message names `01-sandbox.log`, and the output of the command is in it |
| Review by independent agents | one round for each of the three parts, one for the whole change, and one after each round of fixes | all important findings fixed, except the one on tokens, which is a scope decision now |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/53322226438), with Docker, the tests in a container included | green, 392 tests, none skipped |

The tests follow a run while it works, from its first moment and from the middle.

### Your steps

On a machine with Docker and Bubblewrap. Steps 2 to 5 share the variable `$U`, so use one terminal for them, and a second one only to follow.

1. Get the change, so that you test the new code: `git -C ~/dev/xxthunder/asf-loop pull --ff-only`, `git -C ~/dev/xxthunder/asf-loop submodule update --init`, then `npm --prefix ~/dev/xxthunder/asf-loop ci`
2. Make a throwaway repository with one small item, a gate, and a dev container whose create command fails. Its remote is a local folder. This proves nothing yet; it prepares the next steps:

   ```bash
   U=$(mktemp -d) && git init -q --bare -b main $U/remote.git && git clone -q $U/remote.git $U/work 2>/dev/null
   mkdir -p $U/work/docs/backlog $U/work/scripts $U/work/tests $U/work/.devcontainer
   printf -- '---\nstatus: Open\npriority: Low\ncomponent: greet.sh\n---\n\n# [UAT-001] Greet a person by name\n\n## Summary\n\nAs a user, I want to be greeted by name.\n\n## Acceptance criteria\n\n- [ ] `sh greet.sh Ada` prints `Hello, Ada!`\n- [ ] `sh greet.sh` prints `Hello!`\n' > $U/work/docs/backlog/uat-001.md
   printf '# Backlog\n\n## Table of Contents\n\n## Notes\n\n- **ID prefix**: UAT\n' > $U/work/docs/backlog/README.md
   printf '# Agents\n\nTests are the files tests/*.sh. scripts/gate runs them all.\n' > $U/work/AGENTS.md
   printf 'echo "Hello!"\n' > $U/work/greet.sh
   printf '[ "$(sh greet.sh)" = "Hello!" ]\n' > $U/work/tests/plain.sh
   printf '#!/bin/sh\nfor t in tests/*.sh; do echo "$t"; sh "$t" || exit 1; done\n' > $U/work/scripts/gate && chmod +x $U/work/scripts/gate
   echo '{ "image": "node:24-bookworm", "onCreateCommand": "echo preparing && exit 7" }' > $U/work/.devcontainer/devcontainer.json
   git -C $U/work add -A && git -C $U/work commit -qm start && git -C $U/work push -q origin HEAD:main
   ```

3. Start a run that cannot start: `node ~/dev/xxthunder/asf-loop/src/main.ts UAT-001 $U/work`. It ends with `not started: the dev container cannot be created: ...` and a line `log: ...`. Open that file with `less`: the word `preparing` is what the create command printed.

   This proves that a step that fails keeps its log and that the message names it, and that the log of the sandbox has the output of its creation. `not started` is the success here.

4. Take the dev container out and start the run again. It takes about a minute and uses a little of your Claude subscription:

   ```bash
   git -C $U/work rm -rq .devcontainer && git -C $U/work commit -qm "no dev container" && git -C $U/work push -q origin HEAD:main
   node ~/dev/xxthunder/asf-loop/src/main.ts UAT-001 $U/work
   ```

   As soon as the line `follow: ...` is there, copy the command after it into the second terminal. There you see what the agents say and what the gates print, step after step, and the command ends with the run. In the first terminal each step has a line when it begins and when it ends. This proves that a run can be followed with one command, later steps included.

   The run ends with `stopped: the pull request was refused: ...`. That is expected, because the remote is only a folder.

5. Look at what stays: `ls $U/work/.asf-loop/uat-001/*` shows one folder for each of the two runs, with a numbered log for each step, `run.log` and, for the second run, `review.md`. `git -C $U/work status` names none of it. This proves that the logs are kept and that git ignores them. `body.md` and `clone` are there only because the pull request was refused.
6. Confirm or reject the scope decision on tokens above
7. Close ASFL-001o when it holds

### Open

None of these has an item yet; whether one is worth it is the author's decision.

- **Other keys in a log**: only the token for Claude is masked. A token that stands as the user name in the address of `origin`, or that a command of the dev container prints, can be in a log. The run could refuse such an address, as it does with a password.
- **An interrupt while git pushes** ends the delivery as `failed` instead of `interrupted`; the message names the signal.
- **Logs are never deleted**, and every line is on the disk twice, in the log of its step and in `run.log`.
- **Podman** was not tried with this change.
