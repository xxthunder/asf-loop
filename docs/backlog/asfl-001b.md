---
status: Done (2026-12-29)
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

- [x] The run goes through tester, red gate, implementer and green gate in this order, and exits 0 with the link to the pull request
- [x] The tester works before any implementation exists; each agent's prompt is a file of its own
- [x] The run stops with exit 1 and the reason when the gate is not red after the tester, when it is red after the implementer, when an agent asks a question of scope, when an agent fails, hangs or hits a usage limit, and when the push or the pull request is refused. A test covers each case
- [x] At a stop nothing is delivered, branch and worktree stay and the item stays In Progress; after a refused delivery the message gives the command that is left to run
- [x] Nothing is pushed for delivery unless the gate's last run exited 0 on exactly that content, whatever the agents reported
- [x] Code and tests reach the pull request as one commit, and folding changes no file
- [x] The body of the pull request has the sections Item, What changes, Tests, Your steps and Open, in this order. Tests states the gate's command and result as the script saw them; Open names the CI checks the run did not wait for
- [x] A git hook or git configuration planted by an agent has no effect when the script commits, folds and pushes; a test covers it
- [x] The log of every agent is kept, and the command says where, also at a stop

## Scope decisions

Decided while the item was built, on 2026-12-28:

- **The gate runs on a fresh checkout of the commit**, not in the worktree. A file that is uncommitted or ignored cannot make it green, and the commit it was green on is the one that is pushed. The price is that a gate installs its dependencies on every run.
- **After the first agent has started, the script's own git works in a clone that no sandbox mounts.** From the repository it only fetches the work, which runs no hook and no program from the configuration there. So settings in the repository's own git configuration, such as `core.sshCommand`, do not count for the delivery.
- **Changes an agent leaves uncommitted are committed inside the sandbox** and belong to the work.
- **A run whose work changes `.sandcastle/.env` stops.** Sandcastle fills the variables that file names from the environment outside, so an agent could bring a key of the author into the sandbox of the gate.
- **The run also stops when an agent leaves its branch behind or when nothing is left to deliver**: the gate is green on the untouched base, so it cannot notice lost work.
- **The implementer's answer holds the commit message**, and its text is the section What changes, quoted, so that it cannot imitate the sections the script writes.
- **The script reads the agent's answer itself.** Sandcastle's structured output works only with its `run()`, which opens a sandbox for every call, and knows one tag, not a choice of two.

## Evidence

### Item

ASFL-001b: [A run builds an item and delivers it as a pull request](asfl-001b.md)

### What changes

`src/main.ts <item-id> <path of its repository>` now builds the item. A tester writes the failing tests, the gate has to be red, an implementer makes them pass, and the gate has to be green. Then tests and code become one commit, which is pushed and gets a pull request with the evidence package as its body. The command exits 0 with the link alone on standard output. Every stop names its reason and the folder with the agents' logs; after a refused push or pull request it also gives the command that is left to run.

The agents work in the run's worktree, in the sandbox. The gate runs on a fresh checkout of the commit, and the script folds and pushes from a clone that no sandbox mounts, so what an agent plants has no effect. The reasons stand under Scope decisions.

A run needs `claude` and a token for it, and `gh`; the [README](../../README.md) says how. The rebase had no conflict.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally, after the rebase | `scripts/gate`: typecheck and 81 tests | green |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52366979416) | green |
| Locally, in the real sandbox | the command on a throwaway repository, with stand-ins for `claude` and `gh` | exit 0, one commit on the remote branch |
| Locally, in the real sandbox | the command with the real `claude`, without a token | green base, then exit 1: the tester is not logged in |
| UAT by the author, 2026-12-29 | the commands under Your steps, with real agents in the real sandbox | holds: red after the tester, green after the implementer, one commit on the remote branch, exit 1 because the pull request was refused as expected |

The tests switch the sandbox off. The UAT ran on a machine behind a proxy. The sandbox passes on neither the proxy nor the extra CA certificate, so the throwaway repository named those variables in a committed `.sandcastle/.env`.

### Your steps

1. The UAT on `develop`: a real run on a throwaway repository, so nothing reaches GitHub. It uses tokens of your Claude plan.

   ```bash
   git -C ~/dev/xxthunder/asf-loop pull && npm --prefix ~/dev/xxthunder/asf-loop ci
   export CLAUDE_CODE_OAUTH_TOKEN=<from `claude setup-token`>
   T=$(mktemp -d); git init -q --bare -b develop $T/remote.git
   git init -q -b develop $T/demo && cd $T/demo && git remote add origin $T/remote.git
   mkdir -p docs/backlog scripts
   printf '# Backlog\n\n## Table of Contents\n\n---\n' > docs/backlog/README.md
   cat > docs/backlog/demo-001.md <<'EOF'
   ---
   status: Open
   priority: Medium
   ---

   # [DEMO-001] greet says hello to a name

   ## Acceptance criteria

   - [ ] `sh greet.sh Ada` prints `Hello, Ada!`
   - [ ] Without a name it prints `Hello, world!`

   It is tested by shell scripts `tests/*.sh`.
   EOF
   printf '#!/bin/sh\nset -e\nfor t in tests/*.sh; do [ ! -e "$t" ] || sh "$t"; done\n' > scripts/gate
   chmod +x scripts/gate && git add . && git commit -qm start && git push -q -u origin develop
   ~/dev/xxthunder/asf-loop/src/main.ts DEMO-001 $T/demo
   git -C $T/remote.git log --stat develop..feature/DEMO-001-greet-says-hello-to-a-name
   cat $T/demo.worktrees/demo-001.runs/*/body.md
   ```

   Expected: exit 1 with `stopped: the pull request was refused`, because the remote is a folder and not on GitHub. The branch with one commit is on the remote, and the body file holds the evidence package. Read the logs and judge whether the prompts led to good work.
2. Tick the acceptance criteria and close ASFL-001b.

Both are done.

### Open

- A gate that never ends keeps the run waiting: only agents have a time limit. No follow-up item.
- An implementer can still weaken or drop the tests until [ASFL-001c](asfl-001c.md).
- A shallow clone of the target repository stops the run after the pull instead of refusing the start. No follow-up item.
- The question of an agent is printed as it is, so it can imitate a line of the script, such as `left to run:`. No follow-up item.
- The comment on the uv cache in `.github/workflows/ci.yml` is outdated: `host.py` needs PyYAML. No follow-up item.
- The repository has no rubric of its own; the review used the general one of the Agentic Software Forge.
