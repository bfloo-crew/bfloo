# Contributing

Thanks for helping with Bfloo. This page covers where to ask, issues, how to find work, what you
need, how a change gets in, the checks it passes, the sign-off every commit carries, how to work
with AI tools, and who maintains the project and how fast they reply.

## Where to ask

- **A question or an idea:** [GitHub Discussions](https://github.com/bfloo-crew/bfloo/discussions),
  in **Q&A** for a question and **Ideas** for an idea. A question is not a bug, and an idea is not
  yet work to do: Discussions is where either gets talked through, and an idea a maintainer agrees
  with becomes an issue.
- **A bug, a feature request with the problem it solves, or work that has been agreed:** an issue,
  from one of the forms.
- **A security problem:** never an issue, a discussion or a pull request: see
  [SECURITY.md](SECURITY.md).

[SUPPORT.md](SUPPORT.md) says the same for someone who only uses the Bfloo CLI.

## Issues

An issue is for a bug, a feature request, or agreed work. It starts from one of the forms, which
ask for what's needed to act on it, such as a way to reproduce a bug or the problem a feature would
solve. If you aren't sure whether something is a bug, or an idea is still taking shape, ask in
Discussions first.

## Finding work

The work of the Bfloo CLI is on one public board, the
[Bfloo roadmap](https://github.com/orgs/bfloo-crew/projects/18). Each card is an issue, and its
column says where it stands: Backlog, Planning, Ready, In progress, In review, Done.

The board has these views:

- **Board:** the whole kanban.
- **Current sprint:** what the maintainers plan to work on this week. A sprint is one week, Monday
  to Sunday, and a sprint is a plan, not a promise.
- **Roadmap:** the cards over time.
- **Contribute:** open cards labelled `help wanted` or `good first issue` that nobody is assigned
  to. Start here.
- **Triage:** new cards no maintainer has looked at.
- **My items:** the cards assigned to you.
- **Recently shipped:** what has just gone out.
- **All cards:** everything, filterable.

Labels show where an issue stands:

- `help wanted`: the plan is agreed and nobody is on it. Take it.
- `good first issue`: small and safe, kept for people who are learning the project. AI agents do
  not take these (see Working with AI tools).
- `needs decision`: a maintainer must agree its plan or settle its decisions before anyone builds
  it. Join the conversation on the card, but don't start the code.
- `needs triage`: new, and no maintainer has looked at it yet.
- `needs reproduction`: it can't move until someone can reproduce it.
- `blocked`: it waits on something else.
- `breaking`: it changes something users rely on.
- `bug`, `enhancement`, `documentation`, `dependencies`: what kind of change it is.
- `question`: a question rather than a change.
- `duplicate`: already reported elsewhere.
- `wontfix`: not planned.
- `ai-needs-explanation` and `ai-guidelines-not-met`: see Working with AI tools.

**Taking a card.** Comment on the issue that you are on it, and a maintainer assigns it to you.
Then open a draft pull request early, so others can see the work is moving and a maintainer can
steer it before much is written. A claim that has been idle for 14 days lapses, and the card is
open to others again: if you still want it, say so in a comment. A card with neither `help wanted`
nor `good first issue` isn't open yet: ask on the card first.

## What you need

- **Bun**, at exactly the version `packageManager` names in `package.json` (1.5.0 as of
  2026-12-29): [installation](https://bun.com/docs/installation). Bun installs the dependencies,
  runs the scripts and the tests, and compiles the CLI. With Homebrew, take Bun's own formula,
  `oven-sh/bun/bun`: on the one of Homebrew the binary comes out twice as big, and one test is
  skipped.
- **Node**, at the version in `.nvmrc`, for ESLint, Prettier and the type checker, which run on
  Node.
- **Git.** `bun install` sets up the repository's git hooks.
- **Docker**, running, for the specs that need PostgreSQL: the tests start a PostgreSQL container
  for each major they run on, 15 to 18, one at a time, pulling the four images the first time
  (about 460 MB in all, as of 2026-11-25), and remove each after. A run of one file
  (`bun run --filter … test <file>`) takes PostgreSQL 16 only;
  `BFLOO_TEST_POSTGRES_VERSIONS=all` takes the four. Without Docker those specs are skipped, and
  `bun run verify` says how many; CI runs them all. The playground, below, needs it too.
- **openssl**, for the TLS specs: the tests make the server's certificates with it. macOS has
  one; on Linux, install the `openssl` package where it's missing; on Windows, put Git for
  Windows' `usr\bin` on the PATH. Without it those specs are skipped, and `bun run verify` says
  how many; CI runs them all.
- **CPU cores**: the tests run most spec files at the same time, one worker for each core the
  machine has, then the few that start Docker containers of their own, one at a time. To run with
  another number, such as the 2 of CI's runner, set `BFLOO_TEST_WORKERS` to a positive whole number:
  `BFLOO_TEST_WORKERS=2 bun run test`. The results never depend on it, only the time. A spec that
  runs `docker` itself is named `*.docker.spec.ts` (`docs/testing/README.md`, "Lanes and
  workers"). `BFLOO_TEST_POSTGRES_VERSIONS` (`all` or one major, `15` to `18`) picks the
  PostgreSQL majors a run takes (`docs/testing/README.md`, "Lanes and workers").
- **Supabase's image**, only for the one spec that starts it, never in CI: set
  `BFLOO_TEST_SUPABASE=1` to run it, and without the variable it is skipped and listed after the
  run (`docs/testing/README.md`, "Supabase's image").

## Making a change

A small fix, such as a typo or a clear bug, can go straight to a pull request. For anything bigger,
take an issue that is open (see Finding work) or open one first, so the approach is agreed before
you spend time on the code.

1. Branch from `main`, named `<type>/<topic>` after the commit type of the change:
   `fix/hook-paths`, `docs/contributing`. A branch in your own fork can have any name.
2. `bun install`, then make the change. Scripts run as `bun run <name>`: a bare `bun build` or
   `bun test` starts Bun's own bundler or test runner instead of the script.
3. `bun run verify` runs the checks of the code and the lockfile: your Bun version, the lockfile,
   formatting, types, lint and the tests, which build the CLI and run the binary, and run against
   PostgreSQL when Docker is running. On a terminal each check shows a spinner and its time while
   it runs, the Tests line the percent of the test files done, how many of them and how many
   tests have passed; a check that failed shows its output
   trimmed (at most 150 lines; for the tests, each failed test from the test script's results:
   its package, its lane, its title, its place, the source around it and its error, cut between
   failures with the ones left out named, nothing of the tests that passed, and the log's path
   last). In CI it prints
   one line per check, a line each time the run has done another tenth of its test files (about
   fifteen lines for a passing run in all), and a failure whole, with its lane, and the log in a
   collapsed group after it; what a test printed is fenced there, so no line of it runs as a
   GitHub command. The Tests check counts the test files
   first, on every run, and fails if the count could not be made or a package then runs another
   number of files than counted (it says which, with the numbers). `bun run verify -v` shows
   everything, in CI too, `bun run verify -q` only the verdict and any failure (for a script or
   an AI agent), and check names run just those, such as `bun run verify types lint` (the Bun
   version always first;
   the names are `bun`, `lockfile`, `formatting`, `types`, `lint`, `tests`). The pre-push hook
   runs all of them, but for a push of deletions alone, of tags alone whose commits `main`
   already holds, or of commits a whole `bun run verify` passed here; push with
   `bun run verify && git push` ([what the git hooks do](#what-the-git-hooks-do)).
4. Open the pull request against `main`, as a draft while it's still in progress. The template
   asks for what changed, why, what to look at, and how you checked it; delete its comments.
5. A maintainer reviews it. Each conversation is resolved before a merge, and the pull request is
   squash-merged: its **title becomes the one commit on `main`**, and its description that commit's
   body. Your branch is deleted after the merge.

The title is a conventional commit of at most 75 characters (see Commit messages below), because
it's what lands on `main`. A pull request that changes what a user sees also adds its line to
`CHANGELOG.md`, under the next version's undated heading; one with nothing a user sees adds none.
You can fix a title at any time before the merge: the PR policy check runs again on every edit.

**Trying bfloo by hand.** `bun run playground` builds `bfloo`, starts a PostgreSQL 16 of its own
in Docker, makes a project for it in `~/bfloo-playground/<n>`, says how to run `bfloo` there, and
exits, the database left running. After changing bfloo's code, `bun run build` again.
`bun run playground --clean` removes every playground's database and deletes the folders it
made, and only those. It is for development only, and never part of `bfloo`.

**Trying a branch or a worktree.** `bun run dev-cli install`, once, puts `bfloo-dev` in
`~/.local/bin` (it says when that folder is not on your PATH). Then, in any project, `bfloo-dev`
takes the arguments `bfloo` takes and runs a real release build of the CLI, made by this
repository's own `bun run build` and rebuilt only when the code it is made from changed:

- by default it runs your checkout of this repository as it is, uncommitted and new files
  included;
- `bfloo-dev use <branch, tag, commit or folder>` points it somewhere else and keeps that. A folder
  is a path (`/…`, `./…`, `../…`, `~/…` or `.`) and must be the root of a checkout of this
  repository, a worktree included; anything else is a branch, tag or commit of this repository. A
  branch is followed as it moves, a commit hash pins. `bfloo-dev use` alone goes back to the
  default;
- `bfloo-dev --at <target> <arguments>` runs one call at a target and leaves what `use` kept as it
  was, and only as the first argument;
- `bfloo-dev which` says what it runs and where its build is, and builds nothing;
  `bfloo-dev clean` empties the cache; `bfloo-dev --dev-help` is its own help, and the commit its
  launcher came from.

It never fetches (a branch only on GitHub needs `git fetch`, then `origin/<branch>`), builds in a
tree of its own in `~/.cache/bfloo-dev` and never in a folder it runs, and keeps the 5 builds last
used (about 440 MB at most). What it prints of its own goes to stderr, only when it builds, and
only on a terminal; stdout, the exit codes, Ctrl+C and piped input are `bfloo`'s own, because the
installed script replaces itself with the binary. When it cannot run the CLI it says why and exits
125, never one of the CLI's own 0 to 4. Every build it makes says `0.0.0-dev` for
`--version`, as it stamps no version (only `scripts/build.ts --version` does, for a release),
so `which` is how you tell them apart.

The installed command is a copy of the launcher, bundled: checking out another branch never
breaks it. After pulling a change to `bfloo-dev` itself, `bun run dev-cli install` again;
`bfloo-dev --dev-help` says which commit the installed one came from. `bun run dev-cli
uninstall` moves what `install` wrote to the Trash, and refuses a file it did not write. It is for
development only, and never part of `bfloo`.

## The manual

`manual/cli/` is the user manual, written for people who use the Bfloo CLI and their AI agents, not
for people who work on the code (that is `docs/`). A change to what a user sees (an option, a
message's meaning, an exit code, a JSON field, a finding, the config, the Action) changes its page
in the same commit. Specs check that each command page lists exactly the options the command has,
that `exit-codes.md` lists exactly its exit codes, and that every link and heading anchor leads
somewhere, and `bun run verify` runs them.

## What the checks on a pull request do

Two checks must pass before a merge. A maintainer can turn on auto-merge to have the pull request
merged as soon as they do.

- **Checks** (`.github/workflows/ci.yml`) runs on every push once the pull request is out of draft
  (a draft shows it as skipped), and passes only when every other job of the workflow did. Those
  run at the same time, each installing exactly what `bun.lock` says. **Code** fails on a known
  high or critical vulnerability in a dependency or on a package version the pull request adds
  that is younger than seven days, checks every line the pull request adds for credentials and
  every commit for a sign-off, and runs `bun run verify` but its tests. **Tests** runs the tests
  in five parts, a job each: PostgreSQL 16's quick lane, its container lane, and the suites that
  run on every major on 15, 17 and 18. A local `bun run verify` runs all of it in one run.
- **PR policy** (`.github/workflows/pr-policy.yml`) runs on every push and every edit of the title
  or description: the title is a conventional commit of at most 75 characters, a branch in this
  repository is named `<type>/<topic>`, a `hotfix/` branch has a `hotfix(scope): …` title, and the
  description has none of the template's comments left (checked once the pull request is out of
  draft). It reads only the title, branch name and description, so it runs the same for a pull
  request from a fork.

GitHub doesn't run Checks for a pull request with a merge conflict. Once the conflict is resolved,
the next push runs it again.

## What the git hooks do

- **Before each commit**, a check refuses anything shaped like a credential: an env file, a
  private key, a token, a database URL with a password. Then Prettier and ESLint fix the staged
  files and stage them again.
- **On each commit message**, a check holds the format and the sign-off below.
- **Before each push**, `bun run verify` runs, and the push waits for it to pass. A push that only
  deletes branches skips it, and so does one of tags alone whose commits `main` already holds (as
  your clone last fetched it), which passed it in their pull requests, and one where the commit
  each branch or tag points at is one a whole `bun run verify` passed on this machine, with a
  clean working tree: it records the commit's tree (the files it checked, so a reworded commit
  counts) in `bfloo-verified` in git's own folder, shared by every worktree of the clone, the
  last 20. A line says which. A commit that is none of these runs it, a tag of a commit `main`
  lacks included, and that tag skips it when its tree is recorded. A file marked
  `--skip-worktree` or `--assume-unchanged` hides its edits from the clean tree `verify` looks
  for, so an edit there is not seen. Why: git opens its connection to the remote before the hook
  runs and holds it while the checks run, and GitHub closes a connection that sits idle for the
  minutes they take (as of 2026-12-11), so nothing is pushed. Run `bun run verify && git push`,
  which connects only after the checks have passed; a push the hook ran the checks for, and lost
  to a closed connection, goes at once when pushed again, since the checks passed and recorded
  the commit.
- **After a checkout or a pull**, you are told when the dependencies changed, so you know to run
  `bun install`.

`git commit --no-verify` and `git push --no-verify` skip the hooks. Use them for a false alarm
only: CI runs the credential and sign-off checks on the pull request all the same.

## Commit messages

A conventional commit of at most 75 characters, `type(scope): subject`:
`fix(hooks): find Bun on Windows`. A breaking change adds `!`: `feat(cli)!: drop the old flag`.

The types (`.husky/commit-msg` holds the list): `feat` a new capability, `fix` a bug fix,
`hotfix` an urgent fix for a release already out, `security` a security fix, `perf` faster with
the same behaviour, `refactor` restructured with the same behaviour, `docs`, `style` formatting
only, `test`, `build` the build or packaging, `ci`, `chore` upkeep, `deps` dependency updates,
`revert`. A pull request that corrects an earlier one is a `fix`, not a `hotfix`.

## Sign-off

Every commit you make with `git commit` is signed off under the
[Developer Certificate of Origin](https://developercertificate.org/) (DCO): by adding a
`Signed-off-by` line, you certify that you wrote the change, or otherwise have the right to submit
it under this project's licence. There is no separate agreement to sign. The line covers the whole
change, including any part a tool wrote (see Working with AI tools).

```bash
git commit -s
```

`-s` adds the line from your git name and email: `Signed-off-by: Ada Lovelace <ada@example.com>`.
Use a name and email you can be reached at. The commit hook refuses a commit without the line;
`git commit --amend -s` adds it to the last one, and `git rebase --signoff main` to every commit
of a branch. The commit hook lets a message whose subject starts with `Merge`, `Revert` or
`Initial commit` through without one, as Git writes those itself. CI looks closer: a `Merge`
subject passes only on a real merge, and a `Revert` one only with the `This reverts commit` line
`git revert` writes. A pull request Dependabot opens needs no sign-off.

## Working with AI tools

You may use AI tools to help with a contribution. The maintainers build the Bfloo CLI with them too,
and the rules below apply to everyone, maintainers included. They come down to one thing: behind
every contribution is a person who understands it and answers for it.

- **You are the author.** You answer for every line of your contribution, whoever or whatever
  drafted it. Your `Signed-off-by` certifies the whole change, including any part a tool produced.
- **Understand it.** You must be able to explain the change in your own words: what it does, and
  why it is made this way. If you can't, the contribution stays open, labelled
  `ai-needs-explanation`, until you do.
- **Text a tool drafted is fine once it is yours.** A description or a reply that a tool wrote can
  be posted after you have read it, checked that it is true and decided that you stand behind it.
- **Saying a tool helped is welcome, not required.** There is no section for it in the pull
  request template and no trailer to add.
- **No unattended agents.** An agent may work only while a person directs and reviews it, and
  nothing it writes is posted without that person. An agent working in a maintainer's session at
  the maintainer's direction is attended. An agent never adds a `Signed-off-by` for someone who has
  not read the change, never invents a git identity, and adds no `Co-authored-by` line that names a
  tool.
- **Agents take only `help wanted` cards.** Never a `good first issue`, which is kept for people
  learning the project, and never a card labelled `needs decision` or `needs triage`. The claim
  works as for anyone (see Finding work): a comment first, then wait to be assigned. One pull
  request per card, and an agent never ticks or edits a card's "Maintainer checklist", which is
  for the maintainers.

A maintainer may close a contribution that does not meet these rules. When it is only a matter of
an explanation, it is labelled `ai-needs-explanation` and stays open. Otherwise it is labelled
`ai-guidelines-not-met` and closed, with a reply that says why.

## Maintainers and response times

There is currently one maintainer, [@RepoRover](https://github.com/RepoRover), and more may join.
A maintainer gives a first reply to a new issue or pull request within a week. The reply may be a
question, a label or a no, and a first reply is not a promise to merge. Sprints plan the week, they
don't promise it (see Finding work). If a week has gone by without a reply, a comment on the issue
or pull request is welcome.

## Licence

Bfloo is licensed under the Apache License 2.0 (`LICENSE`). A contribution you submit is licensed
under the same terms, as section 5 of the licence says.
