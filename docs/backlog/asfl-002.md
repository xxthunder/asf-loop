---
status: Open
priority: Low
component: "the sandbox, the README"
related: [ASFL-001]
---

# [ASFL-002] A run works on macOS too, in the Seatbelt sandbox

## Summary

As the author, I want the command to run on a Mac with the same protection for my keys, so that I can start a run from there too.

## Description

Until now the command starts only where Bubblewrap runs. macOS brings a sandbox of its own, Seatbelt, and Sandcastle supports it. The command uses it there instead of Bubblewrap, and the check of [ASFL-001g](asfl-001g.md) shows what it hides.

## Acceptance criteria

- [ ] On macOS the command and the check use Seatbelt without a setting by the author
- [ ] What the check of ASFL-001g shows for Bubblewrap holds in Seatbelt too, or the README names what Seatbelt does not hide
- [ ] On a macOS that Seatbelt does not support, the run does not start, with exit 2 and the reason
- [ ] The README says how to set up a Mac
- [ ] The check has passed on a Mac, and a real run on a throwaway repository has gone through there

## Scope decisions

- Split off from [ASFL-001g](asfl-001g.md) on 2026-12-29, because it needs a run on a Mac.
- Taken out of the epic [ASFL-001](asfl-001.md) on 2026-12-30: another developer is to build it in 2027, and the epic does not wait for it. It replaces [ASFL-001j](asfl-001j.md).

## Technical notes

- Sandcastle says not to rely on Seatbelt to keep an agent away from the macOS Keychain. Seatbelt needs macOS 14 or later.
