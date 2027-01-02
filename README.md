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
installs the two that come with the system. A target repository with a dev container needs Docker or
Podman instead of Bubblewrap. A run also needs, on the `PATH`:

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

The agents and the gate run in a sandbox that hides your keys. When the target repository has a
[dev container](#dev-containers), that is a container of its own. Otherwise it is Bubblewrap, which shows
the programs of your machine and an empty home. The architecture shows
[what goes in and what comes out](docs/architecture.md#the-border-of-the-sandbox). The check shows that
this holds on your machine. Run it after the setup and after every update of Sandcastle:

```bash
npm run check-sandbox
```

This checks Bubblewrap. To check the dev container of a repository, name the path of your clone of it. The
check then takes the default branch of its `origin`, and also pushes there instead of to the `origin` of
asf-loop:

```bash
npm run check-sandbox -- <path of the repository>
```

It sets the sandbox up as a run does and tries to get at your keys from inside, once as the gate and
once as an agent. A small program takes the place of Claude Code, so the check spends no tokens. It
tries these things:

- To read each file in `~/.ssh` and the files where `gh`, git, `~/.netrc`, Claude Code and this
  command keep a password or a token.
- To reach your ssh agent.
- To push a new branch to that `origin`, with `git push --dry-run`. This
  signs in and changes nothing. The push has to succeed outside the sandbox, so you need the right to
  push there.
- To find a variable in the environment that does not belong there. A dev container has variables of its own,
  so there the check looks for the values of your tokens: of every variable whose name says that it holds one.

Each line begins with the result. The check prints no key and no token. For a dev container, standard error says
when its creation begins and ends, and after a failure the end of what the tool for it said.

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

The sandbox must not show the [logs](#the-logs) of the run. Bubblewrap shows every folder on `PATH`, so a run does not
start when your checkout, or a folder above it, is one of them: take it off `PATH`. Nor does it start when the
checkout is inside the git directory of its repository, as with a worktree in a bare one. The run asks inside the
sandbox before it goes on, also in a dev container.

The command starts only on Linux and WSL2, and without a dev container only where Bubblewrap runs. macOS and
native Windows are not supported.

A gate that starts containers does not run in the sandbox. The socket of Docker is not there. Podman
needs no socket, but it does not start there. To open the socket of either one would give an agent
everything that Docker or Podman can do. With Docker as usual, these are the rights of root on your
machine. With rootless Podman, they are your own rights, your keys included.

### Dev containers

A repository with a dev container is built in it. The run takes `.devcontainer/devcontainer.json`, else
`.devcontainer.json`, else the only `.devcontainer/<name>/devcontainer.json`, as the default branch has it.
The repository needs no change for this. The container belongs to the run alone: your own dev container is not
touched, and the container of the run is removed at its end, also when you interrupt the run.

[`@devcontainers/cli`](https://github.com/devcontainers/cli) creates the container with everything the
definition names: image or Dockerfile, features, user and the create commands. The Claude Code of your
machine is shown inside, read-only. The container needs `git` and a system that can start this Claude Code:
the same processor type, and probably glibc, which Alpine does not have.

A run does not start, and names the reason, when

- the definition or a feature asks for `mounts` or for `privileged`, or the definition uses Docker Compose
- `runArgs` or the options of `build` show the container more of your machine, such as `-v`, `--device` or
  `--pid`
- the definition, `runArgs` or a feature asks for a capability with which root can leave the container, such as
  `ALL` or `SYS_ADMIN`
- `workspaceMount` shows something else than the repository, or the image is built from a folder outside of it
- there are several definitions with a name and none without
- `.devcontainer` is a symbolic link or a submodule: a run follows none, so it would go on without the container
  you expect
- an entry directly in `.devcontainer` is a symbolic link or a submodule and no definition is found. Links to
  files inside the folder, such as a `devcontainer.json` that links elsewhere, work
- the container cannot be created, or `git` or Claude Code does not start in it. The run never uses
  Bubblewrap instead

What you have to know about it:

- **`initializeCommand` runs on your machine**, with your rights, once and as the default branch has it. The
  image is built there too. Start a run only in a repository that you trust that far. What either one leaves
  on your machine stays, also when the run does not start.
- **Variables that hold a key or a token** by their name, such as `GITHUB_TOKEN`, `SSH_AUTH_SOCK`, `DB_PASS` or
  `MYSQL_PWD`, are missing for the definition: `${localEnv:...}` is empty, and `initializeCommand` cannot sign in
  with them. A key in a variable with another name can get in through the definition. The check of the sandbox
  finds it when a variable whose name says that it holds a key has the same value.
- **Other rights inside the container**, such as `SYS_PTRACE` or a `securityOpt`, are given.
- **With Docker that runs as root**, a container is separated from your machine less well than with rootless
  Podman or Docker. When its user is root, what the run creates belongs to root until the container is
  removed. Then it is given to you, however the run ended. When there is something to give back, all older files of
  other users in the worktree and in the git directory of your repository become yours too, except what a run
  can only read, such as the hooks and the config of git. `warning: files of another user are left in <folder>`
  says that this has failed: you need the rights of root to change or delete them, for example with
  `sudo chown -R -h "$(id -u)" <folder>`. After you interrupt or kill a run that has started, this happens in the
  background, a little later, and no warning tells you when it fails.
- **A process that hides from the script**, for example one started with `sudo`, can go on after its agent has
  ended, until the container is removed. It could change files while the gate runs.
- **Behind a proxy**, the container gets the settings from above, and so do the create commands and the build
  of the image. When the proxy listens on `localhost`, the container shares the network of your machine,
  unless `runArgs` name another one. A program that ignores these variables does not know your CA: the image
  has to bring it then.
- **A name and published ports** in the definition are left out, because two containers cannot share them.
- **`postAttachCommand` does not run**, because nobody attaches.
- **The image stays** on your machine and is used again. The create commands run in full in each run.
- **A run that changes the dev container** still uses the old one, and says so in the pull request.

## Usage

```bash
src/main.ts <item-id> <path of its repository>
```

Start it in your clone of asf-loop; the path is that of your checkout of the target repository. A run first checks
the item, the repository and your machine. Then the terminal shows where the logs are, how to follow the run, and
each step as it begins and ends:

```text
logs: /home/you/shop/.asf-loop/shop-012/2027-01-02T15-28-57-032Z
follow: tail -n +1 -f --pid=4711 '/home/you/shop/.asf-loop/shop-012/2027-01-02T15-28-57-032Z/run.log'
step 1, sandbox: begins
step 1, sandbox: ready after 2 s
```

### Follow a run

Copy what stands after `follow:` into a second terminal on the same machine. It shows what the agents say and what
the gates print, as it comes: the steps so far, then each later one, and it ends when the run does. Ctrl+C there ends
only the following, not the run.

The command reads the run log, `run.log`, which has the lines of all steps in their order. For a run that is over,
open that file with `less` or `cat` instead: another program can have the process number of the run by then, and the
command would wait for its end.

The option `--pid` needs the `tail` of GNU, which the usual distributions of Linux have. Without it, leave the option
out and end the command with Ctrl+C.

### The steps

A run goes through these steps, and each one writes a log of its own. The number in the name of a log is the place
of the step in this run, so it differs with the rounds. These are the logs of a run with one review round and one
fix round:

| Step | What it does | Log |
| --- | --- | --- |
| Sandbox | Opens the sandbox: creates the dev container if the repository has one. After it, the command sets the item to In Progress on the default branch | `01-sandbox.log` |
| Gate on the base | Has to be green | `02-gate-base.log` |
| Tester | Writes the failing tests | `03-tester.log` |
| Gate on the tests | Has to be red | `04-gate-tests.log` |
| Implementer | Makes the tests pass. The command undoes what it changed in the tester's files, the gate script and the CI files | `05-implementer.log` |
| Reviewer | Reads the whole change: first whether it is what the item asks for, then how well it is built. It also judges the doubts of the implementer. Nothing it changes is delivered | `06-reviewer.log` |
| Review round, only with findings, at most two | The implementer gets the findings | `07-implementer-review-1.log` |
| | The reviewer reads the result | `08-reviewer-review-1.log` |
| Last gate | Has to be green | `09-gate-final.log` |
| Fix round, only after a red gate, at most two | The implementer gets the output of the gate | `10-implementer-fix-1.log` |
| | The gate runs again | `11-gate-fix-1.log` |
| Delivery | Pushes tests and code as one commit and opens the pull request. Its body says what changes, how it was tested and what is left | `12-delivery.log` |

The findings and doubts that are left after the last review stand in the pull request and do not stop the run.

The gate runs in the worktree of the agents, on exactly what is committed: before and after each gate, the
command takes back changed files and removes new ones. Files that git ignores stay. So the dependencies are
installed once in a run, by the create commands of the dev container, the first gate or what it calls, and a later
gate that installs them again only brings them up to date.

The item stays In Progress: merging the pull request and closing the item is up to you.

The item, the gate and the delivery count as the default branch of the remote `origin` has them. The
work gets the branch `feature/<item-id>-<slug>` and, next to your own checkout, the worktree
`<repository>.worktrees/<item-id>`. Your checkout gets only the folder `.asf-loop/` for the logs; its files stay as
they are.

### The end of a run

| Exit code | Meaning |
| --- | --- |
| 0 | The pull request is open. Its link is all there is on standard output |
| 1 | The run stopped. The message names the reason, and the line `log: ...` after it the log of the step the run ended in; after a red gate that stops the run, the output of the gate is on the terminal too. Nothing was delivered, unless the pull request alone was refused |
| 2 | The run did not start. The message says what is missing or in the way; in the repository nothing was changed. Once the run has begun to open the sandbox, the folder of its logs stays, and a line `log: ...` names the log of the sandbox when that failed. Where the branch or the worktree could not be taken back, further lines `left behind: ...` name what stays and why. For a dev container, `warning: the dev container may be left; ...` before the message names the command that finds it |

Branch and worktree stay after every run that started; remove them before the next run of the same item.

### The logs

The logs of a run are in `.asf-loop/<item-id>/<time>/` in your own checkout, and the command names this folder
before the first step and at the end. Git ignores it, without a change to your `.gitignore`. The logs stay until
you delete them. The token for Claude is masked in them, and nothing else is. Another key can be in a log, for example
one that stands in the address of `origin` as the user name, or that a command of the dev container prints. So look
through a log before you give it to others.

The folder holds:

- **The log of each step**, with the name from [the table of the steps](#the-steps). It begins and ends with a
  line that the terminal shows too: that the step begins, and what came of it after how many seconds. Each line has
  its time, in UTC. When the step failed, the reason is in it too. In between is what the step did:
  - Sandbox: which one it is. For a dev container, also what the tool that creates it says, with the output of the
    build and of the commands in the definition.
  - Agent: what it said and its calls of Bash, WebSearch, WebFetch, Agent and Skill. Reading and editing files is not
    in the log. For the implementer, also which of its changes were undone.
  - Gate: its command, all its output and its exit code.
  - Delivery: what was pushed and opened.
- **The run log**, `run.log`: the same lines again, of all steps one after the other.
- **The review log**, `review.md`, which comes with the first turn of the implementer. It says what
  was undone in each of its turns, what the reviewer found and left as doubts, how findings were resolved and what
  the gate said.
- **What is left to deliver**, only after a refused push or pull request. The message gives the command for it.

### Limits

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

### What a repository says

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
