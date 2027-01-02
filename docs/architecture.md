# Architecture

How the command is built today. The [README](../README.md) says how to use it, the
[backlog](backlog/README.md) what is planned. Words such as run, stop and base are defined in the
[glossary](../GLOSSARY.md).

## Purpose

The command builds one backlog item of a target repository without a human at hand and delivers it as a
pull request. A script decides the order of the steps and when the run ends. Agents do the work, and
the target repository's gate decides whether it is good.

## System context

```mermaid
flowchart LR
    author["Author<br/>or an assistant on the author's word"]
    loop["asf-loop"]
    target["Target repository<br/>on the author's machine"]
    origin["origin<br/>the remote of the target repository"]
    forge["Forge<br/>for example GitHub"]
    claude["Claude"]

    author -->|starts with an item ID| loop
    loop -->|adds branch, worktree and logs| target
    loop -->|reads the default branch, pushes| origin
    loop -->|opens the pull request| forge
    loop -->|gives the work to agents of| claude
    author -->|reviews and merges| forge
```

Everything the command has to know about a target repository, it reads from there: the item from the
backlog in `docs/backlog/`, the gate and the delivery from the repository's rule file. It reads them
from the default branch of `origin`, never from the author's checkout.

## Containers

Single container: one command, started for one run, with nothing that keeps running. A second command,
`npm run check-sandbox`, checks the sandbox on the author's machine. Both use the components below.

## Components

```mermaid
flowchart TB
    start["Start"]
    build["Build"]
    delivery["Delivery"]
    agent["Agent"]
    gate["Gate"]
    protection["Protection"]
    log["Review log"]
    steps["Steps"]
    clone["Delivery clone"]
    sandbox["Sandbox"]
    check["Sandbox check"]

    plugin["Scripts of xxthunder-dev-skills<br/>(submodule)"]
    rubric["General rubric of zettelkasten-template<br/>(submodule)"]
    sandcastle["Sandcastle<br/>(library)"]
    devcontainers["@devcontainers/cli<br/>(program)"]

    start -->|hands the run to| build
    build -->|hands the commit to| delivery
    build --> agent
    build --> gate
    build --> clone
    build --> protection
    build --> log
    start --> steps
    build --> steps
    delivery --> steps
    agent --> steps
    gate --> steps
    sandbox --> steps
    protection --> clone
    delivery --> clone
    delivery --> protection
    gate --> sandcastle
    start --> sandbox
    check --> sandbox
    check --> agent
    agent --> sandcastle
    sandbox --> sandcastle
    sandbox --> devcontainers
    start --> plugin
    delivery --> plugin
    start --> rubric
```

An arrow without words means "uses". [`main.ts`](../src/main.ts) is the command itself: it finds the token
first, then calls Start, Build and Delivery in this order. It hands them the Steps, creates the delivery clone,
closes the sandbox before the delivery, handles an interrupt, and turns the outcome into messages and the exit
code.

| Component | Files in `src/` | Responsible for |
| --- | --- | --- |
| Start | `start.ts`, `checkout.ts` | What has to hold in the target repository before a run starts: finds the default branch, reads item, gate, rubrics and delivery, sets the item to In Progress, creates branch and worktree, and opens the sandbox |
| Build | `build.ts` | The order from the gate on the base to the gate on the finished work, the verdict on each gate, the review rounds and the fix rounds |
| Agent | `agent.ts`, `prompts.ts`, `prompts/` | Starts Claude Code with the prompt of its role, or continues its session with the prompt of a review round or a fix round, reads the answer, commits what the tester or the implementer left uncommitted, restores files in the worktree and resets it after a review and around a gate, passes on what the agent says and its calls of Bash, WebSearch, WebFetch, Agent and Skill, the only ones that Sandcastle reports |
| Protection | `protection.ts` | Which of the implementer's changes have to be undone, and which files are CI files |
| Review log | `review-log.ts` | Writes down what came of each turn of the implementer, of each review and of the gate after them |
| Steps | `steps.ts` | Numbers the steps of a run, says on the terminal when each begins and ends, and writes the log of each and the run log into the author's checkout, with the token masked. Names the command that follows the run |
| Gate | `gate.ts` | Runs the gate of the target repository in the sandbox of the agents, and passes on its command, output and exit code |
| Sandbox | `run-sandbox.ts`, `sandbox.ts`, `dev-container.ts`, `definition.ts`, `network.ts` | Chooses the dev container or Bubblewrap, refuses a definition that could show the author's keys, creates and removes the container, and says which proxy and certificate settings go in. Passes on what the tool for dev containers says, and refuses a sandbox that shows the logs |
| Delivery clone | `clone.ts` | The script's own copy of the repository, which no sandbox sees: takes over the agents' commits and folds them into one |
| Delivery | `pull-request.ts`, `evidence.ts` | Writes the evidence package, pushes the commit and opens the pull request. After a refusal it says which command is left to run |
| Sandbox check | `check-sandbox.ts`, `sandbox-probe.ts` | Shows on the author's machine that the sandbox hides the keys |

The other files are helpers: `backlog.ts` reads and changes items through the plugin's `backlog.py`,
`rules.ts` reads the lines in the rule file and finds the rubric of the repository, `rubric.ts` reads the
general one, `token.ts` finds the token for Claude and masks it in what the run shows or keeps,
`secrets.ts` tells by its name whether a variable holds a key, `exec.ts` runs programs, `files.ts` helps with
files and folders, `text.ts` makes what an agent wrote safe to stand in a text of the script.

[Sandcastle](https://github.com/mattpocock/sandcastle) starts the agents and provides the Bubblewrap sandbox.
[`@devcontainers/cli`](https://github.com/devcontainers/cli) creates a dev container; it runs as a program of
its own, and nothing here is built on its inside. One
submodule brings two scripts of the plugin: `backlog.py` for the items, and `host.py`, which opens the
pull request at the forge. The other one brings the general rubric.

## Key flows

### A run

```mermaid
flowchart TD
    call(["Command with an item ID"]) --> check{"Can the run start?"}
    check -->|no| notStarted(["Not started: exit 2"])
    check -->|yes| pull["Set the item to In Progress,<br/>create branch, worktree and sandbox,<br/>push the default branch"]
    pull -->|fails| notStarted
    pull --> baseGate{"Gate on the base"}
    baseGate -->|red| stopped(["Stop: exit 1"])
    baseGate -->|green| tester["Tester writes the failing tests"]
    tester -->|asks or fails| stopped
    tester --> redGate{"Gate on the tests"}
    redGate -->|green| stopped
    redGate -->|red| implementer["Implementer makes them pass"]
    implementer -->|asks or fails| stopped
    implementer --> undo["Undo its changes to protected files"]
    undo -->|fails| stopped
    undo --> fold["Fold tests and code into one commit"]
    fold -->|nothing to deliver| stopped
    fold --> review["Reviewer reads the change,<br/>then the worktree is reset"]
    review -->|fails| stopped
    review -->|no findings, or two rounds done| lastGate{"Gate on the files of that commit"}
    lastGate -->|green| deliver["Push the branch,<br/>open the pull request"]
    deliver -->|refused| stopped
    deliver --> delivered(["Delivered: exit 0"])
    review -->|findings| reviewRound["Review round: implementer,<br/>undo and fold as above"]
    reviewRound --> review
    lastGate -->|red| fixRound["Fix round: implementer,<br/>undo and fold as above"]
    fixRound --> lastGate
    lastGate -->|red after two rounds| stopped
```

- **Can the run start?** The repository has a dev container the run accepts, or Bubblewrap works; there is a token
  for Claude, the item is a story that is Open or In Progress, the repository names its gate and a known delivery, a
  rubric it names is a file in it, the submodules of asf-loop are there, and no branch or worktree of an earlier run
  is in the way.
- **Setting the item to In Progress** is a commit on the default branch. It is pushed as the last part of
  the start, after the dev container is there, so that whatever fails before leaves the remote as it was. An
  item that is already In Progress needs no commit and no push.
- **The start looks at the default branch again right before that**, for an Open item and for one In Progress,
  because the start can take its time. When only other items of the backlog have changed, for example because
  another run has pushed the pull of its item, the branch and the worktree go onto the new tip, for an Open
  item with its pull made again on top. That is the base then. After any other change, one to the item itself
  or another name of the default branch included, the run does not start and says to start it again. A reset is
  judged by what it changes, like any other move: one that drops only changes to other items lets the run go on.
  The pull is pushed only onto the tip that was looked at, so it never puts back what somebody has dropped. When
  the push fails, the start looks once more: the remote can have taken the pull all the same, and the run goes on
  then. A change after the start is not looked at.
- **The start reads from a temporary worktree that holds only what it needs**: the backlog, the rule file, the
  gate script, the rubric, and what links among them lead to. Its size does not depend on that of the
  repository.
- **An interrupt during the start** takes everything back except the logs, and the run is not
  started. Once the remote has taken the pull of an Open item, the start is not given up any more, and an interrupt
  is a stop, as it is later. For an item In Progress, the last look at the default branch is that point. Each thing
  is taken back on its own, and the message names the reason of the start first. What cannot be taken back, the
  worktree or the branch, follows in lines `left behind: ...` with the reason of each. For a dev container that
  cannot be removed, `warning: the dev container may be left; ...` stands before the message, with the command that
  finds it. Only `main.ts` listens to signals: it takes away the listeners of Sandcastle, which would end the process
  before anything is taken back. What Sandcastle cleans up when the process exits stays.
- **The gate runs three times, and once more for each fix round**, in the worktree and the sandbox of the
  agents. Before each gate the script puts the worktree on the commit to judge, as it does after a review, so
  a file that is not committed cannot make it green. Afterwards it does the same again, so that nothing the
  gate changed gets into the work. When that does not work, the run stops. Files that git ignores stay: what
  the first gate installs or builds is there for every agent and every later gate.
  [ADR-0007](adr/0007-the-gate-runs-in-the-agents-worktree.md) says what this costs.
- **The files the gate was green on are those that are pushed.** The delivered commit has the files of the
  implementer's last commit, and the gate judged that one.
- **The start brings `origin/<default branch>` up to date** in the author's repository, because agents and gate
  compare with it.
- **The gate has to be red after the tester.** Otherwise the new tests show nothing.
- **Every agent gets the author's rules for building** (`prompts/rules.md`) as a part of its prompt, because
  the sandbox does not show it the author's own instructions. The rules of the target repository, and the
  way its code and tests are already written, come first where they differ.
- **The implementer's changes to protected files are undone** before the reviewer reads and before the
  gate runs. Protected are every file the tester changed, every file the gate command names by its path from
  the root of the repository, and the CI files. The [README](../README.md#limits) names what this leaves open.
  Each is again as the tester's commit has it, so one the implementer added is gone. When one side of a
  rename is protected, both sides are undone. So is what stands in the way of a restored file, such as a
  file in the place of its folder. Everything else the implementer did stays.
- **What to undo is decided in the delivery clone**, from the commits alone. The files are restored in the
  sandbox, because an agent can write to the worktree. Then the script fetches again and compares again:
  when a protected file still differs, the run stops.
- **The reviewer reads the whole change** before the gate decides, in a session of its own. Its prompt holds
  the general rubric, names the item and the rubric of the repository, and gives the command that shows the
  diff from the base to the implementer's commit. The rubric of the repository is the file its `Rubric` line
  names, else `docs/rubric.md`, else `CONTRIBUTING.md`, else none.
- **What the implementer says is a claim for the reviewer**: its commit message and its doubts stand in the prompt
  as quotes. The reviewer settles a doubt, makes it a finding or passes it on.
- **Findings go back to the implementer**, whatever their severity, for at most two review rounds. In a round
  the implementer gets the findings as a quote and the changes that were undone, in its own session. Its
  changes to protected files are undone, its work is folded, and the reviewer reads again, in the session it
  had. It gets the diff since its last review next to the whole one, the new commit message and the new
  doubts, and says how each finding was resolved. An implementer that holds a finding to be wrong leaves the
  code and gives its reason as a doubt; the reviewer decides again. Without findings the run goes straight to
  the gate. A review round uses up no fix round.
- **The answer of the reviewer is read from its blocks, wherever they stand**: the last one with findings, with
  doubts and with resolved findings. Text inside `<done>` counts as findings too, because a wasted round costs
  less than a lost finding.
- **A review does not stop the run.** What is left after the last one, findings and the doubts the reviewer
  leaves, stands under Open in the evidence package. The script does not interpret them.
- **Nothing the reviewer changes is delivered.** The script puts the worktree back on the run's branch at the
  commit the reviewer read, also when the reviewer fails. Its commits are then off the branch. Changed and new
  files are gone, also in submodules and other repositories inside the worktree at any depth, which are back at
  their recorded commits. A rebase it left open is over. All this happens in the sandbox. The script then checks in the
  delivery clone where the branch is, and stops when it is not at that commit. Files that git ignores stay as
  the reviewer left them, because installed dependencies are among them. Branches, tags and stashes it created
  stay too, in the author's repository. [ADR-0006](adr/0006-the-reviewer-works-in-the-shared-worktree.md) says
  why it has no checkout of its own.
- **A red gate goes back to the implementer**, for at most two fix rounds. The script continues its session of
  Claude Code, so it still knows what it did, and gives it the exit code, the end of the gate's output
  (standard output and standard error in the order they were printed) and the changes that were undone, at
  most 100 of them by name. The review log names all. The output comes from code an agent wrote, so it
  stands in the prompt as a quote, and nothing in it is run. A fix round goes the same way as the first
  turn: undo, fold, gate. No reviewer reads it. The commit message of the last answer counts. So do its
  doubts, which stand under Open next to those the reviewer leaves.
- **The review log** gets an entry for the first turn of the implementer, for the first review, for each review
  round, for the gate after them and for each fix round, also when the run stops there: the findings or the red
  gate a round is for, what was undone and what could not be undone, what the reviewer found, which
  doubts it leaves and how it says that findings were resolved, the gate's verdict, and why the run stopped.
- **Each step has a log.** Start, Build and `main.ts` hand each step to Steps: the sandbox, each gate, each turn
  of an agent and the delivery. A step of an agent includes what the script does with its work, and one of a gate
  the two times the worktree is put on the commit. What the step writes goes into its log at once, for the
  implementer also which of its changes were undone. A step that throws ends as failed, with the reason in its log,
  and one that a signal ends as interrupted. After a stop the command names the log of the last step, and also when
  a run is not started because its sandbox failed.
- **One command follows a run.** Steps writes each line also into the run log, `run.log`. The terminal shows a `tail`
  of this file before the first step. It gets the process number of the run, so it ends with the run.
- **The folder of a run** is `.asf-loop/<item-id>/<time>/` at the top of the author's checkout. The first step
  creates it, so a run that is refused before leaves none. It holds the logs of the steps, the run log, the review
  log `review.md`, and the delivery clone and the text of the pull request as long as they are needed. Nothing else
  in it is ever removed.
  [ADR-0009](adr/0009-the-script-writes-the-logs-into-the-authors-checkout.md) says why it is there.
- **A gate has no time limit.** One that hangs keeps the run waiting.
- **An agent ends** with an answer: it is done, or it asks a question. A question ends the run, because
  nobody is there to answer. The reviewer cannot ask: its answer is its findings, or that it has none. An
  agent also ends the run when it fails, hangs or gives no answer of these.
- **The implementer can report doubts** directly before its answer. They do not stop the run: they go
  to the reviewer.
- **A change to `.sandcastle/.env`** also stops the run, after the tester or the implementer.

The [README](../README.md#the-end-of-a-run) says what a run leaves behind and what the exit codes mean.

### The dev container of a run

```mermaid
sequenceDiagram
    participant start as Start
    participant remover as Remover
    participant tool as @devcontainers/cli
    participant engine as Docker or Podman
    start->>remover: starts it, with the label of the run
    start->>tool: read-configuration
    tool-->>start: the definition, alone and merged with image and features
    start->>start: refuses what could show keys
    start->>tool: up
    tool->>tool: initializeCommand, outside
    tool->>engine: build and run, through a script that adds mounts, variables and network
    tool->>engine: create commands
    start->>tool: exec, once, for the variables of the definition
    start->>engine: exec, for each agent and gate
    start->>remover: closes its input
    remover->>engine: removes what has the label
    opt the run left files of another user
        remover->>engine: run, a short container that gives them to the author
    end
    start->>start: warns when some are still left
```

- **The tool interprets the definition.** The script reads its answer to refuse a run, and otherwise only adds
  to the command with which the tool starts the container. For this the tool gets a script in place of Docker or
  Podman, because its own option for mounts knows no read-only ones.
- **What the tool says goes into the log of the sandbox** as it comes, for every call. The output of the
  build and of the commands in the definition is in it. What the tool prints for programs, on standard output, stays
  out, because it can hold the variables of the container. The check of the sandbox has no log: it shows the end of
  what the tool said when the tool fails.
- **The tool runs only before the first agent.** It would read the definition from the worktree, where an agent
  can write. After that, each command goes straight to Docker or Podman, with the variables that the tool found.
- **The container sees** the worktree where the definition wants it, the git directory of the repository at its
  own path, with what Sandcastle protects there read-only, Claude Code and copies of the certificates.
- **The exit code of a command counts only when Docker or Podman and a line from inside agree on it.** Either one
  alone can be wrong: Podman can end with 0 when the container goes away, and an agent could write the line.
- **What a command leaves running is ended with it**, as Bubblewrap does it: every process that has the mark of
  the command among its variables. A process that takes the mark off stays until the container is removed.
- **The remover is a process of its own** that waits for the end of its input. So the container goes also when
  the command is killed. It finds the container by the label of the run, which no other container has, and tries
  until none is left. The tool has no command for this.
- **The remover gives files back**, after the container is gone, because nothing of this run can write then. What
  root in a container writes belongs to root on this machine too with Docker as usual, and the author could not
  even delete it. When the run has left something of another user in the worktree or the git directory of the
  repository, a second container gives it to the author. What changed before the container was created does not
  count as left by the run, but the second container goes through the whole folders, so older files of others in
  them become the author's too. It changes the owner of a link and not of what the link points to, and leaves the
  group as it is.
- **The second container sees little**, because it is made from the image of the first one, which is not trusted.
  It has no network, and shows only the two folders and one file of the author, whose owner as seen inside is the
  right one with rootless Docker or Podman too. The folders have the same mounts in them as in the first
  container, as far as they are still there: what was read-only there is read-only here, and the folders above
  that cannot be renamed.
- **Giving files back can fail.** The second container gets three tries of at most two minutes. When files are left
  after that, the command warns and names the folders; how the run ends does not change. After an interrupt or a
  kill of a run that has started, the command does not wait for this: the files are given back a little later, and
  nobody warns.
- **The tool is started again when it says nothing for a minute.** It downloads a list from containers.dev and
  asks the registry of each feature without a time limit, and a proxy can hold that up. Reading the definition, any
  minute of silence counts, as the tool says a line for each feature before it asks. This holds until the tool
  cannot read the image at its registry: it then pulls the image without showing how far it is, and that may take
  as long as it needs. Creating, only the silence at the start counts, because a build can be silent for long. A try
  that is given up ends the tool and all it started, and is a line in the log. After three tries the run does not
  start.
- **The default branch can move while the container is created.** When the run goes onto the new tip, as
  [above](#a-run), the files change in the worktree that the container already shows. The definition is still
  the one it was created from, because a change to it is one after which the run does not start.

### The border of the sandbox

```mermaid
flowchart LR
    subgraph outside["Outside: the author's rights"]
        script["The script"]
        keys["The author's keys<br/>ssh, forge, ssh agent"]
        token["Token for Claude"]
        clone["Delivery clone"]
        origin["origin and forge"]
        logs["Logs of the run"]
    end
    subgraph inside["Sandbox of the run"]
        claude["Tester, implementer, reviewer<br/>with their sessions"]
        worktree["Worktree of the run"]
        gate["Gate"]
    end
    initialize["initializeCommand of a dev container,<br/>before the first agent"]

    script --> initialize
    token -->|as a variable| claude
    script -->|prompt| claude
    claude -->|answer| script
    claude <--> worktree
    worktree -->|commits, by git fetch| clone
    gate <--> worktree
    gate -->|exit code and output| script
    keys -->|used by git and the forge's program| script
    clone -->|push| origin
    script -->|writes| logs
```

| | Agents | Gate |
| --- | --- | --- |
| Token for Claude | yes, as a variable | not as a variable, see below |
| The author's keys | no, see below | no, see below |
| The logs of the run | no, see below | no, see below |
| Proxy and certificate settings | yes | yes |
| Can write to | the worktree, and commits and branches in the author's repository | the same |
| Home and `/tmp` | empty at first, or as the dev container has them; shared by all agents and gates of the run, gone afterwards; the home keeps the sessions of Claude Code for the rounds | the same |
| Network | open | open |

- **The target repository can let more in.** When its default branch has a `.sandcastle/.env`, Sandcastle
  fills the variables this file names from the environment of the command, for the agents and the gate.
  And what stands in its `.git/config` can be read inside. The [README](../README.md#the-sandbox) says
  what to keep out of it.
- **A definition of a dev container acts outside too.** Its `initializeCommand` runs with the author's rights,
  and so does the build of its image. Both happen once and as the base has them. Variables whose names say that
  they hold a key are not there for the definition.
- **With Bubblewrap, programs come from the machine.** The system folders and the folders on `PATH` can be read inside,
  not written. The rest of the author's home is not there.
- **An agent can write to the author's repository**, because a worktree shares its git directory. Sandcastle
  makes the configuration and the hooks there read-only. The script does not rely on that: after the
  first gate or agent has started, its own git works in the delivery clone and only fetches from the repository.
- **The configuration of the repository shows the address of `origin`** inside. An address with a password
  would show that too, so a run with one does not start.
- **Agents and gate share a home.** The script gives the token to the agents only, but a gate can find what an
  agent wrote down there.
- **No session of Claude Code is copied out of the sandbox**, because it can hold the token.
- **What an agent says is text.** The script quotes it in the pull request, in the review log and in the
  prompt of the next agent, and never runs it.
- **A path is text of an agent too.** The script passes it to git literally, and shows it with control
  characters and line breaks spelled out.
- **The token for Claude is masked** in the logs of the steps, in the run log, in the review log, in the messages of
  the run and in the output of the gate, before it is shown, kept or given to an agent. Nothing else is masked there.
  A log gets only whole lines, so that no part of a token is on the disk before the rest of it came. An agent can
  read the token, and nothing searches the files it commits.
- **No sandbox shows the logs.** They are in the author's checkout, and of the repository a sandbox shows only the
  worktree of the run and the git directory. Something else can still show the checkout, such as a folder on `PATH`
  that holds it. So the start asks inside, as soon as the sandbox is open, whether the folder of the run is there.
  When it is, or when the sandbox gives no answer, the sandbox is closed again and the run does not start.

## Glossary

See [GLOSSARY.md](../GLOSSARY.md).

## Decisions

Recorded as ADRs, see [docs/adr/README.md](adr/README.md).
