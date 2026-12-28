# AGENTS.md

Instructions for agents working in this repository.

## What this is

A TypeScript script on top of [Sandcastle](https://github.com/mattpocock/sandcastle) that drives
one backlog item through the closed loop. There is no code yet; the design and the work are in the
[backlog](docs/backlog/README.md).

## Design rules

- The script decides the order of the steps and when a run ends. An agent's report that it is done
  decides nothing; the exit code of the repository's gate does.
- Agents and the gate run in the sandbox. Forge keys and tokens stay outside: the script delivers the
  result.
- What differs per repository, above all its gate and how a change lands, comes from that repository.
- This repository is public: keep private host names, URLs and project names out of files and
  commit messages.

## Agent skills

### Issue tracker

Issues, specs and tickets are backlog items in `docs/backlog/`, prefix `ASFL`. See
[docs/agents/issue-tracker.md](docs/agents/issue-tracker.md), also for what the triage label
`ready-for-agent` means here.

## Working here

- Test first: a change starts with a failing test.
- Code goes through a pull request into `develop`, from a feature branch
  `feature/<ITEM-ID>-<slug>`; history stays linear (rebase, no merge commits).
- Backlog and docs changes go straight onto `develop`.
- Everything here is English: code, comments, docs, backlog, commit messages.
- Commit messages follow Conventional Commits and name the item ID.
