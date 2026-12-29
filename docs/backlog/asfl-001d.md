---
status: Open
priority: Medium
component: "the command, the prompts of the tester and the implementer"
blocked_by: [ASFL-001c]
---

# [ASFL-001d] An implementer can dispute a test, and a fresh tester decides

## Summary

As the author, I want an implementer that holds a test to be wrong to say so and a fresh tester to decide, so that a wrong test does not force wrong code.

## Description

The implementer gets a third answer beside done and a question of scope: it disputes a test, with a reason. A tester that did not write the test decides. It corrects the test, or rejects the dispute with a reason, and the implementer goes on from there. After two exchanges without agreement the run stops.

Until then the prompt of the implementer tells it to ask when a test contradicts the item or another test, and the question ends the run. That case moves from the question to the dispute.

A dispute has its own count and uses up no fix round of the gate.

## Acceptance criteria

- [ ] A disputed test goes to a fresh tester together with the implementer's reason
- [ ] A corrected test is protected from the implementer like every other file of the tester
- [ ] After a rejected dispute the implementer gets the reason and goes on
- [ ] A dispute still open after two exchanges stops the run with exit 1, with branch and worktree in place
- [ ] Tests cover a corrected test, a rejected dispute that ends in a delivery, and the stop
- [ ] The review log names each dispute and how it ended
