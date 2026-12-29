# AGENTS.md

Instructions for agents working in this repository.

## What this is

A TypeScript script on top of [Sandcastle](https://github.com/mattpocock/sandcastle) that drives
one backlog item through the closed loop. The design and the work are in the
[backlog](docs/backlog/README.md); [README.md](README.md) says how to set it up and run it.

- `src/`: the command, and the check of what its sandbox hides (`check-sandbox.ts`). Node.js runs the
  TypeScript as it is, there is no build.
- `tests/`: they run the command against a throwaway repository with a local bare remote and look only
  at what it leaves behind. Internal functions have no tests of their own. The tests switch the
  sandbox off with `ASF_LOOP_SANDBOX=off`, except those that look into the real one
  (`network.test.ts`, `sandbox.test.ts`). Where Bubblewrap cannot run, those are skipped,
  but fail on the CI.
- `prompts/`: the prompt of each agent, a file of its own.
- `vendor/xxthunder-agentic-skills`: a submodule, for its `backlog.py` and `host.py`. The command runs
  that copy, which no agent works in.

## Design rules

- The script decides the order of the steps and when a run ends. An agent's report that it is done
  decides nothing; the exit code of the repository's gate does.
- Agents and the gate run in the sandbox. Forge keys and tokens stay outside: the script delivers the
  result.
- What differs per repository, above all its gate and how a change lands, comes from that repository.
- This repository is public: keep private host names, URLs and project names out of files and
  commit messages.

## Closed loop

- **Gate**: `scripts/gate`, which the CI runs too

## Integration

Until [ASFL-001](docs/backlog/asfl-001.md) is Done, code reaches `develop` by a fast-forward without
a pull request: rebase the feature branch onto `develop`, run the gate, and push on green, without
force. After that, code goes through a pull request.

## Agent skills

### Issue tracker

Issues, specs and tickets are backlog items in `docs/backlog/`, prefix `ASFL`. See
[docs/agents/issue-tracker.md](docs/agents/issue-tracker.md), also for what the triage label
`ready-for-agent` means here.

## Working here

- Test first: a change starts with a failing test.
- Code is written on a feature branch `feature/<ITEM-ID>-<slug>`; history stays linear (rebase, no
  merge commits).
- Backlog and docs changes go straight onto `develop`.
- Everything here is English: code, comments, docs, backlog, commit messages.
- Commit messages follow Conventional Commits and name the item ID.
