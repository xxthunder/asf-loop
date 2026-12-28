---
status: In Progress
priority: Medium
component: "the command, the prompts of the tester and the implementer, the delivery"
blocked_by: [ASFL-001a]
---

# [ASFL-001b] A run builds an item and delivers it as a pull request

## Summary

As the author, I want one command to have an item built test-first and delivered as a pull request, so that I come back to a result the gate has confirmed.

## Description

The straight path through the parent's steps Tests, Code, Gate and Deliver: the tester writes the failing tests, the gate must be red, the implementer makes them pass, the gate must be green. Then the script folds the work into one commit, pushes the branch and opens the pull request with the evidence package as its body.

There are no fix rounds yet: a red gate after the implementer stops the run. An agent answers either that it is done or with a question that would change the item's scope or an acceptance criterion; the question stops the run.

The delivery is one separate part at the end. The steps before it do not know which way follows, so ASFL-001f can add the second one beside it.

What an agent can write, the worktree and the git directory included, is not trusted: the script's own git commands outside the sandbox run nothing from there.

## Acceptance criteria

- [ ] The run goes through tester, red gate, implementer and green gate in this order, and exits 0 with the link to the pull request
- [ ] The tester works before any implementation exists; each agent's prompt is a file of its own
- [ ] The run stops with exit 1 and the reason when the gate is not red after the tester, when it is red after the implementer, when an agent asks a question of scope, when an agent fails, hangs or hits a usage limit, and when the push or the pull request is refused. A test covers each case
- [ ] At a stop nothing is delivered, branch and worktree stay and the item stays In Progress; after a refused delivery the message gives the command that is left to run
- [ ] Nothing is pushed for delivery unless the gate's last run exited 0 on exactly that content, whatever the agents reported
- [ ] Code and tests reach the pull request as one commit, and folding changes no file
- [ ] The body of the pull request has the sections Item, What changes, Tests, Your steps and Open, in this order. Tests states the gate's command and result as the script saw them; Open names the CI checks the run did not wait for
- [ ] A git hook or git configuration planted by an agent has no effect when the script commits, folds and pushes; a test covers it
- [ ] The log of every agent is kept, and the command says where, also at a stop
