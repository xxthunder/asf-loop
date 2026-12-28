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

**Status**: in progress. The command checks an item, sets it to In Progress and runs the gate on the
base. There are no agents yet, so every run stops there. The work is in the
[backlog](docs/backlog/README.md).

## Setup

It needs Linux or WSL2 with [Bubblewrap](https://github.com/containers/bubblewrap), Node.js 24 or
later, git and [uv](https://docs.astral.sh/uv/).

```bash
git clone --recurse-submodules https://github.com/xxthunder/asf-loop.git
cd asf-loop
npm ci
```

## Usage

```bash
src/main.ts <item-id> <path of its repository>
```

The item, the gate and the delivery count as the default branch of the remote `origin` has them. The
work gets the branch `feature/<item-id>-<slug>` and the worktree
`<repository>.worktrees/<item-id>`, both next to your own checkout, which stays as it is.

| Exit code | Meaning |
| --- | --- |
| 1 | The run stopped. The message names the reason; branch and worktree stay |
| 2 | The run did not start. The message says what is missing or in the way; nothing was changed |

A repository says in its `AGENTS.md`, or in its `CLAUDE.md` where it has no `AGENTS.md`, what the
command cannot know:

| Section | Line | Without it |
| --- | --- | --- |
| `Closed loop` | ``- **Gate**: `<command>` `` | an executable `scripts/gate`; without that, the run does not start |
| `Integration` | ``- **Delivery**: `pull-request` `` | `pull-request` |

The delivery `fast-forward` is known, but not supported yet.

## License

[MIT](LICENSE)
