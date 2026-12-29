---
status: In Progress
priority: Medium
component: "`docs/architecture.md`, `docs/adr/`, `GLOSSARY.md`, `CONTRIBUTING.md`, `README.md`, `AGENTS.md`"
blocked_by: [ASFL-001g]
---

# [ASFL-001k] The documentation shows how the loop is built and stays true

## Summary

As someone who wants to understand the loop or change it, I want to read how it is built, why it is built that way and how a change gets in, so that I need neither all of the code nor its author.

## Description

The [README](../../README.md) says how to set the command up and run it. How it is built stands only in the code and in [ASFL-001](asfl-001.md). The epic describes the goal, not what exists today, and nobody keeps it true once it is Done. Its scope decisions hold the reasons for the design, and they would be lost with it.

The readers are the author, the agents that build the next story, and people from outside who want to understand the project and perhaps contribute. Someone from outside knows neither the Agentic Software Forge nor who "the author" is, and finds no way to contribute today.

| Document | Answers |
| --- | --- |
| `README.md` | What is it, and how do I use it? |
| `docs/architecture.md` | How is it built? |
| `docs/adr/` | Why is it built that way? |
| `GLOSSARY.md` | What do the words mean? |
| `CONTRIBUTING.md` | How does my change get in? |

Each fact stands in one of them, and the others link to it. All of them describe what exists now; what is planned stays in the backlog. The stories that follow change the flow and add building blocks, so each of them updates the documents together with its code.

## Acceptance criteria

- [ ] `docs/architecture.md` has the sections of the format that the skill `design-record` uses, and a diagram each for the context, the building blocks, the flow of a run and the border of the sandbox
- [ ] The flow shows every way out of a run: not started, stopped and delivered
- [ ] The border shows what runs on which side, what goes in, what comes out, and where the keys and the token are
- [ ] `docs/adr/` holds the five decisions named below. Each one names only alternatives and reasons the author has confirmed
- [ ] `GLOSSARY.md` defines the words of this repository and links to the Agentic Software Forge for the shared ones. The other documents use its words
- [ ] `CONTRIBUTING.md` leads from the clone to the pull request, and says that an idea starts as a GitHub issue
- [ ] `AGENTS.md` and `docs/agents/issue-tracker.md` say what holds for contributions from outside
- [ ] The README describes only what works today, in its first paragraph too, and links to the other documents
- [ ] `AGENTS.md` says to update the documents in the same change when a building block, the flow, the border of the sandbox or a word changes
- [ ] Each statement and each diagram has been checked against the code
- [ ] GitHub shows every diagram without an error, readable in light and dark mode

## Scope decisions

Decided by the author on 2026-12-29:

- **The readers include people from outside** who want to understand the project or contribute.
- **`CONTRIBUTING.md` is part of this story**, one page long. It links to the rules in `AGENTS.md` instead of repeating them.
- **Someone from outside starts with a GitHub issue.** The author turns an accepted one into a backlog item, so the backlog stays the only place for work. A small correction can come as a pull request at once.
- **Code from outside always comes from a fork as a pull request**, and the author merges it after a green CI and a review. The fast-forward without a pull request holds only for the author and the author's agents.
- **Five decisions become ADRs**: a script and not an agent drives the run; a repository of its own on top of Sandcastle; agents and the gate run in the sandbox, and the delivery happens outside from a clone of its own; the target repository names its gate and delivery in fixed lines; the prompts are in this repository, and no plugins are installed in the sandbox.
- **The glossary defines** author, target repository, run, not started, stop, base, tester, implementer, delivery and evidence package. The delivery clone is a building block and belongs to the architecture.
- **The diagram of the building blocks shows about eight**, not each file. Helpers are named in the text only.

## Evidence

### Item

ASFL-001k: [The documentation shows how the loop is built and stays true](asfl-001k.md)

### What changes

The repository now describes how the command is built ([architecture](../architecture.md)), why it is built that way ([five decisions](../adr/README.md)), what its words mean ([glossary](../../GLOSSARY.md)) and how a change gets in ([contributing](../../CONTRIBUTING.md)). The [README](../../README.md) describes only what works today. A rule in [AGENTS.md](../../AGENTS.md) keeps the documents true: whoever changes a building block, the flow, the border or a word updates them in the same change.

No code changes.

### Tests

| Where | What ran | Result |
| --- | --- | --- |
| Locally | `scripts/gate` | green, 126 tests, none skipped |
| CI | [`scripts/gate`](https://github.com/xxthunder/asf-loop/actions/runs/52525588136) | green, 126 tests, none skipped |
| Locally | a check of the relative links and anchors, and a request to each external link | no broken link |
| Review by an independent agent | each statement and each diagram against the code | 14 findings, all fixed |
| Locally, in GitHub's own Mermaid renderer | the four diagrams in dark mode, and all but the border of the sandbox in light mode | drawn without an error |
| On GitHub, in a headless browser | the page `docs/architecture.md` | three diagrams seen in light and dark mode. The border of the sandbox was drawn in one run, but not seen on the page. With an empty browser cache the page reports "Unable to render rich display" for all four |

### Your steps

1. Open [the architecture](../architecture.md) on GitHub in a normal browser, and check that it shows the four diagrams in light and dark mode.
2. Read the documents.
3. Close the item.

### Open

- The diagram of the border of the sandbox has not been seen on the GitHub page yet, and in light mode nowhere. The message "Unable to render rich display" is probably a time limit of the page in the headless browser, because it goes away once the browser has loaded the renderer. A normal browser has not been tried. No follow-up item.
