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

This item moves the loop into a script on top of [Sandcastle](https://github.com/mattpocock/sandcastle). The script decides the order and the end. Agents do the work inside a sandbox, each with a prompt of its own. The rules of the loop stay; code enforces them instead of prose. The skill `closed-loop` in [xxthunder-agentic-skills](https://github.com/xxthunder/xxthunder-agentic-skills) goes once this script has delivered a real item in each of the two ways below.

### The run

The command gets the ID of an item and the repository it belongs to.

1. **Check**: the item exists and is Open or In Progress, it is not an epic, and the repository names its gate. Otherwise the run does not start and changes nothing.
2. **Pull**: an Open item is set to In Progress, committed and pushed to the default branch.
3. **Base**: a new branch and worktree from the default branch. The gate runs once in the sandbox and must be green, so that a later red comes from the work.
4. **Tests**: the tester writes the failing tests from the item, without an implementation in sight. The gate must now be red.
5. **Code**: the implementer makes the tests pass. The script then undoes every change it made to the tester's files, the gate script and the CI files.
6. **Review**: the reviewer reads the diff against the item, the repository's rules and its rubric. The implementer fixes the findings, in at most two rounds. Findings still open after that go into the evidence package.
7. **Gate**: the script runs the gate in the sandbox and reads its exit code. Red sends the output back to the implementer, for at most two fix rounds.
8. **Deliver**: the script folds the work into one commit, code and tests together, and delivers it with the evidence package.

### What the repository says

The script reads two lines from the target repository's `AGENTS.md`, or its `CLAUDE.md` where it has no `AGENTS.md`, as the default branch has them:

| Section | Line | Without it |
| --- | --- | --- |
| `Closed loop` | ``- **Gate**: `<command>` `` | an executable `scripts/gate`; without that, the run does not start |
| `Integration` | ``- **Delivery**: `pull-request` `` or `` `fast-forward` `` | `pull-request` |

The value is the first text in backticks after the colon; an explanation may follow it. A value the script does not know keeps the run from starting. No agent interprets the prose around these lines.

### Delivery

- **`pull-request`**: push the branch and open the pull request. Its body is the evidence package.
- **`fast-forward`**: fetch, rebase onto the default branch, and run the gate. Add the evidence package to the item as its last section `Evidence`, and run the gate again. Then push to the default branch, without force; the branch itself is not pushed. When the default branch has moved in the meantime, start again from the fetch. The implementer resolves a conflict so that both sides keep their meaning. At the end, worktree and branch are removed.

In both ways the item stays In Progress: closing it after the UAT is the author's step. Whatever else the repository's rules leave to the author after the delivery stands under Your steps in the evidence package. Each way is one part of the script, so a further one can be added without touching the steps before it.

### Disputes

An implementer that holds a test to be wrong says so instead of changing it. A fresh tester decides: it corrects the test, or rejects the dispute with a reason. After two exchanges without agreement the run stops.

### Stops

The run stops, and delivers nothing, when:

- the gate is red on the base, or not red after the tester;
- the gate is still red after two fix rounds;
- a dispute is still open after two exchanges;
- an agent reports a question that would change the item's scope or an acceptance criterion;
- an agent fails, hangs or hits a usage limit;
- a conflict of the rebase raises a question of scope;
- the delivery fails, for example on a refused push. The stop then gives the command that is left to run.

A stop names its reason. Branch and worktree stay as they are, and the item stays In Progress.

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
- [ ] The gate and the delivery are the ones the repository names; tests cover a named gate, `scripts/gate`, no gate, each delivery, no delivery line and an unknown one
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
- [ ] The run has taken [XAS-115](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-115.md) to an open pull request, and one item of a repository with `fast-forward` onto its default branch

## Scope decisions

Decided by the author on 2026-12-28:

- **The script replaces the skill `closed-loop`**, it does not start it inside the sandbox. The skill stays until the last acceptance criterion holds.
- **The rules of the loop are taken over**: tester and implementer apart, protected tests, a review, the end on the gate, at most two fix rounds, the evidence package.
- **No planning step.** The item is the plan. It is small enough for one run, and names where it is tested. An item that is too big is cut before.
- **A repository of its own**, not the plugin: every change there needs a version, a release and an update on each machine, and Sandcastle is TypeScript.
- **One prompt file per agent**, in this repository. No setting maps roles to skills, and no plugins are installed in the sandbox.
- **The repository decides how a change is delivered**, by pull request or by a fast-forward onto its default branch. The loop has no way of its own.
- **Agents and the gate run in the sandbox; the delivery happens outside.** The gate runs code an agent has just written.
- **A stop is the end of a run.** The author goes on by hand or starts again.
- **Started by an assistant on the author's word**, with the item's ID. The assistant starts the command and reports; it decides nothing.
- Not included, planned for later: choosing the next Ready item and running several ([XAS-113a](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-113a.md), [XAS-113](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-113.md)); resuming a stopped run; waiting for a usage limit to reset; prompts of a repository's own, until one needs them; dev containers; repositories whose gate is only their CI or has to be derived from it.
- Not included, because it belongs to `xxthunder-agentic-skills`: the skill that starts this command, the removal of `closed-loop`, and the author's board.

## Technical notes

### Testing

One seam, agreed with the author on 2026-12-28: **the command itself**. A test builds a throwaway repository with an item, a gate and a local bare remote, runs the command, and looks only at what is left behind: commits, the item's status, the pull request or the default branch, the message and the exit code. Internal functions have no tests of their own, so the inside can change freely.

- Real in the test: the script, Sandcastle, git, the gate.
- Replaced: Claude by a small program that makes prepared commits and answers, `gh` by a fake that records its calls. Prior art for the fake: the tests of `host.py` in `xxthunder-agentic-skills`.
- The sandbox is switched off through Sandcastle's `noSandbox()`. What only the real sandbox can show, that it hides the credentials, is checked once against it. Whether the prompts lead to good work shows in the run of XAS-115.

### What exists already

- Sandcastle 0.20.0 has what the script needs: several agents one after another in one worktree, their commits, a structured answer, a command in the sandbox with its exit code, and a session that can be continued.
- `backlog.py`, `loop.py` and `host.py` in `xxthunder-agentic-skills` set an item's status, guard the tester's files, fold commits, open pull requests and read the CI. The script calls them from a checkout that no agent works in. `loop.py` and `host.py` may move here once the skill is gone.

### Known limits

- The network is open in the Bubblewrap sandbox: an agent reaches the internet and the local network. This is acceptable while the author picks each item. It has to be closed before runs start unattended.
- The token for Claude has to be in the sandbox, so an agent can read it.
- The worktree and the repository's git directory are writable from the sandbox. A git command outside would run hooks and settings from there, which is why a criterion rules that out. A separate clone for the push, with hooks off, is one way. A repository's own commit hooks, such as a check of the message, can still run where the fold happens inside the sandbox.
- The status Ready does not exist yet. Once [XAS-113a](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-113a.md) has added it, the check in step 1 has to accept a Ready item like an Open one.
- A repository that lands by fast-forward needs the line `Delivery` in its section `Integration` before its first run. Today that section is prose only.
