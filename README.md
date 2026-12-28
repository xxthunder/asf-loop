# asf-loop

A script that builds one refined backlog item without a human at hand and delivers it the way its
repository says, as a pull request or straight onto the default branch. One agent writes the tests,
another makes them pass, a third reviews, and the run ends on the repository's gate, never on an
agent's word. The agents run in a sandbox through
[Sandcastle](https://github.com/mattpocock/sandcastle).

It is part of the Agentic Software Forge, whose shared part is
[zettelkasten-template](https://github.com/xxthunder/zettelkasten-template). The backlog format
comes from the plugin `xxthunder-dev-skills` in
[xxthunder-agentic-skills](https://github.com/xxthunder/xxthunder-agentic-skills), whose skill
`closed-loop` this script is meant to replace.

**Status**: design. There is no code yet; the work is in the [backlog](docs/backlog/README.md).

## License

[MIT](LICENSE)
