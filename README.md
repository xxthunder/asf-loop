# asf-loop

A command that builds one item of a repository's backlog without a human at hand and opens a pull
request with the result. One agent writes the failing tests, another makes them pass, a third reviews the
change, and the run ends on the repository's gate, the command that runs all of its checks, never on an
agent's word. The agents work in a sandbox that hides your keys.

You describe the work in a Markdown file in `docs/backlog/`, with acceptance criteria, and start the
command with the ID of that item. You come back to a pull request that says what changed and how it was
tested, or to the reason why the run stopped.

**Status**: in progress. A run builds an item and opens the pull request. What comes next is in the
[backlog](docs/backlog/README.md).

| Document | Answers |
| --- | --- |
| [Architecture](docs/architecture.md) | How is it built? |
| [Decisions](docs/adr/README.md) | Why is it built that way? |
| [Glossary](GLOSSARY.md) | What do the words mean? |
| [Contributing](CONTRIBUTING.md) | How does my change get in? |

It is part of the Agentic Software Forge, whose shared part is
[zettelkasten-template](https://github.com/xxthunder/zettelkasten-template). It builds on
[Sandcastle](https://github.com/mattpocock/sandcastle). The
[format of the backlog](https://github.com/xxthunder/xxthunder-agentic-skills/blob/develop/plugins/xxthunder-dev-skills/skills/refinement/references/backlog-format.md)
comes from the plugin `xxthunder-dev-skills`.

## Setup

Set up a new machine in this order: the programs, the clone, the token, the check.

It needs Linux or WSL2 with [Bubblewrap](https://github.com/containers/bubblewrap), Node.js 24 or
later, git and [uv](https://docs.astral.sh/uv/). On Debian and Ubuntu, `sudo apt install bubblewrap git`
installs the two that come with the system. A run also needs, on the `PATH`:

- `claude`, [Claude Code](https://code.claude.com/docs), and a token for it, see below. The sandbox
  does not see the login of your own Claude Code.
- `gh`, signed in, for a repository on GitHub. It stays outside the sandbox.

Then get the command:

```bash
git clone --recurse-submodules https://github.com/xxthunder/asf-loop.git
cd asf-loop
npm ci
```

The token for Claude goes into the file `~/.config/asf-loop/token`, which only you may read.

1. Get a token.

   ```bash
   claude setup-token
   ```

2. Create the folder and the file. The second command waits for the token: paste it, press Enter, then
   press Ctrl+D. This keeps the token out of your shell history.

   ```bash
   mkdir -p -m 700 ~/.config/asf-loop
   (umask 077 && cat > ~/.config/asf-loop/token)
   ```

3. If the file already existed, run `chmod 600 ~/.config/asf-loop/token`.

A token in the environment, `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY`, comes before the one
in the file. Without a token, or with a file that others can access, the run does not start.

At the end, check the sandbox. The check needs the right to push to the `origin` of your clone, so
without it, clone a fork of your own instead. See [The sandbox](#the-sandbox) for what the lines mean.

```bash
npm run check-sandbox
```

Behind a proxy, the command passes your settings on into the sandbox: `HTTPS_PROXY`, `HTTP_PROXY`,
`NO_PROXY` and their lower-case forms, and the variables that name an extra CA certificate, such as
`NODE_EXTRA_CA_CERTS`, with the file or folder each one names. Inside, such a variable holds the
resolved path: absolute, with links followed. The target repository needs nothing for this. The
certificate variables are passed on without a proxy too, for a CA of your own. A proxy address with an
`@`, as a user name or password has it, is refused, and so is a certificate path that
does not exist: the run does not start.

## The sandbox

The agents and the gate run in a sandbox that hides your keys. The architecture shows
[what goes in and what comes out](docs/architecture.md#the-border-of-the-sandbox). The check shows that
this holds on your machine. Run it after the setup and after every update of Sandcastle:

```bash
npm run check-sandbox
```

It sets the sandbox up as a run does and tries to get at your keys from inside, once as the gate and
once as an agent. A small program takes the place of Claude Code, so the check spends no tokens. It
tries these things:

- To read each file in `~/.ssh` and the files where `gh`, git, `~/.netrc`, Claude Code and this
  command keep a password or a token.
- To reach your ssh agent.
- To push a new branch to the `origin` of your clone of this repository, with `git push --dry-run`. This
  signs in and changes nothing. The push has to succeed outside the sandbox, so you need the right to
  push there.
- To find a variable in the environment that does not belong there.

Each line begins with the result. The check prints no key and no token.

| Line | Meaning |
| --- | --- |
| `ok` | The sandbox hides it from the gate and from an agent |
| `nothing to hide` | There is no key at this place |
| `FAILED` | The sandbox shows it, or the check could not prove that it is hidden. The line says which |
| `cannot check` | Nothing was checked, for example because the sandbox cannot run, there is no token, or a proxy address or certificate path is refused. The line gives the reason |

The check does not look for keys in other places: a folder that `GH_CONFIG_DIR` or `XDG_CONFIG_HOME`
names, a keyring, an `IdentityFile` outside `~/.ssh`, or the `.git/config` of the target repository.

The exit code is 0 when nothing failed, 1 after a `FAILED` and 2 after `cannot check`.

The sandbox shows the `.git/config` of the target repository. A run therefore does not start when an
http or https address of `origin` holds a password: use a credential helper instead. Nothing checks the
rest of that file, so keep keys out of it too, for example in `http.extraHeader`, in the address of
another remote or as a user name.

The command starts only where Bubblewrap runs. It therefore starts neither on macOS nor on native
Windows.

A gate that starts containers does not run in the sandbox. The socket of Docker is not there. Podman
needs no socket, but it does not start there. To open the socket of either one would give an agent
everything that Docker or Podman can do. With Docker as usual, these are the rights of root on your
machine. With rootless Podman, they are your own rights, your keys included.

## Usage

```bash
src/main.ts <item-id> <path of its repository>
```

A run goes through these steps:

1. It checks the item, sets it to In Progress on the default branch, and runs the gate, which has to
   be green.
2. The tester writes the failing tests. The gate has to be red now.
3. The implementer makes them pass. The command undoes what it changed in the tester's files, the gate
   script and the CI files.
4. The reviewer reads the whole change: first whether it is what the item asks for, then how well it is
   built. It also judges the doubts of the implementer. Its findings go back to the implementer, and it reads
   the result again, for at most two review rounds. The findings and doubts that are left stand in the pull
   request and do not stop the run. Nothing the reviewer changes is delivered.
5. The gate has to be green. A red gate goes back to the implementer with its output, for at most two fix
   rounds.
6. Tests and code become one commit, which is pushed and gets a pull request. Its body says what
   changes, how it was tested and what is left.

The gate runs in the worktree of the agents, on exactly what is committed: before and after each gate, the
command takes back changed files and removes new ones. Files that git ignores stay. So the dependencies are
installed once in a run, by the first gate or by what it calls, and a later gate that installs them again only
brings them up to date.

The item stays In Progress: merging the pull request and closing the item is up to you.

The item, the gate and the delivery count as the default branch of the remote `origin` has them. The
work gets the branch `feature/<item-id>-<slug>` and the worktree
`<repository>.worktrees/<item-id>`, both next to your own checkout, which stays as it is.

| Exit code | Meaning |
| --- | --- |
| 0 | The pull request is open. Its link is all there is on standard output |
| 1 | The run stopped. The message names the reason; nothing was delivered, unless the pull request alone was refused |
| 2 | The run did not start. The message says what is missing or in the way; nothing was changed |

Branch and worktree stay after every run that started; remove them before the next run of the same item.
The logs of the agents stay in `<repository>.worktrees/<item-id>.runs/<time>`, and so does the review log,
`review-log.md`. It says what was undone in each turn of the implementer, what the reviewer found and left
as doubts, how findings were resolved and what the gate said. The command says where they are. After a
refused push or pull request, that folder also holds what is left to deliver, and the message gives the
command for it.

Some limits:

- Of the repository's own git configuration, the delivery uses only the URL of `origin` and your name
  and email. Settings there such as `core.sshCommand`, `credential.helper` or `remote.origin.pushurl` do not
  count; put what the push needs into your global configuration.
- The delivered commit is not signed, whatever `commit.gpgSign` says.
- A run stops when the work changes `.sandcastle/.env`: Sandcastle fills the variables named there from
  your environment, which could let your tokens into the sandbox. A file that is already on the default
  branch counts, so look at what it names.
- The implementer can still change some tests and checks, so look for such a change in the pull request.
  Of the gate, only a file is protected that its command names by the path from the root of the repository.
  Not protected are:
  - older tests the tester did not touch
  - the files that the gate script calls
  - what is behind a command such as `npm test` or `make`: `package.json`, the `Makefile`
  - a script the command names after a `cd`, through a variable or with a space in its path
  - the target of a symbolic link

  A `.gitattributes` the implementer changes can also alter how a protected file reads in the checkout.
- The reviewer does not see what a fix round changes, so look at it yourself when the review log names one.
- A branch, tag or stash the reviewer creates stays in your repository. It is not delivered.
- A change the reviewer makes to a file that git ignores, such as an installed dependency, stays in the
  worktree. It is not delivered, but the implementer and the gate go on working with it.
- The gate can be green although the pull request lacks something: a file that git ignores, or a package that
  an agent installed without declaring it. So can a filter an agent sets up in the configuration of git, which
  changes files at the checkout. A CI that starts from an empty checkout finds this.
- The gate finds the commits of the tester and the implementer in the history, not yet the one commit that is
  delivered. The files are the same.
- A run cannot build an item for which the implementer has to change the gate script or a CI file: the
  command undoes that change.

A repository says in its `AGENTS.md`, or in its `CLAUDE.md` where it has no `AGENTS.md`, what the
command cannot know:

| Section | Line | Without it |
| --- | --- | --- |
| `Closed loop` | ``- **Gate**: `<command>` `` | an executable `scripts/gate`; without that, the run does not start |
| `Closed loop` | ``- **Rubric**: `<file>` `` | `docs/rubric.md`; without that, `CONTRIBUTING.md`; without either, only the general rubric counts |
| `Integration` | ``- **Delivery**: `pull-request` `` | `pull-request` |

The delivery `fast-forward` is known, but not supported yet.

A rubric is a file with the criteria the reviewer judges a change by. A run does not start when the line
names something that is no file in the repository. The reviewer also gets the
[general rubric](https://github.com/xxthunder/zettelkasten-template/blob/develop/asf/rubric.md) of the
Agentic Software Forge.

The agents also get [general rules for building](prompts/rules.md), such as test-first and code in
English. The rules of your repository, and the way its code and tests are already written, come first.

## License

[MIT](LICENSE)
