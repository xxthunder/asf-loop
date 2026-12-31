# AGENTS.md

Instructions for agents working in this repository.

## What this is

A TypeScript script on top of [Sandcastle](https://github.com/mattpocock/sandcastle) that drives
one backlog item through the closed loop. The design and the work are in the
[backlog](docs/backlog/README.md).

- [README.md](README.md): how to set it up and use it.
- [docs/architecture.md](docs/architecture.md): how it is built. [docs/adr/](docs/adr/README.md): why.
- [GLOSSARY.md](GLOSSARY.md): what the words mean. Use them in code, documents and messages.
- [CONTRIBUTING.md](CONTRIBUTING.md): how a change from outside gets in.

The folders:

- `src/`: the command, and the check of what its sandbox hides (`check-sandbox.ts`). Node.js runs the
  TypeScript as it is, there is no build.
- `tests/`: they run the command against a throwaway repository with a local bare remote and look only
  at what it leaves behind. Internal functions have no tests of their own. The tests switch the
  sandbox off with `ASF_LOOP_SANDBOX=off`, except those that look into the real one
  (`network.test.ts`, `sandbox.test.ts`, one in `fix-rounds.test.ts`) and those that run in a real dev
  container (`dev-container*.test.ts`, some in `sandbox.test.ts`). Where Bubblewrap, or Docker and Podman,
  cannot run, those are skipped, but fail on the CI.
- `prompts/`: the prompt of each agent, a file of its own, the prompts of a review round and of a fix
  round, and `rules.md`, the author's rules for building, which every agent gets. Its
  [README](prompts/README.md) names the source of what is borrowed.
- `vendor/`: submodules that no agent works in. The command runs `backlog.py` and `host.py` from
  `xxthunder-agentic-skills`, and gives the reviewer the general rubric, `asf/rubric.md`, from
  `zettelkasten-template`.

## Design rules

- The script decides the order of the steps and when a run ends. An agent's report that it is done
  decides nothing; the exit code of the repository's gate does.
- Agents and the gate run in the sandbox. Forge keys and tokens stay outside: the script delivers the
  result.
- What differs per repository, above all its gate and its delivery, comes from that repository.
- This repository is public: keep private host names, URLs and project names out of files and
  commit messages.

## Closed loop

- **Gate**: `scripts/gate`, which the CI runs too

## Integration

Until [ASFL-001](docs/backlog/asfl-001.md) is Done, code reaches `develop` by a fast-forward without
a pull request: rebase the feature branch onto `develop`, run the gate, and push on green, without
force. After that, code goes through a pull request.

This holds for the author and the author's agents. A change by anybody else comes from a fork as a pull
request, as [CONTRIBUTING.md](CONTRIBUTING.md) says, and the author merges it.

## Agent skills

### Issue tracker

Issues, specs and tickets are backlog items in `docs/backlog/`, prefix `ASFL`. See
[docs/agents/issue-tracker.md](docs/agents/issue-tracker.md), also for what the triage label
`ready-for-agent` means here.

## Working here

- Test first: a change starts with a failing test.
- Update the documents in the same change as the code: `docs/architecture.md` when a component, the
  flow of a run or the border of the sandbox changes, `GLOSSARY.md` when a word does. A decision that
  outlives its change becomes an ADR.
- Describe in the documents what exists now. What is planned stays in the backlog.
- Code is written on a feature branch `feature/<ITEM-ID>-<slug>`; history stays linear (rebase, no
  merge commits).
- Backlog and docs changes go straight onto `develop`.
- Everything here is English: code, comments, docs, backlog, commit messages.
- Commit messages follow Conventional Commits and name the item ID.
