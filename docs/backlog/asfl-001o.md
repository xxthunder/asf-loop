---
status: Open
priority: Medium
component: "`src/`, `README.md`, `docs/`, `ubproject.toml`, `conf.py`, `schemas.json`, `scripts/gate`, `.github/workflows/`"
related: [ASFL-001h]
---

# [ASFL-001o] A run can be followed step by step, and its documentation is traced from requirement to test

## Summary

As the author, I want to see what a run does and why it can be trusted, in its logs while it runs and in a published documentation with requirements that are traced to code and tests, so that I can analyse runs, show the loop in a demo and hand it to others.

## Description

The first run on DEMO-002, described in [ASFL-001](asfl-001.md#the-run-on-demo-002), showed what is missing:

- **The order of the steps is not visible.** The terminal names an agent when it starts, and says nothing about a gate or the delivery.
- **Five of the ten steps left no log**: the creation of the container, the three gates and the delivery. The output of a gate stands only in the review log, and only when it was red and went back to the implementer.
- **The logs are hard to follow.** Each agent writes a file of its own, which `tail` finds only when it starts after the agent.
- **Nothing says which file belongs to which step**, or where to begin reading.

All of the user documentation is in the README. Nothing states what the command has to do: the criteria of closed items are history, and [architecture](../architecture.md) and [ADRs](../adr/README.md) say how and why. [shortcuts](https://github.com/xxthunder/shortcuts) has solved this with a published site and a model of requirements, code, tests and results in sphinx-needs.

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

### The documentation

| Page | Answers |
| --- | --- |
| `README.md` | What is it? A quick start, and links to the site |
| User guide | How do I set it up, start a run, follow it and read its result? What are the limits? |
| How a run works | Which steps run in which order, when does a round follow, which log does each step write, where do I begin to read? |
| Example: DEMO-002 | What does a real run look like, from the command to the pull request, with excerpts from its logs? |
| Requirements | What does the command have to do? |
| Traceability | Which code and which test belong to a requirement, and did the test pass? |
| Architecture, ADRs, glossary | As today, as pages of the site |

### The model

The same as in shortcuts, in `ubproject.toml`, `conf.py` and `schemas.json`:

| From | To |
| --- | --- |
| Decision (ADR) | the requirements it constrains |
| Implementation (marker on a function in `src/`) | the requirements it implements |
| Test (marker on a test in `tests/`) | the requirements it tests |
| Test result (JUnit report of Node) | the test it resulted from |

## Acceptance criteria

The logs:

- [ ] Each step of a run writes a log file of its own, whose name begins with the number of the step and says which step it is. Tests cover a run without findings, one with a review round and one with a fix round
- [ ] The log of a gate holds the command, its whole output and its exit code; the log of the sandbox holds the output of its creation; the log of the delivery says what was pushed and opened. No log contains a token
- [ ] A step that fails keeps its log, also when the run does not start, and the message names the file
- [ ] All logs and `review.md` of a run are in one directory of their own in the work tree. Git ignores it without a change to the files of the target repository, and no step of the run deletes or delivers it
- [ ] An agent cannot change the log of another step
- [ ] The terminal shows a line when a step begins and when it ends, with its number, its result and its time
- [ ] One command follows a whole run, steps that begin later included

The documentation:

- [ ] The site has the pages above, is built with Sphinx and published on GitHub Pages by the CI after a push to `develop`
- [ ] *How a run works* documents each step, what happens after it, and its log, as in the table above. The names of the logs are checked against a real run by a test
- [ ] The example shows the run on DEMO-002 with real excerpts, which contain no token, host name or private path
- [ ] The README holds only what a first reader needs, and links to the rest. No fact stands in two places

The requirements and their traces:

- [ ] The requirements state what the command does now, one for each behaviour, ordered by capability. The author has approved them before they are written into the site
- [ ] Each requirement is implemented by a marked function and tested by a marked test. A missing or broken trace fails the gate
- [ ] A requirement shows the worst result of its tests, read from the report of the test run
- [ ] The ADRs are needs and link to the requirements they constrain
- [ ] The traceability report shows the totals, the findings and the interactive graph, as in shortcuts
- [ ] The gate builds the documentation with warnings as errors, and the CI runs `ubc check` too

## Scope decisions

Decided by the author on 2027-01-02:

- **Requirements are documented and traced with sphinx-needs**, with the same features as in shortcuts, the trace graph drawn with Cytoscape.js included.
- **The order of the steps is part of the documentation.**
- **Every step has a log file.**
- **All logs and the review log are in a dedicated directory in the work tree, which git ignores.**
- **DEMO-002 is the example.**

Open, for the author:

- **Which work tree holds the directory.** The worktree of the run is deleted before the next run of the item, and its logs with it; a start that fails deletes it at once. The agents can also read and change everything in it. Recommended is the work tree of the author's own checkout, `<repository>/.asf-loop/<item-id>/<time>/`: it stays, no sandbox shows it, and it is next to the code in the editor.
- **Whether this stays one story.** The logs are useful for a demo without the site, and the requirements need an approval in between. Recommended are two stories: first the logs, then the documentation with the requirements.

## Technical notes

- **Ignoring without touching the repository**: a `.gitignore` with `*` inside the directory makes git ignore the directory and that file itself.
- **The delivery clone is in the folder of the run today**, `<repository>.worktrees/<item-id>.runs/<time>/clone`. No sandbox may see it, so it must not move into a worktree the agents use.
- **TypeScript markers work**: sphinx-codelinks 2.3.0, released on PyPI, reads `.ts` files as comment type `ts`. The markers were not tried on this repository yet.
- **The report of Node needs one step in between**, tried on 2027-01-02 with Node 24 and sphinx-test-reports 4.1.0. `node --test --test-reporter=junit` writes tests that are in no suite directly below `<testsuites>`, and the extension then reads none of them: 0 of 25. With one `<testsuite>` around them it read all 25, with name and result.
- **A test is matched by its title.** Some tests here get their title in a loop, from a template, so the marker cannot hold the title as the report has it. How they are traced has to be tried first.
- The gate needs Python packages for the build, through `uv`, which it needs already. In the sandbox of a run it loads them at its first use.
- [ASFL-001h](asfl-001h.md) adds steps for each task of a story. Whichever of the two comes second gives these steps their logs.
- The requirements can be drafted from the code, its tests and the README. Closed items are hints, not a source, as in [SC-073](https://github.com/xxthunder/shortcuts/blob/develop/docs/backlog/sc-073.md).

## References

- [shortcuts](https://github.com/xxthunder/shortcuts), by the author: the model, the site and the build to copy, in `ubproject.toml`, `conf.py`, `schemas.json` and `docs/traceability/`
- [sphinx-needs](https://sphinx-needs.readthedocs.io/), useblocks: requirements and their links in Sphinx
- [sphinx-codelinks](https://sphinx-codelinks.useblocks.com/), useblocks: needs from markers in the source code
- [sphinx-needs-trace](https://github.com/yanga-project/sphinx-needs-trace), yanga-project: totals, findings and the interactive trace graph with Cytoscape.js
