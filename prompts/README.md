# Prompts

What the agents of a run are told.
[ADR-0005](../docs/adr/0005-the-prompts-live-here-and-no-plugins-in-the-sandbox.md) says why the prompts
live here.

- [tester.md](tester.md) and [implementer.md](implementer.md): one prompt per agent, for its first turn.
- [fix.md](fix.md): what the implementer gets in a fix round, in the same session as its first prompt.
- [rules.md](rules.md): the author's rules for building, for all agents. The script puts them where the
  prompt of a first turn says `{{RULES}}`.

## Borrowed parts

These ideas come from other projects. They are written here mostly in our own words.

| Source | Version | Licence | Taken over |
| --- | --- | --- | --- |
| [superpowers](https://github.com/obra/superpowers), `skills/test-driven-development/writing-good-tests.md` | 7.0.2 | MIT, Copyright (c) 2025 Jesse Vincent | `tester.md`: a test names the change that makes it fail, and that change is a bug, not a decision; expected values do not come from the code under test |
| [superpowers](https://github.com/obra/superpowers), `skills/subagent-driven-development/implementer-prompt.md` | 7.0.2 | MIT, Copyright (c) 2025 Jesse Vincent | `implementer.md`: the look at one's own work before the answer; asking rather than delivering bad work; reporting doubts about finished work |
| [mattpocock-skills](https://github.com/mattpocock/skills), `skills/engineering/tdd/tests.md` | 1.3.1 | MIT, Copyright (c) 2026 Matt Pocock | `tester.md`: behaviour through the public interface; expected values worked out by hand |
| [mattpocock-skills](https://github.com/mattpocock/skills), `skills/engineering/tdd/mocking.md` | 1.3.1 | MIT, Copyright (c) 2026 Matt Pocock | `tester.md`: replace only what lies outside the system |
