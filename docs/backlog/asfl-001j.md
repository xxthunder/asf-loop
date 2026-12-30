---
status: Superseded (2026-12-30)
priority: Medium
component: "the sandbox, the README"
blocked_by: [ASFL-001g]
---

# [ASFL-001j] A run works on macOS too, in the Seatbelt sandbox

Replaced by [ASFL-002](asfl-002.md), which stands outside the epic.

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

Decided by the author on 2026-12-29: split off from [ASFL-001g](asfl-001g.md), because it needs a run on a Mac.

## Technical notes

- Sandcastle says not to rely on Seatbelt to keep an agent away from the macOS Keychain. Seatbelt needs macOS 14 or later.
