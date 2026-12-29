---
status: Open
priority: Medium
component: "`src/gate.ts`, `src/clone.ts`"
---

# [ASFL-001l] A run copies a large repository cheaply

## Summary

As the owner of a large repository, I want a run to copy it without filling the memory or repeating work, so that the size of my repository does not keep me from using the command.

## Description

The gate runs on a fresh checkout of the commit, so that no uncommitted or ignored file can make it green. That stays. But each run of the gate copies the whole history again, and the copy goes to the folder for temporary files. On many Linux machines that folder is in memory.

A run needs three such copies, and up to five with fix rounds. [ASFL-001h](asfl-001h.md) adds more for each task. Measured on 2026-12-29 with a repository of 2.6 GB of files and 650 MB of history: about 11 seconds for the history, 7 seconds for the files, and 3.3 GB of memory per copy, before the gate builds anything.

This has to be done before the first run on a large repository. [XAS-115](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/backlog/xas-115.md) does not need it.

## Acceptance criteria

- [ ] The checkout for the gate is in the folder of the run, next to the logs, and not in the folder for temporary files; it is removed after each gate, also at a stop
- [ ] A run of the gate does not copy the history again
- [ ] The gate still runs on a fresh checkout of exactly one commit: an uncommitted or ignored file cannot make it green
- [ ] Nothing the gate does in its sandbox can change the delivery clone or what is delivered; a test covers it
- [ ] A gate that reads the history, the tags or the default branch works as before
- [ ] The time and the space of a copy are measured before and after with a repository of at least 1 GB, and the result stands in this item

## Technical notes

- Sharing the objects of the delivery clone is one way. Hard links alone are not enough: a gate that can write to them could damage the delivery clone. The sandbox would have to see the objects read-only.
- A gate starts without the results of earlier builds. For a large repository the build can cost more than the copy. That is not a part of this story.
