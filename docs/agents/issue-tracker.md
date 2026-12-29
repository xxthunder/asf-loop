# Issue tracker: the backlog in `docs/backlog/`

Issues, specs and tickets of this repository are backlog items: one Markdown file per item in
`docs/backlog/`, prefix `ASFL`. `.scratch/` is not used. A GitHub issue is only the way in for people
from outside, see [CONTRIBUTING.md](../../CONTRIBUTING.md): the author turns an accepted one into an item.

The rules are those of
[xxthunder-agentic-skills](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/docs/agents/issue-tracker.md):
read that file in full before writing an item. It says which section of a spec or a ticket goes
into which chapter of an item, how a ticket names its blockers, and that every new item starts as
`Open` whatever a skill says about `ready-for-agent`. Read `ASFL` where it says `XAS`.

One thing differs: the script `backlog.py` is not in this repository. Run it from a checkout of
`xxthunder-agentic-skills` and name this backlog with `--dir`:

```bash
uv run <xxthunder-agentic-skills>/plugins/xxthunder-dev-skills/scripts/backlog.py --dir <asf-loop>/docs/backlog <command>
```
