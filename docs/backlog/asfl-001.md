---
status: In Progress
priority: Medium
component: "the whole repository"
---

# [ASFL-001] One command builds a refined item, ends on the gate and delivers it the way its repository says

## Summary

As the author of a refined backlog item, I want one command that has the item built, reviewed and checked in a sandbox and then delivers it the way its repository says, so that I can walk away and come back to a result the repository's gate has confirmed.

## Description

Today the closed loop is a skill: prose that an agent reads and follows. The agent decides at every step what comes next, whether a rule applies and when it is done. Nothing but the text keeps it to the order, and it runs on the author's machine with the author's keys.

This item moves the loop into a script on top of [Sandcastle](https://github.com/mattpocock/sandcastle). The script decides the order and the end. Agents do the work inside a sandbox, each with a prompt of its own. The rules of the loop stay; code enforces them instead of prose. It takes the place of the skill `closed-loop` in [xxthunder-agentic-skills](https://github.com/xxthunder/xxthunder-agentic-skills) for every repository whose gate runs on Linux or WSL2. A repository whose gate needs Windows itself keeps the skill.

### The run

The command gets the ID of a story and the repository it belongs to. Three words matter here:

- An **epic** is too big for one run. It consists of stories and is never built itself.
- A **story** is built and delivered as a whole by one run, and accepted by the author with one UAT.
- A **task** is a step inside a story, with tests of its own. It is not an item and is not delivered alone. The chapter `## Tasks` of the story lists them in the order they are built; a story without that chapter is one task.

The run of a story is the **story loop**. Inside it, each task goes through the **task loop**.

1. **Check**: the item exists and is Open or In Progress, it is not an epic, the repository names its gate, and there is a token for Claude. Otherwise the run does not start and changes nothing.
2. **Pull**: an Open item is set to In Progress, committed and pushed to the default branch.
3. **Base**: a new branch and worktree from the default branch, and the sandbox for the whole run: a container from the repository's dev container, or Bubblewrap where it has none. The gate runs once in it and must be green, so that a later red comes from the work. What is installed by then stays for every agent and every later gate.
4. **Task loop**, for each task in its order:
   1. **Tests**: the tester writes the failing tests of the task, without an implementation in sight. The task gate must now be red.
   2. **Code**: the implementer makes the tests pass. The script then undoes every change it made to the tester's files, the gate script and the CI files. The task gate must be green; red sends its output back to the implementer, for at most two fix rounds.
   3. **Review**: the reviewer reads the change of this task. The implementer fixes the findings, in at most two rounds.
5. **Final review**: a reviewer reads the whole change against the story, the repository's rules and its rubric, with at most two rounds of fixes. Findings still open after that go into the evidence package.
6. **Gate**: the script runs the full gate in the sandbox and reads its exit code. Red sends the output back to the implementer, for at most two fix rounds.
7. **Deliver**: the script folds the work into one commit, code and tests together, and delivers it with the evidence package.

### What the repository says

The script reads these lines from the target repository's `AGENTS.md`, or its `CLAUDE.md` where it has no `AGENTS.md`, as the default branch has them:

| Section | Line | Without it |
| --- | --- | --- |
| `Closed loop` | ``- **Gate**: `<command>` `` | an executable `scripts/gate`; without that, the run does not start |
| `Closed loop` | ``- **Task gate**: `<command>` `` | the gate |
| `Closed loop` | ``- **Rubric**: `<file>` `` | `docs/rubric.md`; without that, `CONTRIBUTING.md`; without either, only the general rubric counts |
| `Integration` | ``- **Delivery**: `pull-request` `` or `` `fast-forward` `` | `pull-request` |

The value is the first text in backticks after the colon; an explanation may follow it. A value the script does not know keeps the run from starting. No agent interprets the prose around these lines.

### The two gates

The **gate** runs on the base and on exactly what is delivered; only that last run decides. The **task gate** is feedback on the way. A repository names one when its gate is too slow for every task, for example to leave out its integration tests.

When the task gate stays green after the tester, the full gate runs too. If that is red, the new test is one the task gate does not run, and the full gate counts for the rest of this task. If it is green as well, the test shows nothing new, and the run stops.

### Delivery

- **`pull-request`**: push the branch and open the pull request. Its body is the evidence package.
- **`fast-forward`**: fetch, and rebase onto the default branch. Add the evidence package to the item as its last section `Evidence`; it names the gate as green, because nothing else is pushed. Run the gate once, on exactly this commit. On green, push to the default branch, without force; the branch itself is not pushed. When the default branch has moved in the meantime, start again from the fetch. The implementer resolves a conflict so that both sides keep their meaning. At the end, worktree and branch are removed.

In both ways the item stays In Progress: closing it after the UAT is the author's step. Whatever else the repository's rules leave to the author after the delivery stands under Your steps in the evidence package. Each way is one part of the script, so a further one can be added without touching the steps before it.

### Disputes

An implementer that holds a test to be wrong says so instead of changing it. A fresh tester decides: it corrects the test, or rejects the dispute with a reason. After two exchanges without agreement the run stops.

### Stops

The run stops, and delivers nothing, when:

- the gate is red on the base, or both gates are green after a tester;
- the gate of a task or of the story is still red after two fix rounds;
- a dispute is still open after two exchanges;
- an agent reports a question that would change the item's scope or an acceptance criterion;
- the implementer reports that the gate can become green only through a trick, or that something is missing that an acceptance criterion needs;
- an agent fails, hangs or hits a usage limit;
- a conflict of the rebase raises a question of scope;
- the delivery fails, for example on a refused push. The stop then gives the command that is left to run.

A stop delivers nothing, the finished tasks included. It names its reason. Branch and worktree stay as they are, and the item stays In Progress.

### User stories

1. As the author, I want to tell my assistant "put this item in the loop" and get back the link to the result or the reason for the stop, so that I need no terminal.
2. As the author, I want an agent's "done" to count for nothing, so that whatever is delivered has passed the gate.
3. As the author, I want the tests to come from an agent that has not seen the code, and to stay out of reach of the one that writes it, so that a green test says something.
4. As the author, I want my forge keys to stay outside the sandbox, so that an agent's mistake cannot publish anything.
5. As the author, I want a stopped run to leave everything in place, so that I can go on by hand.
6. As the author, I want to read the log of every agent, so that I can see why a run went wrong and improve the item or the prompt.
7. As a reviewer who did not follow the run, I want the evidence package to say what changes, how it was tested and what is left, so that I can judge it from there.
8. As the maintainer of the loop, I want each agent's prompt in a file of its own, so that I can improve one without touching the script.
9. As the owner of a target repository, I want the loop to use my gate, my rules and my way of landing a change, so that I do not have to work its way.

## Acceptance criteria

- [ ] One command with an item's ID and its repository runs the steps above in that order. It exits 0 with the link to the pull request or to the commit on the default branch, 1 at a stop with its reason, and 2 when the run could not start
- [ ] A run that cannot start leaves the item, the branches and the remote unchanged and says what is missing
- [ ] The item is In Progress on the remote's default branch before the first agent starts; an item already In Progress is accepted
- [ ] A story with the chapter `## Tasks` is built task by task in its order, each through the task loop, and ends with a review of the whole change
- [ ] The gate, the task gate and the delivery are the ones the repository names; tests cover a named gate, `scripts/gate`, no gate, a named task gate and none, each delivery, no delivery line and an unknown one
- [ ] Nothing is delivered unless the gate's last run exited 0 on the content that is pushed, whatever the agents reported
- [ ] A change the implementer makes to a file of the tester, the gate script or a CI file is undone before the gate runs
- [ ] The run stops at each condition listed under Stops, with branch and worktree in place; tests cover each of them
- [ ] Code and tests are delivered as one commit, and folding changes no file
- [ ] With `fast-forward`, the default branch gets the commit without a merge commit and without force, the feature branch never reaches the remote, and a default branch that moved during the run is handled; tests cover it
- [ ] The evidence package is the body of the pull request, or with `fast-forward` the section `Evidence` of the item. It has the sections Item, What changes, Tests, Your steps and Open, in this order; Tests states the gate's command and result as the script saw them, and Open names the review findings that are left and the CI checks the run did not wait for
- [ ] The findings of each review round and how each was resolved, the disputes and the fix rounds stand in a review log; the command says where it and the agents' logs are
- [ ] In the real sandbox, an agent can neither read the author's SSH and forge credentials nor reach the ssh agent, and a push from inside it fails
- [ ] Nothing an agent can write is executed outside the sandbox: a git hook or git configuration planted by an agent has no effect when the script commits, folds and pushes; a test covers it
- [ ] This repository has a `scripts/gate` of its own, and its CI runs the same checks on a pull request
- [ ] The run has taken [XAS-115](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-115.md) to an open pull request, and one item of a repository with `fast-forward` onto its default branch. For XAS-115, the review findings, the fix rounds and the author's UAT are compared with the last runs of the skill `closed-loop`, and the result stands in this item
- [ ] The run has taken [DEMO-002](https://github.com/xxthunder/asf-closed-loop-demo/blob/develop/docs/backlog/demo-002.md) to an open pull request with a green CI. Its times, review findings, rounds, tokens and the author's UAT are compared with the seven runs of the skill in [XAS-092](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-092.md), and the result stands in this item
- [ ] Both comparisons say how many findings were wrong or not worth a round, and what became of them. From that the author decides whether a fresh agent has to rule on the findings an implementer disputes

## Scope decisions

Decided by the author on 2026-12-28:

- **The script replaces the skill `closed-loop`**, it does not start it inside the sandbox. A repository changes over when the last acceptance criterion holds and the author is content with the result.
- **The rules of the loop are taken over**: tester and implementer apart, protected tests, a review, the end on the gate, at most two fix rounds, the evidence package.
- **No planning step in the script.** The story and its tasks are the plan. They are cut before the run and approved by the author, and the story names where it is tested.
- **A repository of its own**, not the plugin: every change there needs a version, a release and an update on each machine, and Sandcastle is TypeScript.
- **One prompt file per agent**, in this repository. No setting maps roles to skills, and no plugins are installed in the sandbox.
- **The repository decides how a change is delivered**, by pull request or by a fast-forward onto its default branch. The loop has no way of its own.
- **Agents and the gate run in the sandbox; the delivery happens outside.** The gate runs code an agent has just written.
- **A stop is the end of a run.** The author goes on by hand or starts again.
- **Started by an assistant on the author's word**, with the item's ID. The assistant starts the command and reports; it decides nothing.
- Not included, planned for later: choosing the next Ready item and running several ([XAS-113a](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-113a.md), [XAS-113](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-113.md)); resuming a stopped run; waiting for a usage limit to reset; prompts of a repository's own, until one needs them; dev containers; repositories whose gate is only their CI or has to be derived from it.
- Not included, because it belongs to `xxthunder-agentic-skills`: the skill that starts this command and chooses between it and `closed-loop`, and the author's board.

Decided by the author on 2026-12-29:

- **Epic, story and task are three things.** An epic has stories, a story has tasks and never stories. [XAS-117](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-117.md) brings this into the backlog format.
- **A task loop inside the story loop**, as the skill `closed-loop` has it: tester, implementer and reviewer for each task, then a final review of the whole.
- **The limits count per task**: two fix rounds and two review rounds, and the same again at the end of the story.
- **A faster gate for the tasks is the repository's choice.** The script knows two commands and nothing about unit and integration tests.
- **One commit per story**, folded at the delivery. The gate has then confirmed every commit on the default branch, and a stopped run still shows on its branch which tasks were finished.
- **What proved itself in other people's prompts is copied once into ours**, with its source and licence, and not loaded when a run starts: those files are written for an agent that leads others, and an update would change the loop unnoticed.
- **The skill `closed-loop` stays for repositories whose gate needs Windows itself.** This corrects the decision of 2026-12-28 that it goes. Sandcastle has no sandbox for Windows, and a run without one would give the agents the author's keys. The skill is kept working, not extended.
- **The repository says which loop builds it**, in its section `Closed loop`; without a word it is the skill. So the repositories change over one by one, and the author starts both in the same way.

Decided by the author on 2026-12-30:

- **The reviewer's findings go to the implementer without a judge in between.** In the skill, the leading session can rule on them. [ADR-0001](../adr/0001-a-script-drives-the-run-not-an-agent.md) names what is lost. If the comparisons show that wrong findings do harm, a fresh agent rules on the disputed ones, as the fresh tester does for a disputed test; the script still decides the order and the end.
- **DEMO-002 is compared too, next to XAS-115.** The skill has built this same item seven times, with every run measured. XAS-115 has never been built, so it can only be compared with runs of other items.
- **A run works in the dev container of its repository.** This corrects the decision of 2026-12-28, which left dev containers for later. [ASFL-001m](asfl-001m.md) builds it, and [ADR-0008](../adr/0008-the-dev-container-is-the-sandbox-where-a-repository-has-one.md) has the reasons.
- **The dependencies are installed once in a run, and the gate runs in the agents' worktree.** [ASFL-001l](asfl-001l.md) builds it, and [ADR-0007](../adr/0007-the-gate-runs-in-the-agents-worktree.md) has the reasons.
- **An agent runs the whole gate only once, at the end.** Until then the implementer runs the tests that concern its change. The tester runs only its own tests and quick checks, because the script runs the gate right after it. In the UAT of [ASFL-001l](asfl-001l.md), agents had run three of the six gates. Tried on the same day in two runs with Claude, each with one review round: five gates, two of them by agents. A run with one review round had seven before.
- **macOS is not part of this epic any more.** It needs a run on a Mac, and nothing here waits for it: [ASFL-002](asfl-002.md).
- **The order**: ASFL-001l, ASFL-001m, then [ASFL-001h](asfl-001h.md), which adds more gates to a run. The comparison with DEMO-002 needs the dev container.

## Technical notes

### Testing

One seam, agreed with the author on 2026-12-28: **the command itself**. A test builds a throwaway repository with an item, a gate and a local bare remote, runs the command, and looks only at what is left behind: commits, the item's status, the pull request or the default branch, the message and the exit code. Internal functions have no tests of their own, so the inside can change freely.

- Real in the test: the script, Sandcastle, git, the gate.
- Replaced: Claude by a small program that makes prepared commits and answers, `gh` by a fake that records its calls. Prior art for the fake: the tests of `host.py` in `xxthunder-agentic-skills`.
- The sandbox is switched off through Sandcastle's `noSandbox()`. What only the real sandbox can show, that it hides the credentials, is checked once against it. Whether the prompts lead to good work shows in the run of XAS-115.

### What exists already

- Sandcastle 0.20.0 has what the script needs: several agents one after another in one worktree, their commits, a structured answer, a command in the sandbox with its exit code, and a session that can be continued.
- `backlog.py`, `loop.py` and `host.py` in `xxthunder-agentic-skills` set an item's status, guard the tester's files, fold commits, open pull requests and read the CI. The script calls them from a checkout that no agent works in. `loop.py` and `host.py` stay there, because the skill `closed-loop` needs them too.

### The run on DEMO-002

Start it on a machine that is set up as the [README](../../README.md#setup) says, with Docker or Podman:

```bash
git -C ~/dev/xxthunder/asf-loop pull --ff-only
git -C ~/dev/xxthunder/asf-loop submodule update --init
npm --prefix ~/dev/xxthunder/asf-loop ci
node ~/dev/xxthunder/asf-loop/src/main.ts DEMO-002 ~/dev/xxthunder/asf-closed-loop-demo
```

The first three commands bring asf-loop up to date. The last one is the run: it sets DEMO-002 to In Progress on `develop`, and its only output on standard output is the link to the pull request.

To follow the run, copy the command after `follow:`, which the run shows before its first step, into a second terminal. It prints what every step says and ends with the run. Afterwards the log of each step is in `~/dev/xxthunder/asf-closed-loop-demo/.asf-loop/demo-002/<time>/`; the [README](../../README.md#the-logs) says what is in there.

To run it again, close the pull request without merging it, and remove what the run left. The item can stay In Progress:

```bash
cd ~/dev/xxthunder/asf-closed-loop-demo
gh pr close feature/DEMO-002-auto-off
git push origin --delete feature/DEMO-002-auto-off
git worktree remove --force ../asf-closed-loop-demo.worktrees/demo-002
git branch -D feature/DEMO-002-auto-off
```

#### Run 1, 2027-01-01

Result: [pull request 15](https://github.com/xxthunder/asf-closed-loop-demo/pull/15), one commit, 24 files, with asf-loop at `6f8cc66`. All agents ran on Opus 5.5.

The run was before [ASFL-001o](asfl-001o.md), so only some steps have a log, with the old names and in the old folder `asf-closed-loop-demo.worktrees/demo-002.runs/`:

| Step | Time | Log in the folder of the run |
| --- | --- | --- |
| Create the dev container | 10:37 | none |
| Gate on the base: green | 2:27 | none |
| Tester | 3:49 | `tester.log` |
| Gate on the tests: red | 1:54 | none |
| Implementer | 5:09 | `implementer.log` |
| Reviewer: one minor finding | 0:42 | `reviewer.log` |
| Implementer, review round 1 | 2:04 | `implementer-review-1.log` |
| Reviewer: no finding left | 0:15 | `reviewer-2.log` |
| Last gate: green, then the delivery | 1:29 | `review-log.md` |

| Measure | asf-loop, run 1 | Skill, seven runs in [XAS-092](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-092.md) |
| --- | --- | --- |
| Start to the pull request | 28:33, or 17:56 without creating the container | 22:37 to 40:24, in a container that was there already |
| CI of the pull request | green | green |
| Output tokens | 46k | 104k to 162k |
| Cache read | 4.6M | 16.4M to 30.8M |
| Cache written | 0.20M | 0.68M to 1.09M |
| Interventions by the author | 0 | 0 to 1 |

The reviewer's one finding was right and worth its round: a timeout that is no multiple of the task period would have switched the light off too early. No change was undone, and there was no fix round.

The runs are not fully alike: the gate is stricter since DEMO-007, and the skill used a mix of models. asf-loop does not count tokens: a small script beside the run read the counts from the session files in the container. Its files are in the folder `measures` next to the logs. The same dev container took 115 seconds earlier that day; the cause of the difference is not known.

The author's UAT is still open.

### Known limits

- The gate of DEMO-002's repository does not run in the sandbox yet, tried on 2026-12-30. Poetry, installed with `uv tool`, does not start there, because the sandbox does not show the Python that `uv` installed for it. The compilers, CMake and Ninja lie in the home of the author, which the sandbox does not show. Each gate would install them again, about 1.4 GB, into a home that is kept in memory. [ASFL-001m](asfl-001m.md) solves this with the repository's dev container.
- The gate of DEMO-002's repository is stricter than in the seven runs of the skill: since DEMO-007 a failed selftest turns it red. The comparison has to say so.
- The script runs on Linux and WSL2 with Bubblewrap. macOS with Seatbelt is an item of its own, [ASFL-002](asfl-002.md).
- A gate that starts containers does not run in the sandbox. Until [ASFL-003](asfl-003.md) changes that, such a repository keeps the skill `closed-loop`, as one whose gate needs Windows does. A gate that skips those tests where no container can start is green without them.
- The network is open in the Bubblewrap sandbox: an agent reaches the internet and the local network. This is acceptable while the author picks each item. It has to be closed before runs start unattended.
- The token for Claude has to be in the sandbox, so an agent can read it.
- The worktree and the repository's git directory are writable from the sandbox. A git command outside would run hooks and settings from there, which is why a criterion rules that out. A separate clone for the push, with hooks off, is one way. A repository's own commit hooks, such as a check of the message, can still run where the fold happens inside the sandbox.
- Whether an item is an epic is read from the file names today. Once [XAS-117](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-117.md) has added the header key `type`, that decides.
- The status Ready does not exist yet. Once [XAS-113a](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-113a.md) has added it, the check in step 1 has to accept a Ready item like an Open one.
- A repository that lands by fast-forward needs the line `Delivery` in its section `Integration` before its first run. Today that section is prose only.
