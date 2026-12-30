# Contributing

Thanks for your interest. This page leads from an idea to a merged change. The
[README](README.md) says what the command does, [docs/architecture.md](docs/architecture.md) how it is
built, [docs/adr/](docs/adr/README.md) why, and the [glossary](GLOSSARY.md) what the words mean.

## Start with an issue

Open a [GitHub issue](https://github.com/xxthunder/asf-loop/issues) and say what you miss or what goes
wrong. Wait for an answer before you write code: a change that does not fit the design cannot be merged,
however good it is.

When the idea is accepted, the author of this repository turns it into an item of the
[backlog](docs/backlog/README.md), which says when the work is done, and names its ID in the issue, for
example `ASFL-012`. You do not have to write the item.

A small correction, such as a typo or a wrong sentence in a document, needs no issue. Open a pull request
at once.

## Set up

You need the programs the [README](README.md#setup) names, except `claude`, `gh` and the token: the tests
replace them. Fork the repository, then:

```bash
git clone --recurse-submodules https://github.com/<you>/asf-loop.git
cd asf-loop
git remote add upstream https://github.com/xxthunder/asf-loop.git
scripts/gate
```

The gate installs the dependencies, checks the types and runs the tests. It has to be green before you
start. Where Bubblewrap cannot run, the tests that look into the real sandbox are skipped. Where neither Docker
nor Podman runs, those of the dev container are. The CI runs them for your pull request.

## Make the change

1. Fetch `upstream` and create a branch from `upstream/develop`.
2. Write the failing test first. The tests run the command as a whole, see `tests/`.
3. Make it pass, and keep the documents true in the same change.
4. Run `scripts/gate` until it is green.

[AGENTS.md](AGENTS.md) holds the rules for this repository. They are written for coding agents and hold
for people too, with two exceptions: you may name your branch as you like, and every change of yours comes
as a pull request, a document included.

## Open the pull request

- Open it against `develop` and name the issue. Say what changes and how you tested it.
- Write commit messages in the form of [Conventional Commits](https://www.conventionalcommits.org), for
  example `fix: keep the log of a stopped run (ASFL-012)`. A small correction has no ID.
- Rebase onto `upstream/develop` instead of merging it into your branch.

A pull request is merged when the CI is green and the author of this repository has reviewed it. Please
do not put private host names, addresses or keys into code, tests or logs: this repository is public.

Your contribution is published under the [MIT licence](LICENSE).
