---
status: Open
priority: Medium
component: "`README.md`, `docs/`, `ubproject.toml`, `conf.py`, `schemas.json`, `src/`, `tests/`, `scripts/gate`, `.github/workflows/`"
blocked_by: [ASFL-001o]
---

# [ASFL-001p] The documentation is a site, traced from requirement to test

## Summary

As the author, I want a published documentation with requirements that are traced to code and tests, so that others can use the loop, and I can show what it has to do and that it does it.

## Description

All of the user documentation is in the README. Nothing states what the command has to do: the criteria of closed items are history, and [architecture](../architecture.md) and [ADRs](../adr/README.md) say how and why. [shortcuts](https://github.com/xxthunder/shortcuts) has solved this with a published site and a model of requirements, code, tests and results in sphinx-needs.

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

The documentation:

- [ ] The site has the pages above, is built with Sphinx and published on GitHub Pages by the CI after a push to `develop`
- [ ] *How a run works* documents each step, what happens after it, and its log, as in the table in [ASFL-001o](asfl-001o.md). The names of the logs are checked against a real run by a test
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
- **DEMO-002 is the example.**
- **The logs come first**, in [ASFL-001o](asfl-001o.md), because this documentation describes them.
- **The requirements are drafted and approved before the run**, in this item, because a run cannot wait for the author.

## Technical notes

- **TypeScript markers should work**: sphinx-codelinks 2.3.0, released on PyPI, reads `.ts` files as comment type `ts`. The markers were not tried on this repository yet.
- **The report of Node needs one step in between**, tried on 2027-01-02 with Node 24 and sphinx-test-reports 4.1.0. `node --test --test-reporter=junit` writes tests that are in no suite directly below `<testsuites>`, and the extension then reads none of them: 0 of 25. With one `<testsuite>` around them it read all 25, with name and result.
- **A test is matched by its title.** Some tests here get their title in a loop, from a template, so the marker cannot hold the title as the report has it. How they are traced has to be tried first.
- The gate needs Python packages for the build, through `uv`, which it needs already. In the sandbox of a run it loads them at its first use.
- The requirements can be drafted from the code, its tests and the README. Closed items are hints, not a source, as in [SC-073](https://github.com/xxthunder/shortcuts/blob/develop/docs/backlog/sc-073.md).

## References

- [shortcuts](https://github.com/xxthunder/shortcuts), by the author: the model, the site and the build to copy, in `ubproject.toml`, `conf.py`, `schemas.json` and `docs/traceability/`
- [sphinx-needs](https://sphinx-needs.readthedocs.io/), useblocks: requirements and their links in Sphinx
- [sphinx-codelinks](https://sphinx-codelinks.useblocks.com/), useblocks: needs from markers in the source code
- [sphinx-needs-trace](https://github.com/yanga-project/sphinx-needs-trace), yanga-project: totals, findings and the interactive trace graph with Cytoscape.js
