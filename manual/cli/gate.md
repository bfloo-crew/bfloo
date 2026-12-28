# `bfloo gate`

`bfloo gate` runs in a deploy pipeline, before your own migrate command runs on a real database.
It checks two things and blocks the deploy when either fails: the database is what the commit
deployed now makes (it has not drifted), and the commit about to be deployed does nothing
dangerous. It reads the database and never writes to it. Besides the database's structure, it counts
the rows that some findings are about, and shows the numbers beside the findings
([Rows it counts in the target](#rows-it-counts-in-the-target)). A count never blocks a deploy: a
gate whose counts say the migration fails still passes, with exit code `0`, because it counts
before the migration runs and cannot see whether the migration changes those rows first. To stop a
deploy on them, run the command in [Rows it counts in the target](#rows-it-counts-in-the-target)
on the record.

**In short**

- Copy the job: [A gate in a GitHub workflow](#a-gate-in-a-github-workflow).
- The first deploy, with no tag yet or an empty database: [First deploy](#first-deploy).
- What blocks and what does not: [When the gate blocks](#when-the-gate-blocks).
- The `Rows in production` block and its marks: [Rows it counts in the target](#rows-it-counts-in-the-target).
- Let a danger through: [by the project's file](#a-danger-the-projects-file-accepts), or
  [with a person's approval](#letting-a-danger-through-with-a-persons-approval).
- Exit code `4` means the gate could not be made, so there is no verdict: its
  [reasons](#exit-codes) and [errors](#the-gate-could-not-be-made).

## Usage

```bash
bfloo gate --env <name> --deployed <ref> --migrate <command> [options]
```

### The gate in your deploy

The gate is one step of the deploy job, before your deploy runs. Three things set it up: the config
names the target, the workflow runs the gate, and a tag says which commit is deployed. Make the tag
first: the gate cannot find the commit while it is missing ([First deploy](#first-deploy)). To let a
danger through with a person's approval, see
[Letting a danger through, with a person's approval](#letting-a-danger-through-with-a-persons-approval).

Another CI system or a deploy script runs the same command, as a step before the deploy, in a
checkout with the full history and the tag, on a machine that has Docker and reaches the target,
with the address in the variable the config names. Where your CI can, give the gate a job of its own
that holds no secret but that address, of a role that only reads
([why](#a-gate-in-a-github-workflow)). The step must stop the deploy on every exit code
but `0`: `1` is a deploy that is blocked, and `4` a gate that could not be made. After a deploy that
worked, move the tag. To let a danger through there, use a manual job or an approval step that only
the people allowed to accept a danger can start.

#### A gate in a GitHub workflow

The gate needs these in the project's `bfloo/config.yaml`: an environment `production` with one
database, whose address is read from the variable `PRODUCTION_DATABASE_URL`. The workflow sets that
same variable from a secret. The config is committed, and holds no address ([the config file](config.md)):

```yaml
databases:
  main:
    schemas: [public]

environments:
  production:
    connections:
      main:
        url: { env: PRODUCTION_DATABASE_URL }
```

This workflow is an example to adapt: the migrate command is that of a Prisma project, and
`./deploy.sh` stands for what deploys yours, its migrations included. The quick starts for
[Drizzle](quick-start-drizzle.md), [Prisma](quick-start-prisma.md) and
[dbmate](quick-start-dbmate.md) go through it step by step, each with its tool's commands. For
another tool, take `--install` and `--migrate` from
[One command for each tool](migrate-command.md#one-command-for-each-tool). If the deployed commit
has no migrations yet, the gate takes it as an empty database: see [First deploy](#first-deploy).

**It has two jobs, so what can change production never sits beside your commands.** The gate runs
your install and migrate commands, which run code you did not write line by line, and every step of
a job shares one machine. So the job `gate` holds one secret, the address of a role that can only
read, and a token that can only read the repository. GitHub starts the job `deploy` on another
machine, only after the gate passed, and only that job holds what deploys.

- The two secrets are two addresses of one database. `PRODUCTION_READONLY_DATABASE_URL` is that of
  [the role the gate reads with](#the-role-the-gate-reads-with), and `PRODUCTION_DATABASE_URL` that
  of the role your migrations run as.
- `persist-credentials: false` keeps the checkout from storing the job's token in the folder's git
  settings, where your commands could read it. The job `deploy` leaves it out, as it pushes the tag.
- The job `gate` states its own `permissions`, so it can only read the repository in a workflow that
  gives its jobs more. Keep secrets out of the workflow's own `env:`, which every job gets.
- `concurrency` runs one deploy at a time, so no other deploy changes the database between a gate and
  the deploy it let through, in one attempt of a run.
- The job `deploy` first checks that the gate ran in the same attempt. GitHub's "Re-run failed jobs"
  starts a failed deploy again without the gate, on the word of one made before the failure, so that
  step stops it. "Re-run all jobs" makes the gate again first.
- It installs the Bfloo CLI with the install script of a pinned release, taken from that release
  (see [Install a given version](install.md#install-a-given-version)), so a later release does not
  change a deploy you did not touch.
- The script puts `bfloo` in `~/.local/bin`, which may not be on the runner's `PATH`. The step adds
  the folder to GitHub's `GITHUB_PATH` file to be sure, and the later steps find `bfloo`.
- The gate starts a PostgreSQL in Docker for the replay, so the runner needs Docker: GitHub's
  `ubuntu` runners have it.
- The gate reads the production database, so the runner must be able to reach it. A database that
  only your own network reaches needs a runner in that network.
- The gate runs your migrate command on that throwaway only. Your deploy step runs it on production,
  so that step alone gets the address in `DATABASE_URL`, the variable Prisma reads.

```yaml
name: Deploy

on:
  push:
    branches: [main]

permissions:
  contents: read

concurrency: deploy-production # one deploy at a time

jobs:
  gate:
    runs-on: ubuntu-24.04
    permissions:
      contents: read # and nothing else, whatever the workflow gives
    env:
      PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_READONLY_DATABASE_URL }} # a role that only reads
    outputs:
      attempt: ${{ github.run_attempt }} # which the job deploy checks
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
          fetch-depth: 0 # the tags and the history the gate needs

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH" # so the next steps find bfloo

      - name: Gate
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy'

  deploy:
    needs: gate # starts only when the gate passed
    runs-on: ubuntu-24.04
    permissions:
      contents: write # to move the tag
    steps:
      - name: Refuse a gate of an earlier attempt
        run: |
          if [ "$GATE_ATTEMPT" != "$GITHUB_RUN_ATTEMPT" ]; then
            echo '::error::The gate did not run in this attempt. Choose "Re-run all jobs", so it does.'
            exit 1
          fi
        env:
          GATE_ATTEMPT: ${{ needs.gate.outputs.attempt }}

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

      - name: Deploy
        run: ./deploy.sh # yours: what deploys your project, its migrations included
        env:
          DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}

      - name: Move the tag
        run: git tag --no-sign -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
```

#### The role the gate reads with

The gate never writes to the target, so give it a role of its own that cannot. PostgreSQL's built-in
role `pg_read_all_data` may read every table, view and sequence of the database, new ones too, and
holds no right to change one. Run this once on production, as a role that may create roles and grant
that one:

```sql
CREATE ROLE bfloo_gate LOGIN PASSWORD '<a long random password>';
GRANT pg_read_all_data TO bfloo_gate;
```

A role with fewer rights works too: the gate then says which counts it could not make
([What the gate's role needs](gate-rows.md#what-the-gates-role-needs)).

#### Knowing which commit is deployed

`--deployed` must be the commit running on the target now, the one whose migrations the target
holds. The Bfloo CLI needs a commit to replay, and the target does not hold one. A migration tool's
own table (dbmate's `schema_migrations`, for example) lists the migrations it ran, not the commit
that held them. So **your pipeline knows the commit, and passes it.** The gate uses it as given: it
is not a merge base, and the gate does not look for a better one.

One common way is to move a git tag to the commit each deploy puts live, and to give that tag as
`--deployed`, as the workflow above does: its last step moves the tag. The tag must be fetched in
the deploy job, which `fetch-depth: 0` does there. Nothing here is something the Bfloo CLI does for
you: it only reads the commit you give.

Run the tag step only when the deploy succeeded. It force-moves a tag that only your pipeline
writes: give the deploy job nothing else to force-push, and never use a branch name. The step makes
the tag with `--no-sign`: where git signs every tag (`tag.gpgSign`), a plain `git tag -f` fails
after a deploy that worked, and the tag stays behind.

A wrong commit reads as drift on the database. If you give a commit the target is not at, the gate
compares the target with the wrong migrations: a column the target has that the wrong commit does
not make is reported as `column only on production`, a table the wrong commit makes that the target
lacks as `table missing on production`, and a type that differs as `differs`, though nobody
changed the database by hand. The findings are then judged against the wrong structure too, so
they say nothing reliable. When the gate reports drift you cannot explain, check the commit
before the database: the drift's next step says
`If production is not at main 35e3b30, give the commit deployed there with --deployed.`, naming the
environment, the ref you gave and its short commit.

#### First deploy

Before the first deploy the tag does not exist, and the gate cannot find the commit. Make it once,
by hand, at the commit the target holds.

**When the target is empty**, because nothing was ever deployed to it, make the tag at a commit
from before your first migration, such as the first commit of the repository. Start at step 2 with
that commit. The gate runs your commands at that commit too. A tool often fails there, because it
finds no migrations to run. You need no guard for that: the gate takes the deployed commit as an
empty database when all of these are true.

- Your install or migrate command fails at that commit with an exit code. A time limit or a signal
  stops the run instead.
- That commit holds no
  [migration file](migrate-command.md#when-the-base-has-no-migrations-yet), and the head holds at
  least one.
- The failed command made no table in the schemas compared, no enum type, and none of the schemas
  the config lists.

The gate then compares the empty target with an empty database. It finds no drift, and reads every
table as added. The report says so, right under the two lines that name the commits:

```text
bfloo gate · passed · nothing blocks this deploy

  production matches deployed-production d250a7e  ✓ no drift in what was checked
  deployed-production d250a7e ──▶ main cc9286a

  • deployed-production has no migrations yet: compared with an empty database
```

On a terminal, the step of the checklist for that commit reads `deployed-production has no
migrations yet: an empty database`, in place of `Ran the migrations at deployed-production`. In the
record, [`run.base_taken_as_empty`](json.md#how-the-run-was-made) is `true`. The verdict, the
counts and the exit code are those of any gate. A target that is not empty is not what the commit
makes, so its tables show as drift and block the deploy.

A command that made a table, an enum type or a schema the config lists before it failed ends the
run with exit code `4`, as for any command that fails
([When the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet)). A
command that does not fail there, as one with [a guard](migrate-command.md#the-guard) does not, is
run as it is, and the note is not printed.

If your first commit already has migrations, there is no such commit to give. Run the first deploy
without the gate, then make the tag at the commit you deployed.

**When the target is already in use**, start at step 1.

1. Find the commit. It is the one your last successful deploy put live. Take it from the deploy's
   log or your host's list of deploys. If your deploy workflow is named `Deploy` and ran on each
   push to `main` before you added the gate, `gh` prints the commit of its last successful run in
   full:

   ```bash
   gh run list --workflow Deploy --branch main --status success --limit 1 --json headSha --jq '.[0].headSha'
   ```

   It prints `null` or nothing when that workflow has no successful run: then use the log or the
   host's list.

2. Make the tag at that commit and push it. Give the full hash or the short one in place of
   `<commit>`:

   ```bash
   git fetch origin
   git tag --no-sign deployed-production <commit>
   git push origin deployed-production
   ```

   The first push needs no `-f`: the tag is new. Your account needs write access to the repository.

3. Check which commit the tag names:

   ```bash
   git rev-parse --short deployed-production
   ```

   When the gate then reports drift you cannot explain, the commit is not the one the target
   holds: see [Knowing which commit is deployed](#knowing-which-commit-is-deployed).

From then on the last step of the workflow moves the tag at each deploy.

## Options

| Option              | Value       | Default                                     | What it does                                                                                                                                                  |
| ------------------- | ----------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--env`             | `<name>`    | required                                    | The environment in the config whose database is the target.                                                                                                   |
| `--deployed`        | `<ref>`     | required                                    | The commit deployed to the target now, whose migrations the target should hold. It must be the commit running on the target.                                  |
| `--head`            | `<ref>`     | `HEAD`                                      | The commit to deploy.                                                                                                                                         |
| `--migrate`         | `<command>` | required                                    | The command that runs your migrations, run in a shell in each checkout.                                                                                       |
| `--install`         | `<command>` |                                             | A command to run first in each checkout, such as `npm ci`.                                                                                                    |
| `--url-variable`    | `<name>`    | `DATABASE_URL`                              | The variable your tool reads the database address from.                                                                                                       |
| `--time-limit`      | `<minutes>` | `10`                                        | Minutes each command may run, 1 to 35791.                                                                                                                     |
| `--engine-image`    | `<image>`   | the config's `image`, else the pinned image | The Docker image of the throwaway PostgreSQL, used when the Bfloo CLI starts the database itself. More below the table.                                       |
| `--pass-env`        | `<names>`   |                                             | Variables your commands also get, by name, separated by commas. [What your commands are given](#what-your-commands-are-given) says which they get without it. |
| `--accept-danger`   |             |                                             | Lets through the dangers the project's file does not accept. Set it only in a job a person approved. Drift is never let through.                              |
| `--no-rows`         |             |                                             | Does not count the target's rows that the findings are about ([what the gate counts](#rows-it-counts-in-the-target)).                                         |
| `--rows-time-limit` | `<seconds>` | `60`                                        | Seconds all the row counts together may take, 1 to 3600. A call that gives it with `--no-rows` is wrong.                                                      |
| `--record`          | `<file>`    |                                             | Writes the gate record's JSON to this file.                                                                                                                   |
| `--json`            |             |                                             | Prints the gate record as JSON, for scripts and agents.                                                                                                       |
| `-h`, `--help`      |             |                                             | Shows the help.                                                                                                                                               |

An empty text counts as left out for every option except `--time-limit`, `--rows-time-limit` and
`--pass-env`, which refuse it. A value that is not a whole number in its range is a wrong call (exit
code `2`), and the error echoes what you typed, as `--rows-time-limit must be a whole number of
seconds from 1 to 3600, not '-5'`. `--record`'s file is created or replaced, never through a
symbolic link, as [`bfloo review`](review.md#options) writes its files.

`--engine-image` is used when the Bfloo CLI starts the throwaway database itself, that is when
`BFLOO_REPLAY_DATABASE_URL` is not set. It wins over the config's `image`. Without both, the image
is the pinned `postgres:<major>-alpine`, with the major of your database. The image must run the
same major version as your database (PostgreSQL 15, 16, 17 or 18).

`--base` is the option of [`bfloo review`](review.md), where it names a pull request's base. A gate
has no such option: given `--base`, it ends with exit code 2 and says
`bfloo gate has no option --base. Did you mean --deployed?`.

## What it reads and writes

**The target is one database.** `--env` names an environment of `bfloo/config.yaml`, and that
environment must list exactly one database: the gate checks one database per run, and refuses an
environment with none or several. The config is found as every command finds it, from the folder
you run in or any folder above it; without one the gate cannot be made (exit code 4). How the
address is written in the config is in [the config file](config.md).

**It compares the schemas the target's database lists.** That database's
[`schemas`](config.md#databases) are the schemas the replay reads, the target is read in, and the
emptiness check counts the tables of: a table in another schema, such as one a platform keeps for
itself (Supabase's `auth`, say), is no drift and no change. A schema the config lists that the
target has and your migrations never make is drift. The lists of other databases in the config are
not read. The record's `schemas` says which schemas the run compared, which the deployed commit's
database, the head's and the target have and it did not, and which listed ones none of them has
([JSON output](json.md#the-schemas-a-run-compared)); when none of the listed schemas is in any of
them, the gate could not be made ([below](#the-gate-could-not-be-made)).

**It reads the target without writing.** The Bfloo CLI makes the connection as
[`bfloo ping`](ping.md) does (variables from your shell first, then the `.env` files the
environment lists; a value of yours goes only to a host that is yours too, as
[the config page says](config.md#where-a-variables-value-may-go)), checks that the server runs
PostgreSQL 15 to 18, and reads the structure in a read-only transaction. Unless `--no-rows` is
given, it then counts the rows of the findings it can count, in read-only transactions too
([below](#rows-it-counts-in-the-target)). It keeps no history and writes nothing to the target, and
the address and password are never printed.

**It replays your migrations on a throwaway database, as `review` does.** It makes temporary
checkouts of committed files only, runs `--install` (if given) and `--migrate` at `--deployed`,
reads the structure, then runs them again at `--head` on the same empty database and reads it again.
The replay works exactly as in [`bfloo review`](review.md#what-it-reads-and-writes): the same
`BFLOO_REPLAY_DATABASE_URL` or a PostgreSQL started with Docker and removed after, the same
variables, the same time limit, the same [lock on the address](review.md#what-it-reads-and-writes)
(a second run on one `BFLOO_REPLAY_DATABASE_URL` is refused), the same
[container and checkouts left by an interrupted run](review.md#what-it-reads-and-writes) for the
next one to remove, and the same
[warning for a repository with git submodules](review.md#what-it-reads-and-writes), which the
replay does not check out: a migration inside one is not run, and the gate says so once, as a
warning line above `Replayed on …` in the footer, with `submodules: true` in the record. One
difference: `--deployed` is used as it is, not a merge base. It is the commit the target is at. As
in review, the lock is held by a transaction open for the whole run, which a transaction pooler
keeps on one server connection: the Bfloo CLI's tests ran it through PgBouncer in transaction
mode, not through Supavisor or Neon's pooler ([what was run](review.md#what-it-reads-and-writes)),
so give a direct address where you have one, or a pooler whose pool for the database is two or more
server connections: the run needs one beside the lock's, or its read of the server's version gets no
answer ([the error](review.md#the-throwaway-database-could-not-be-read)). As in review, a lock
that can't be taken refuses the run before any command, and a lock lost during the run stops it
with no verdict ([the two errors](#the-gate-could-not-be-made)); a migrate command that fails on a
recognised pooler says that many migrate commands need a direct address
([the hint](review.md#a-migrate-command-that-fails)).

If `BFLOO_REPLAY_DATABASE_URL` is set, it must name another database than the target (the same host,
port and database is refused before anything runs). The Bfloo CLI compares the names as written,
so `localhost` and `127.0.0.1` look different to it: keep the two addresses apart yourself.

**It replays in the encoding the target is in.** PostgreSQL stores a text constant (a default, a
check, a `varchar` or `jsonb` value) as the bytes of its database's encoding: `é` is one byte in
`LATIN1` and two in `UTF8`, and the gate compares what is stored. It reads the target's encoding
with its version, before anything runs, and replays in a database in the same one. For a target in
`UTF8`, which most databases are, you see no change.

For a target in another encoding (`LATIN1`, `WIN1252`, `SQL_ASCII` and the rest), the throwaway
the Bfloo CLI starts holds a database in that encoding, and your migrate command is given its
address in `DATABASE_URL` (or the variable `--url-variable` names). Its locale is `C`; collations
are compared by name, so that is no drift. Your migrations meet what they meet on the target: a
character the encoding cannot hold (a `€` in a `LATIN1` database) fails the replay as it fails the
target. `SQL_ASCII` keeps the bytes a client sends, and the gate reads them as `UTF8`: a target
whose text is not valid `UTF8` cannot be read. The footer says the encoding, and says nothing for
`UTF8`:

```text
Replayed on PostgreSQL 16.16, in the encoding LATIN1.
```

An image you name with `--engine-image` or the config's `image` may hold its own `postgres`
database in another encoding than the target's. The Bfloo CLI then makes the database, and what
the image put in its `postgres` is not in it. An image whose role may not create a database ends
the run with exit code 4 ([the error](#the-gate-could-not-be-made)). A database you give in
`BFLOO_REPLAY_DATABASE_URL` must be in the target's encoding: another is refused before any of
your commands runs.

**It reads three structures** (the target, what the deployed commit makes, what the head makes)
**and compares them in two pairs, to give two results:**

1. What the deployed commit's migrations make, against the target. A difference is **drift**.
2. What the deployed commit's migrations make, against what the head's make. A difference is a
   **change**, and each destructive or risky change is a **finding**, told as in
   [Findings](findings.md).

The tables left out of every comparison (the `bfloo` schema, extension tables, the bookkeeping
tables of migration tools) are left out of the drift too, and listed in the report's footer. The
enum types an extension created are left out as well, and are not listed.

### When the gate blocks

The gate is `blocked` when:

- there is drift, whatever the options say; or
- the head's migrations have a `danger` finding that neither the project's
  `bfloo/accepted-dangers.yaml` nor `--accept-danger` accepts.

Otherwise it is `passed`. Warnings and notes are shown and never block, and neither does a count of
the target's rows: a pass whose counts say the migration fails says so in its first line, in yellow
([the rows it counts](#rows-it-counts-in-the-target)).

A migration that the deployed commit has and the head removed or edited does not block either. The
target ran it and skips it from then on, so this gate finds nothing wrong, but once the head is
deployed, the next gate compares the target with a commit that no longer makes what the target
holds. So the report warns, and a pass says so in its first line, in yellow
([which files count](how-it-works.md#a-merged-migration-removed-or-edited)):

```text
  ⚠ 1 migration that cf11e70 has is removed here
      db/migrations/20260105120000_drop_phone.sql
    A database that ran it keeps what it did. To undo it, add a new migration. The next gate can then report drift.
```

A rollback, where `--head` is an older commit than `--deployed`, gets the same warning, as the older
commit lacks the newer migrations. The warning does not stop it, and the target keeps what those
migrations did.

A `passed` gate speaks only for what was checked: the tables, columns, constraints, indexes and
enum types of the structures it read. Every gate report says so in two lines in its footer, after
a line that says which PostgreSQL the migrations were replayed on (`Replayed on PostgreSQL
16.16.`, in full as the server names it, which the record holds as `engine_version`). The two lines
are `Checked:` and `Not checked:`, the same in every report. `Not checked:` names four kinds
(functions, triggers, views and grants), counts the others, and ends with a link to
[the list of all of them](how-it-works.md#not-checked). The record holds both lists whole, as
`checked` and `not_checked`, whatever its outcome. A change to a view, a function, a trigger, a
sequence, a row-security policy, a role, a grant or a row, or to any other thing that is not under
`Checked`, is neither drift nor a finding
([what a snapshot reads and does not read](how-it-works.md#what-a-snapshot-reads)).

The footer's groups are a blank line apart, with no title over any, in this order: the line of the
PostgreSQL version; the [references not checked](#references-not-checked); the tables left out (a
`Not compared:` line for each, such as `schema_migrations (a migration tool's own table)`: several
tools share that name, so the line names none, and the record names them in `left_out`); the
two lines of what was checked; the record's file, then the line of `--no-rows` when it was given
([below](#rows-it-counts-in-the-target)), then the note below.

The gate replays on the PostgreSQL major its target runs, and takes no `--engine-version` (the
database decides; `bfloo gate --engine-version 17` is refused as an unknown option). A
[`version`](config.md#databases) the config gives the target's database never changes
that, but when it says another major, one dim line under the footer says so, with a link to every
config option:

```text
• bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on. https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

`production` is the environment's name. The line is left out when the key is, or when it says the
major the target runs; the record and `--json` do not hold it.

The gate starts the throwaway from `--engine-image`, else the [`image`](config.md#databases) the
config gives the target's database (the other databases' keys are not read), else the pinned image
of the target's major. The key says no major: the image must run the one the target runs, and an
image of another is refused when it starts, with a next step that says to change the `image` in the
config. When the config gave the image, the line of the PostgreSQL version says so after the
version; the parenthesis is the image's alone, as the gate's major comes from its target:

```text
Replayed on PostgreSQL 17.12, on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).
```

Where you give a database in `BFLOO_REPLAY_DATABASE_URL`, no image is started, and when the config
names one for the target's database, one more dim line ends the footer, after the note above, with
a link to every config option. It is left out with `--engine-image`, or when the config names no
image:

```text
• bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

**Drift is never accepted.** Your head's migrations and their findings are judged against the
structure the deployed commit makes. If the target is not that structure, the findings say nothing
reliable about what the migrations will do to it: a column the migration drops may hold other data
than you think, or a migration may fail on a table that is not there. No option lets it through:
put the target right, or deploy what it holds. If the target is right and the gate still reports
drift, check that `--deployed` is the commit running on it: see
[Knowing which commit is deployed](#knowing-which-commit-is-deployed).

An extension the target keeps in another schema than the replay does (Supabase's `extensions`,
say) is no drift. A column's type, default and generation expression, a partition's bound, the key
a partitioned table is split by, and a table's constraints and indexes, are compared by what they
refer to, not by how they print, and what an extension made
is the extension's, whatever schema it sits in, so a default that calls another sequence is drift
and one that calls the extension's function in another schema is none, as is a check or an index
that uses it. A function, a type, a collation, an operator or an operator class of your own keeps
its schema ([how the gate reads a target](how-it-works.md#how-the-gate-reads-a-target)).

When a check, an index, a default or another definition differs, its row says what differs, one
clause for each difference, with the target first and what the deployed commit makes after it
([an example](#the-target-has-drifted)).

### References not checked

What the tables of the schemas compared refer to in a schema that is not compared (a foreign key to
`auth.users`, a column of a type made in `extensions`) is no drift, no change and no finding, but a
pass leaves it unsaid, so the footer lists it, as [`bfloo review`](review.md#references-not-checked)
does, with every reference of the head the gate replayed, since a deploy is judged as a whole, and
the total in its heading:

```text
  References not checked (4), as their schemas are not compared:
    auth (2)
    └─ users
       └─ id
          ├─ public.orders.user_id   foreign key orders_user_id_fkey
          └─ public.profiles.id      foreign key profiles_id_fkey

    extensions (2)
    ├─ citext
    │  └─ public.profiles.handle   column type
    └─ uuid_generate_v4()
       └─ public.orders.id   default
```

A tree for each schema the references point into, each with its count, sorted by name; the words
are [the table in How it works](how-it-works.md#references-into-schemas-not-compared). With no
reference there is no line. The record lists them in `references`, each with `added` `null`
([JSON output](json.md#the-references-into-schemas-not-compared)).

### Rows it counts in the target

Some findings turn on the rows a table holds: a `NOT NULL` added to a column fails if one row holds
NULL, a unique key fails if two rows share a value, and a column or a table the change drops takes
its data with it. A review cannot say how many rows, as it never connects to a database. The gate
can. Unless `--no-rows` is given, it counts those rows on the target itself, and shows the numbers
in a block of their own under the findings, headed with the environment's name:

```text
  Rows in production
    ✗ orders.user_id    15 of 60 rows hold NULL: the migration fails unless it fills them first
    ✗ users.nickname    9 of 48 rows hold a value: dropping the column loses them
    ✗ users_email_key   8 values are held by 16 of 48 rows: the migration fails unless it changes them first
```

There is a line for each finding that was counted, in the findings' order. Its mark says what the
count found, not how severe the finding is. The last line above belongs to a warning, a unique key
added, and its mark is still `✗`: rows were found that the key would fail on.

- `✗`: rows were found that the migration fails on, or that it would change or lose. A sequence
  the migration fails on has this mark too.
- `✓`: no such row was found.
- `⚠`: no such row was found, but a check or an index could still fail the migration
  ([more](gate-rows.md#the-values-a-narrower-type-would-not-fit)).
- `–`: the count was not made, and the line says why
  ([When a count is not made](gate-rows.md#when-a-count-is-not-made)).

Without colour the marks and the words say the same. A gate with nothing it counts has no block. On
a terminal, the count is the last line of the checklist while it runs (`Counting rows in
production…`, then `Counted rows in production`, or `Could not count rows in production` when no
count at all was made).

**What is counted.** These findings, and no others in this version:

| Finding                                                                                                                                                                                 | What the gate counts                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [`not-null-added`](findings.md#not-null-added), [`not-null-validated`](findings.md#not-null-validated)                                                                                  | The rows that hold NULL in the column. For a column the change adds: every row of the table |
| [`unique-index-added`](findings.md#unique-index-added), [`constraint-added`](findings.md#constraint-added) for a unique key or a primary key                                            | The values held by more than one row, and the rows that hold them                           |
| [`constraint-added`](findings.md#constraint-added), [`constraint-validated`](findings.md#constraint-validated) and [`constraint-enforced`](findings.md#constraint-enforced) for a check | The rows whose check is false                                                               |
| The same three for a foreign key                                                                                                                                                        | The rows whose key is set and points at no row of the table it names                        |
| [`constraint-replaced`](findings.md#constraint-replaced) for a check, a foreign key, a unique key or a primary key whose new rule is validated and enforced                             | The same as for the one added, by the new rule                                              |
| [`column-dropped`](findings.md#column-dropped), [`column-replaced`](findings.md#column-replaced)                                                                                        | The rows that hold a value in the column, which dropping it loses                           |
| [`table-dropped`](findings.md#table-dropped)                                                                                                                                            | Every row of the table, which dropping it loses                                             |
| [`enum-label-removed`](findings.md#enum-label-removed)                                                                                                                                  | The rows that still hold the label, in every column the migration converts                  |
| [`type-changed`](findings.md#type-changed) to a narrower type                                                                                                                           | The rows that hold a value the new type cannot hold, and those the migration rounds or cuts |

Every other kind of finding has no line, and its `rows` is `null` in the record
([what is not counted](gate-rows.md#what-is-not-counted)). The text and the record hold counts,
never the value of a row. Where rows were found, the record also gives the SQL that lists them,
for a person to run. The Bfloo CLI never runs it.

**A count never blocks.** A count never changes a verdict, a finding's severity or the exit code. A
count of `0` does not clear a danger, and a count above `0` does not make a warning a danger: the
file of [accepted dangers](accepted-dangers.md) and `--accept-danger` work as they did. A count that
cannot be made is told on its line and never fails the run. The reason is that the gate counts
before the migration runs, so it cannot tell whether the migration changes those rows first. A
migration that fills the NULLs before it adds the `NOT NULL` does not fail on them, and the gate
still counts them.

**To stop a deploy on counted rows**, write the record with `--record`, and read it with `jq` in the
next step. `jq -e` ends with exit code `1` when a count says the migration fails:

```bash
bfloo gate --env production --deployed deployed-production \
  --install 'npm ci' --migrate 'npx prisma migrate deploy' --record gate.json
jq -e '[.findings[] | select(.code != "table-dropped") | .rows | select(. != null and .counted != "value") | select(.count > 0 or .sequence_value != null)] | length == 0' gate.json
```

It also stops a migration that changes those rows itself first, as the gate cannot see that, so a
person must then be able to let the deploy go on. A count that was not made does not stop it, and
with `--no-rows` none is made. What a drop loses does not stop it either, as a drop needs an
accepted danger already. The fields are those of [a finding's rows](json.md#a-findings-rows).

**A pass says what a count found.** A count that says the migration fails does not block, but the
verdict does not say `nothing blocks this deploy` over it. These counts say it: rows that hold
NULL, share a value, break a check, point at no row, hold a label the change removes or hold a value
a narrower type cannot hold, the rows of a table that a new `NOT NULL` column has nothing to fill
in, and an identity column's sequence past its new type. A `passed` gate with such counts says how
many, in yellow, and gives a next step:

```text
bfloo gate · passed · 2 dangers accepted · the migration fails unless it changes rows in production first (2 counts)
```

```text
  Next: if your migration changes these rows first, there is nothing to do. If not, change them, or make the migration do it. The gate counts before the migration runs, and does not block on rows in this version.
```

When no row fails and only an identity column's sequence is past its new type, the first line says
`a sequence`, or `sequences`, in place of `rows`. The next step then says to set the sequence lower,
or higher. When rows and a sequence fail, it says both, with `sequences` for several:

```text
bfloo gate · passed · the migration fails unless it changes rows and a sequence in production first (2 counts)
```

The rows a drop loses (a column's values, a table's rows), those a type change only rounds or cuts,
and a line marked `⚠` are not such counts: a pass with only those reads as before. The outcome, the
exit code and the JSON record are the same with and without these words.

**A blocked gate warns when accepting is not enough.** A gate that a danger nothing accepts blocks
says what blocks it. When its counts say the migration fails too, one warning stands above the next
step:

```text
  ⚠ Accepting lets the gate pass, but the migration still fails unless it changes the rows counted above first
  Next: fix the dangers, or accept them: create bfloo/accepted-dangers.yaml with these lines in a pull request.
```

For a sequence it says `unless it sets the sequence first` (`the sequences` for several), and
`unless it changes the rows counted above and sets the sequence first` when both fail. The verdict,
the counts and the exit code are as without it.

**A blocked gate says when a count of 0 clears nothing.** When dangers nothing accepts block the
gate, with no drift and no count that says the migration fails, and at least one of those dangers was
counted at 0 rows (a count that was made), one note stands above the next step:

```text
  • A danger blocks even when its count is 0: rows can change before the migration runs
  Next: fix the dangers, or accept them: create bfloo/accepted-dangers.yaml with these lines in a pull request.
```

**When the target has drifted, nothing is counted.** A count rests on the target being what the
deployed commit makes, and the findings name its tables and columns. Each finding that would be
counted says `not counted: production differs from the deployed commit` (the environment's name in
place of `production`).

**`--no-rows`** turns counting off for a run. The gate reads the structure alone: no block is
drawn, the `rows` of every finding in the record is `null`, and one dim line in the footer says so:

```text
• Rows not read: --no-rows
```

**How each count is made.** What the gate's role needs, what counting costs the target, how long it
may take, and when a count is not made are on
[The rows `bfloo gate` counts](gate-rows.md).

### A danger the project's file accepts

A danger that the project's `bfloo/accepted-dangers.yaml` accepts does not block the deploy. The
file is read as the commit being deployed holds it, so the danger accepted is the one the pull
request that was merged accepted, and its review approved. An entry names a danger by its code, its
object and, for a type change, the types before and after, with a `reason`; every value must equal
the finding's exactly, with one exception: a type change is accepted by its final type alone, as
[a deploy that spans several pull requests](#a-deploy-that-spans-several-pull-requests) tells. An
entry with a `database` matches only the database of the target
environment that it names; the gate knows the target's name from the config. Drift is not accepted
by an entry, any more than by the switch below.

The first line says how many dangers were accepted (`passed · 2 dangers accepted`), the counts say
how many too, and each accepted row ends with the file and the line of the entry:
`(accepted, bfloo/accepted-dangers.yaml:5)`. A danger no entry accepts blocks the deploy, and the
next step gives the entry to paste (with a `database` line when the config has more than one
database). An entry that names a danger but differs from it in one key adds a note under the
danger's row (a name that differs is told as the name the commit deployed has, as
[the next section](#a-deploy-that-spans-several-pull-requests) shows); an entry that matches
nothing is not mentioned.

An entry that the commit already deployed (`--deployed`) holds too, with the same code, database and
keys, still accepts, and is told as earlier: `(accepted earlier, bfloo/accepted-dangers.yaml:5)`,
with the note `the entry was already deployed: check that its reason still holds` under its row,
and `1 danger accepted earlier` in the first line. A first line that counts both says
`2 dangers accepted, 1 of them earlier`. A danger `--accept-danger` let through is counted too, and
only its row says which way it passed. What is
accepted does not change: an entry that was there before still lets the danger through.
[Accepted dangers](accepted-dangers.md) tells the file in full, and when to remove an entry
([Old entries](accepted-dangers.md#old-entries)).

### A deploy that spans several pull requests

A deploy often carries more than one pull request: the commit deployed to the target is
`--deployed`, and every pull request merged since is in `--head`. The gate does not judge them one
by one. It judges the **net change from the commit deployed to the head**, and that can differ from
what each review saw:

- **Changes that cancel out show nothing.** A column added by one pull request and dropped by the
  next is no change at all from the commit deployed to the head, so there is no finding. The same
  goes for a type widened and then set back: the gate reports no changes.
- **A rename followed by a drop is a drop, under the name the commit deployed has.** The gate
  compares the structure the commit deployed makes with the one the head makes, and cannot see a
  rename in between: the column it sees dropped is the one the target holds.
- **A type changed twice is one change, from the first type to the last.**

#### A column renamed, then dropped

One pull request renames `users.nick` to `users.nickname`, and the next drops `users.nickname`,
with an entry for `nickname` in `bfloo/accepted-dangers.yaml`. Each pull request's review passes:
the first with a warning for the rename, the second with its danger accepted. Production is at the
commit tagged `deployed-production`, from before both:

```bash
bfloo gate --env production --deployed deployed-production --migrate 'bun run scripts/migrate.ts'
```

```text
bfloo gate · blocked · 1 danger is not accepted

  production matches deployed-production a41468e  ✓ no drift in what was checked
  deployed-production a41468e ──▶ main 9c7e002

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nick   dropped: its data is lost  column-dropped
              bfloo/accepted-dangers.yaml:2 accepts it as nickname; the commit deployed, deployed-production a41468e, has it as nick: accept it under that name for this deploy

  Rows in production
    ✗ users.nick   8,420 of 48,310 rows hold a value: dropping the column loses them

  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml in a pull request.

  ──────────────────────────────
  - code: column-dropped
    schema: public
    table: users
    column: nick
    reason: <why it is safe>
  ──────────────────────────────

  Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger
  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The exit code is `1`. The gate sees `nick` dropped, because `nick` is what the commit deployed has,
and the entry says `nickname`. The note under the row says only what the gate knows: where the
entry is, the name it wrote, the commit deployed and the name that commit has. It does not say a
rename happened, because the gate compares two commits and cannot tell one from an entry with a
typo. A name that differs this way is never accepted: at the gate, **names stay exact**. Accept it
under the name the commit deployed has, in either of two ways:

- Add an entry for the old name beside the other, in a pull request before the deploy: the entry
  printed under the next step is the one to paste. The gate reads the file as the commit being
  deployed holds it, and the entry for `nickname` can stay.
- Or give `--accept-danger` in a job a person approved
  ([what it is for](#what---accept-danger-is-for)).

With the entry for `nick` beside the other, the same gate passes, and the row says which line of the
file accepted it:

```text
bfloo gate · passed · 1 danger accepted

  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nick   dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:7)  column-dropped

  Rows in production
    ✗ users.nick   8,420 of 48,310 rows hold a value: dropping the column loses them
```

The exit code is `0`. The lines between are as above, and so are the lines after.

#### A type changed twice

One pull request changes `orders.amount` from `integer` to `bigint`, and the next from `bigint` to
`numeric(12,2)`, with an entry that says `from: bigint`, the change that pull request made:

```yaml
dangers:
  - code: type-changed-unknown
    schema: public
    table: orders
    column: amount
    from: bigint
    to: numeric(12,2)
    reason: Every amount fits two decimals.
```

The gate sees one change, `integer` to `numeric(12,2)`. An entry accepts a type change **by its
final type**: when its code, `schema`, `table`, `column` and `to` equal the finding's, whatever
its `from` says. The row says so, and what the entry says it went from:

```text
bfloo gate · passed · 1 danger accepted

  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes

  orders
  └─ ✗ amount   type changes from integer to numeric(12,2): bfloo cannot tell whether this loses data or rewrites the table (accepted by its final type, bfloo/accepted-dangers.yaml:2; the entry says from bigint)  type-changed-unknown
```

The exit code is `0`. An entry that is earlier (the commit deployed holds it) reads `(accepted
earlier by its final type, bfloo/accepted-dangers.yaml:2; the entry says from bigint)`, with the
note under its row as for any earlier entry. A type change whose `from` matched too reads as before,
`(accepted, bfloo/accepted-dangers.yaml:2)`. The verdict and the counts are the same either way. In
the record, the finding's `accepted` says how the entry matched: `"match": "final_type"`, with the
entry's own `from` beside its other fields (`"from": "bigint"`), or `"match": "exact"`
([JSON output](json.md#accepted-dangers)).

What the gate loosens, and what it does not:

- It leaves out `from`, for `type-changed` and `type-changed-unknown` alone. Every other key is
  compared exactly, as always: the code (an entry for one type code never accepts a finding of the
  other), `schema`, `table`, `column`, `to`, and `database`. A near miss on `to` reads as in a
  review (`names 'numeric(10,2)': did you mean numeric(12,2)?`).
- An entry that matches exactly wins over one that matches by its final type, whatever their
  order in the file. Among several of one kind, the first in the file is the one named.
- Every other danger (a column, a table or an enum label) is exact at the gate too.

**Why `review` compares both types.** A pull request is one change, and its entry was approved for
exactly it: an entry written for `bigint` to `numeric(12,2)` is the reviewer's yes to that change,
and not to `smallint` to `numeric(12,2)`. A review of the second pull request alone, in this
example, still matches the entry exactly (`"match": "exact"`). The gate judges the deploy as a
whole, and the entry of the second pull request was written before anyone knew which pull requests
one deploy would carry, so it cannot say the type the column had before the first.

### What `--accept-danger` is for

`--accept-danger` lets through the danger findings that the file does not accept, for a deploy a
person has decided is worth it, such as a column drop after its code was removed. The Bfloo CLI
does not ask who you are: the approval is your pipeline's. Set the switch only in a job a person
approved, such as a GitHub environment with required reviewers, and never in the job that runs on
every push. It accepts every danger the run finds, so the job must also run on the commit whose
report the person read, as both examples below do. A run with it says how many findings it let
through, in the first line when the gate passes and in the counts (`1 danger (1 accepted)`), and
marks each of them `(accepted, --accept-danger)`. When the file accepts some dangers and the switch
the rest, the first line counts them together, `2 dangers accepted`, and each row says which way it
passed.
With drift present, the gate is still blocked, and its first line says the drift is why. Accepting a
danger lets the gate pass, not the migration: when the counts say it fails on the rows, the report
says so ([a blocked gate warns](#rows-it-counts-in-the-target)).

### Letting a danger through, with a person's approval

`--accept-danger` must come from a person, never from the job that runs on every push. On GitHub,
that person is a reviewer of an [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
with required reviewers: GitHub pauses a job that names the environment until a reviewer approves
it in the run's page. The workflow then has three jobs:

1. `gate` runs the gate as usual, writes the gate record, and decides what comes next from the
   exit code and the record: `passed` (exit code `0`), `danger` (exit code `1` and no drift in the
   record: only danger findings block), or `stop` (drift, a gate that could not be made, a wrong
   call), which fails the run.
2. `gate-accepting-danger` runs only when the gate blocked on danger alone. It names the
   environment `production-danger`, so it waits for a reviewer. Once approved, it runs the gate
   again, on the same commit, with `--accept-danger` (the target may have changed while it waited,
   and drift still blocks).
3. `deploy` deploys when either gate passed. It alone holds what deploys, as in
   [the workflow without an approval](#a-gate-in-a-github-workflow).

Create the environment `production-danger` in the repository's settings, under Environments, with
the people who may accept a danger as its required reviewers, and select "Prevent self-review" so
the person who pushed cannot approve their own danger.

The three jobs, as one workflow for a repository with required reviewers:

```yaml
name: Deploy

on:
  push:
    branches: [main]

permissions:
  contents: read

concurrency: deploy-production # one deploy at a time

jobs:
  gate:
    runs-on: ubuntu-24.04
    permissions:
      contents: read # and nothing else, whatever the workflow gives
    env:
      PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_READONLY_DATABASE_URL }} # a role that only reads
    outputs:
      verdict: ${{ steps.gate.outputs.verdict }}
      attempt: ${{ github.run_attempt }} # which the job deploy checks
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
          fetch-depth: 0 # the tags and the history the gate needs

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"

      - name: Gate
        id: gate
        run: |
          set +e
          bfloo gate --env production --deployed deployed-production \
            --install 'npm ci' --migrate 'npx prisma migrate deploy' --record gate.json
          code=$?
          set -e
          if [ "$code" -eq 0 ]; then
            verdict=passed
          elif [ "$code" -eq 1 ] && [ "$(jq '.drift | length' gate.json)" -eq 0 ]; then
            verdict=danger
          else
            verdict=stop
          fi
          echo "verdict=$verdict" >> "$GITHUB_OUTPUT"
          test "$verdict" != stop

  gate-accepting-danger:
    needs: gate
    if: needs.gate.outputs.verdict == 'danger'
    environment: production-danger # a required reviewer approves this job before it runs
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    env:
      PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_READONLY_DATABASE_URL }}
    outputs:
      attempt: ${{ github.run_attempt }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
          fetch-depth: 0

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"

      - name: Gate, with the danger accepted
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy' --accept-danger

  deploy:
    needs: [gate, gate-accepting-danger]
    if: >- # one of the two gates passed; the other one was skipped, or blocked
      !cancelled() &&
      (needs.gate.outputs.verdict == 'passed' || needs.gate-accepting-danger.result == 'success')
    runs-on: ubuntu-24.04
    permissions:
      contents: write # to move the tag
    steps:
      - name: Refuse a gate of an earlier attempt
        run: |
          if [ "$GATE_ATTEMPT" != "$GITHUB_RUN_ATTEMPT" ]; then
            echo '::error::The gate did not run in this attempt. Choose "Re-run all jobs", so it does.'
            exit 1
          fi
        env: # of the gate that let the deploy through: the second one, when it ran
          GATE_ATTEMPT: ${{ needs.gate-accepting-danger.outputs.attempt || needs.gate.outputs.attempt }}

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

      - name: Deploy
        run: ./deploy.sh
        env:
          DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}

      - name: Move the tag
        run: git tag --no-sign -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
```

While a run waits for its reviewer, the deploys pushed after it wait too, as `concurrency` runs one
at a time. Approve it or reject it, and the newest of them starts.

#### Without required reviewers

GitHub offers required reviewers in public repositories on every plan, but in a private repository
only on GitHub Enterprise:

| Plan, private repository | Required reviewers | Protected branches | A workflow started by hand |
| ------------------------ | ------------------ | ------------------ | -------------------------- |
| Free                     | no                 | no                 | yes, with write access     |
| Pro, Team                | no                 | yes                | yes, with write access     |
| Enterprise               | yes                | yes                | yes                        |

Without them, keep `--accept-danger` out of every job that runs on a push. Give it only to a
workflow a person starts by hand, from the Actions tab or with `gh workflow run`, and let the
workflow check that the person is one of those allowed to accept a danger. The run records who
started it, and why:

```yaml
name: Deploy accepting danger

on:
  workflow_dispatch:
    inputs:
      commit:
        description: The commit whose blocked gate you read
        required: true
      reason:
        description: Why its danger is accepted
        required: true

permissions:
  contents: read

concurrency: deploy-production # the same name as in the workflow that runs on a push

jobs:
  gate:
    runs-on: ubuntu-24.04
    permissions:
      contents: read # and nothing else, whatever the workflow gives
    env:
      PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_READONLY_DATABASE_URL }} # a role that only reads
    outputs:
      attempt: ${{ github.run_attempt }} # which the job deploy checks
    steps:
      - name: Check who started it, and for which commit
        env:
          STARTED_BY: ${{ github.triggering_actor }}
          COMMIT: ${{ inputs.commit }}
          REASON: ${{ inputs.reason }}
          BRANCH: ${{ github.ref }}
        run: |
          case " alice bob " in # the people allowed to accept a danger
            *" $STARTED_BY "*) ;;
            *) echo "::error::$STARTED_BY may not accept a danger."; exit 1 ;;
          esac
          test "$BRANCH" = refs/heads/main
          case "$GITHUB_SHA" in # main may have moved since the gate you read
            "${COMMIT:?}"*) test "${#COMMIT}" -ge 7 ;;
            *) echo "::error::main is at $GITHUB_SHA now: read the gate of that commit first."; exit 1 ;;
          esac
          echo "Danger of $GITHUB_SHA accepted by $STARTED_BY: $REASON"

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
          fetch-depth: 0

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"

      - name: Gate, with the danger accepted
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy' --accept-danger

  deploy:
    needs: gate
    runs-on: ubuntu-24.04
    permissions:
      contents: write # to move the tag
    steps:
      - name: Refuse a gate of an earlier attempt # and so a re-run by another person
        run: |
          if [ "$GATE_ATTEMPT" != "$GITHUB_RUN_ATTEMPT" ]; then
            echo '::error::The gate did not run in this attempt. Choose "Re-run all jobs", so it does.'
            exit 1
          fi
        env:
          GATE_ATTEMPT: ${{ needs.gate.outputs.attempt }}

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

      - name: Deploy
        run: ./deploy.sh
        env:
          DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}

      - name: Move the tag
        run: git tag --no-sign -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
```

The commit is the one the blocked run was for, in full or its first seven characters or more. A
change merged since then may bring a danger of its own, so the workflow stops when `main` has moved.

Anyone with write access to the repository can change that list. On Pro or Team, protect the
default branch with required pull request reviews, so a change to the workflow needs an approved
review too. On Free, the line is drawn at write access.

### What your commands are given

The gate runs where a deploy is decided, and the environment there may hold what deploys: the
target's address and password, cloud keys, tokens. Your `--install` and `--migrate` commands run
code you do not control line by line (a dependency's install script, the migration tool), so they do
not start from that environment.

**A small environment is not a wall.** A command runs as the same user, on the same machine, as the
rest of its job, so it can read what the job holds elsewhere: another process's environment, a file,
a stored token. What a job does not hold, no command in it can read. So give the gate a job of its
own, whose only secret is the address of a role that only reads, as
[the example workflow](#a-gate-in-a-github-workflow) does.

The commands start from a small environment, made in this order:

1. These variables of the shell, each only when the shell has it: `PATH`, `HOME`, `USER`, `SHELL`,
   `LANG`, every `LC_*` variable (`LC_ALL`, `LC_CTYPE` and the others), `TZ`, `TMPDIR`, `TERM` and
   `CI`.
2. The variables you name with `--pass-env`, again only when the shell has them.
3. The throwaway's address, in `--url-variable` (`DATABASE_URL` when left out). Nothing overrides
   it: a variable of that name in the shell, or named in `--pass-env`, never reaches the commands.
   For a database the Bfloo CLI started, the address ends with `?sslmode=disable`, and one you gave
   is passed on exactly as you wrote it
   ([more](migrate-command.md#a-tool-that-asks-for-tls-or-rejects-sslmode)).

Nothing else of the shell is given. A tool that needs a token to install its dependencies, or a
proxy to reach the registry, gets it by name:

```bash
bfloo gate --env production --deployed v1.4.0 --install 'npm ci' \
  --migrate 'npx drizzle-kit migrate' --pass-env NPM_TOKEN,HTTPS_PROXY
```

`--pass-env` takes names separated by commas (an option cannot be given twice). A space around a
name is dropped, and a name given twice counts once. A name the shell does not set is no error:
it is not given, and a command that fails says so (below). `--pass-env` is for the gate only: a
review's commands get the whole environment, as [`bfloo review`](review.md#environment-variables)
says.

Two kinds of variable are **never given**, whatever the call says:

- **The variables the target's connection reads** in `bfloo/config.yaml`, so a tool cannot reach
  your production database by them. Naming one in `--pass-env` is a wrong call (exit code 2),
  said once the config is read, before the target is checked or anything runs:

  ```text
  ✗ bfloo gate never gives your commands the variables its target is reached by

    variable   PRODUCTION_DATABASE_URL

    Next: leave PRODUCTION_DATABASE_URL out of --pass-env.
  ```

- **The libpq variables** (`PGHOST`, `PGPASSWORD`, and every name starting with `PG` and a capital
  letter), which would make a tool that connects through libpq reach your own database. Naming one
  is a wrong call too:

  ```text
  ✗ --pass-env can't give 'PGHOST': libpq's variables are never passed to your commands; the throwaway's address is in DATABASE_URL

    Next: bfloo gate --help lists every option.
  ```

The other wrong calls, all exit code 2, each said with what was typed in single quotes: an empty
list (`--pass-env ""`), an empty name (`--pass-env "A,,B"`), and a name that is not letters, digits
and underscores or that starts with a digit.

Docker and git, which the Bfloo CLI runs itself, are not your commands: they run with the
environment of the job, so Docker finds its daemon (`DOCKER_HOST`) and git its credentials, less the
variables the target's connection reads, which neither needs. The Bfloo CLI finds both programs
before your commands run and keeps to those two files, so a command that changes what `PATH` leads
to does not change which git or Docker runs after it.

**A token the checkout stored is said.** `actions/checkout` keeps the job's token in the folder's
git settings unless it is told not to, and your commands can read it there. When the checkout holds
one, the gate's report says so at its end, and the verdict and the exit code stay as they are:

```text
⚠ this checkout stores a git token, which your commands can read; its checkout step leaves it out with persist-credentials: false
```

**A command that fails says what it had.** Every error that names your command, whatever its end
(an exit code, a signal, its time limit, an interrupt, or an exit code 0 that made no tables),
has an `environment` field after how it ended. It lists the names the command was given, never a
value, and the names `--pass-env` asked for that the shell does not set:

```text
✗ bfloo gate could not be made: the migrate command failed at the deployed commit

  command       bun run scripts/nope.ts
  commit        adfd243 (main)
  ended         exit code 1
  environment   PATH, HOME, USER, SHELL, TMPDIR and DATABASE_URL; pass more with --pass-env

  The end of its output
  │ error: Module not found "scripts/nope.ts"

  Next: run the command in a clean checkout of main to see why.
```

With `--pass-env NPM_TOKEN` and no `NPM_TOKEN` in the shell, the field reads
`PATH, HOME, USER, SHELL, TMPDIR and DATABASE_URL; NPM_TOKEN is not set; pass more with --pass-env`
(`NPM_TOKEN and HTTPS_PROXY are not set` for two). The names are in the order of the list above,
the passed ones in the order you gave, and the address's variable last. With `--json`, the same
sentence is in the message of the problem.

### Keep the production address out of the checkout's files

The Bfloo CLI gives your commands none of the variables the target's connection reads in the config
([what your commands are given](#what-your-commands-are-given)), so a tool that reads those (Rails
or Django settings reading a `DB_HOST`, say) finds no way to production in the replay and fails
rather than migrating it.

It cannot remove a file. The replay's checkouts hold the files you committed, and a tool that reads
a file itself (a `.env` loaded by dotenv, a committed `database.yml` with a host) would read a
production address in it and migrate production. So:

- keep the production address, and its password, in the deploy job's secrets and variables, never
  in a file of the repository or of the job's checkout.

## Environment variables

| Variable                    | What it does                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `BFLOO_REPLAY_DATABASE_URL` | The address of the empty throwaway database. When it is not set, Docker starts one. |
| Those the config reads      | The target's address, as `bfloo ping` reads it: set in the job, never in a file.    |

Your install and migrate commands start from a small environment, not from the job's: only the
variables [listed above](#what-your-commands-are-given) and those `--pass-env` names, never the
variables the target's connection reads and never the libpq variables (`PGHOST`, `PGPASSWORD`, and
every name starting with `PG` and a capital letter), and with the throwaway's address in
`--url-variable`. Their output has the address and password replaced by `***`.

## Exit codes

| Code | When                                                                                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The gate was made and passes.                                                                                                                                                                                                         |
| `1`  | The gate was made and blocks: drift, or a `danger` finding that neither the file nor `--accept-danger` accepted. With no report, a variable of Bun's made it [stop before it started](how-it-works.md#what-the-bfloo-cli-never-does). |
| `2`  | The call is wrong, as listed below.                                                                                                                                                                                                   |
| `3`  | The Bfloo CLI crashed: a bug, said on stderr with its stack.                                                                                                                                                                          |
| `4`  | The gate could not be made. The reason is said on stderr.                                                                                                                                                                             |

The call is wrong (`2`) when:

- `--env`, `--deployed` or `--migrate` is left out;
- `--base` is given (a gate takes `--deployed`);
- `--time-limit` is not a whole number of minutes from 1 to 35791;
- `--rows-time-limit` is not a whole number of seconds from 1 to 3600, or is given with `--no-rows`;
- `--pass-env` holds an empty list, an empty name, a name that is no variable's, a libpq variable
  or one the target's connection reads;
- `--env` names an environment the config does not have.

A number with a minus sign, such as `--rows-time-limit -5`, is a bad value, and the error echoes it.

The gate could not be made (`4`) when:

- there is no project, or its config has problems;
- the environment lists no database or several, or a variable its connection reads is not set;
- the target cannot be reached, refuses the connection, or is not PostgreSQL 15 to 18;
- the folder is in no git repository, or `--deployed` or `--head` names no commit;
- `BFLOO_REPLAY_DATABASE_URL` is unusable or names the target, or it is not set and Docker is not
  installed, not running or cannot start the image;
- the project's `bfloo/accepted-dangers.yaml`, as the commit being deployed holds it, has problems.
  It is checked after the target and before the throwaway database starts or any migration runs,
  and every problem is listed at once with its line, its place and the text that puts it right
  (`invalid_acceptances` with `--json`), or git cannot show that file at that commit. A file of
  more than 1 MiB is such a problem (`bfloo/accepted-dangers.yaml is 3.2 MiB; the limit is
1 MiB.`), and the list shows its first 20 problems and counts the rest;
- the throwaway database holds a table in the schemas compared (the error names every one it
  found, as [`review`](review.md#which-schemas-it-compares) does);
- none of the schemas the target's database lists is in any database the run read: the deployed
  commit's, the head's or the target (the migrations ran, so a name may be misspelt). It is said
  after the target is read, as a problem of the config (`config` with `--json`);
- another run of the Bfloo CLI is using the throwaway database at the address in
  `BFLOO_REPLAY_DATABASE_URL` (the error names the address and says to give each run its own);
- the lock on the throwaway database at that address can't be taken (the address can't be reached,
  the server refuses a setting the lock needs, a pooler refuses its transaction), which ends the
  run before any command runs, or is lost while the replay runs, which stops it at its next step
  with no verdict, even when the command that was running finished;
- the throwaway database can't be read right after the lock is taken, with no answer in time (a
  pooler whose pool for the database is one server connection has none free beside the lock's);
- the throwaway database runs another major version than the target's, whether it is the address
  in `BFLOO_REPLAY_DATABASE_URL` or the container started from `--engine-image` or the config's
  `image` (read before your commands run). The error says both,
  `the throwaway database is PostgreSQL 16, and production runs PostgreSQL 17` (`production` is
  the environment `--env` names), and what to change;
- the throwaway database given in `BFLOO_REPLAY_DATABASE_URL` is in another encoding than the
  target's, read with its major before your commands run (the error says both,
  `the throwaway database is in the encoding UTF8, and production is in LATIN1`), or the
  throwaway the Bfloo CLI started would not make its database in the target's encoding (a role
  that may not create a database), in the server's own words;
- your install or migrate command fails, runs past `--time-limit` or is ended by a signal. The one
  exception is a command that fails at a deployed commit with no migrations yet and made no table,
  no enum type and none of the schemas the config lists: the gate takes that commit as an empty
  database ([First deploy](#first-deploy));
- your migrate command ends with exit code 0 at both commits and made no tables in the schemas
  compared, not even an enum type, a migration tool's own table kept in one of them, or one of
  those schemas itself: there is nothing to compare, and the gate would pass for ever. It is said
  after the target is read, and after the refusal above of a run in which none of the listed
  schemas exists, which comes first, so a target that holds a listed schema is never shown as drift
  against a command that did nothing. A first migration (of tables, of enum types or of a schema)
  and a project whose tool made only its own table in a schema compared are not this; see
  [A migrate command that made no tables](migrate-command.md#a-migrate-command-that-made-no-tables);
- the gate cannot read a definition it has to compare: a column's type, default or generation
  expression, a partition's bound, a partitioned table's key, a check, a constraint or an index
  that holds something Bfloo does not read in the replay or on the target (only one that both
  databases hold and that it has to compare: a constraint or an index on one side only is drift,
  never read, and so is a key whose strategy or columns already differ); or two servers it
  cannot compare: a big-endian server against a little-endian one (ARM and x86 are both
  little-endian and compare), a server whose byte order it cannot tell, or two majors. The error
  says which definition, on which side and why
  (`Bfloo cannot read how PostgreSQL 17.12 stores the default of the column id of public.users on production`,
  or `the check users_score_check of public.users`, `the index users_email_idx of public.users`,
  `the partition key of public.events`),
  or which servers, and asks you to report it (`compare_failed` with `--json`). The gate never
  calls such a definition drift or no drift. One kind it refuses on purpose, not for a gap: a
  definition that holds a value of a type that holds ids (`oid`, `xid` and the others), which
  mean nothing in another database. The error names the type and what it holds, and says what to
  do instead: name an object through an OID alias type such as `regclass`
  (`'public.users'::regclass`), compared by the object's name, or keep the value out of the
  definition. No option lets it through, neither `--accept-danger` nor `--deployed`;
- the file asked for with `--record` cannot be written. The gate is still printed.

A pipeline can therefore tell a deploy that is blocked (`1`) from a tool that could not check it
(`4`). Decide for yourself whether `4` stops the deploy; stopping it is the safe choice. With
`--json`, a gate that could not be made prints a problem document instead of the record; see
[JSON output](json.md). All the codes are in [Exit codes](exit-codes.md).

## JSON output

`--json` prints the gate record as one line of JSON, and `--record` writes the same document,
indented. It is the [`bfloo review`](review.md#json-output) record with these differences:

- `outcome` is `passed`, or `blocked` when there is drift or a danger finding that was not accepted.
- The commit given to `--deployed` is named `deployed`, where a review's record has `base`.
- It has two more fields, `environment` and `drift`.
- Its `database` is the target's, and its `run.major_from` is always `database`.
- The `accepted` of each finding also says `--accept-danger` when that let the danger through.
- Each finding has `rows`, what the gate counted for it.

[The gate record](json.md#the-gate-record) holds the fields and a sample, and
[a finding's rows](json.md#a-findings-rows) the `rows`.

## Examples

The examples run in a project whose `bfloo/config.yaml` has an environment `production` with one
database, read from the variable `PRODUCTION_DATABASE_URL`, and whose pipeline sets that variable.
Each one shows the lines that differ. The footer is as in the first.

### A danger finding blocks the deploy

```bash
bfloo gate --env production --deployed main --migrate 'bun run scripts/migrate.ts' --record gate.json
```

```text
bfloo gate · blocked · 1 danger is not accepted

  production matches main 8dacecd  ✓ no drift in what was checked
  main 8dacecd ──▶ drop-nickname 564d7ef

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them

  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines in a pull request.

  ──────────────────────────────
dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger
  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked

  Wrote the record to gate.json.
```

The exit code is `1`. The first line is the command, the outcome and why. The next two lines say
what was checked: the target against the commit deployed (`✓ no drift in what was checked`, or `✗`
and the number of differences), and the two commits compared. A function or a trigger made by hand
on the target is not looked for, so it is no drift: the end of the report lists every kind of
object that was checked and that was not. Under them the `Schemas` block says which schemas the
gate compared and which it did not; the not compared row lists the schemas of the three databases
the gate read: the deployed commit's, the head's and the target's. A listed schema that none of
them has is marked on its row and has a line under the block, as in
[`bfloo review`](review.md#which-schemas-it-compares); it changes no count and no verdict. The
rest reads as in
[`bfloo review`](review.md#what-the-text-shows): the counts, the findings as a tree by table, the
next step, and the footer, with the references not checked and the tables left out.

The entry to paste is printed between two dim rules as the file holds an entry, two spaces in with
no bar, so it pastes under `dangers:`. When the commit being deployed holds no
`bfloo/accepted-dangers.yaml`, as here, the next step says to create the file with these lines, and
the lines between the rules are the whole new file, `dangers:` first at the left edge; with a file,
it says `add this entry to` it. Both end with `in a pull request`: that is where the project's file
changes. The line under the rules is the other way, at deploy: `--accept-danger`, which a person
approves in the job that sets it (see
[Letting a danger through with a person's approval](#letting-a-danger-through-with-a-persons-approval)).
A link to [Accepted dangers](accepted-dangers.md) follows. A danger
that an entry names exactly for another database than the target's is told under its row
(`... accepts this for the database analytics; this run checks main`), as
[Accepted dangers](accepted-dangers.md#which-database-an-entry-applies-to) shows.

When the head is the commit checked out in your folder and the file there differs from the
commit's, the text adds a line above the next step, as
[A file with changes not committed](#a-file-with-changes-not-committed) shows. The line is not in
the record or `--json`.

### A file with changes not committed

The same gate, in a folder where `bfloo/accepted-dangers.yaml` is new and not committed. The line
sits above the next step:

```text
  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them

  • bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit (drop-nickname 35d7349)

  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines in a pull request.
```

The line ends with the head's name and its short hash. The gate reads the commit, so commit the
file first.

### A person approved the danger

```bash
bfloo gate --env production --deployed main --migrate 'bun run scripts/migrate.ts' --accept-danger
```

```text
bfloo gate · passed · 1 danger accepted

  2 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, --accept-danger)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them
```

The exit code is `0`.

### The project accepted the danger in a pull request

The same deploy, when the commit being deployed holds the entry of
[`bfloo review`](review.md#a-danger-the-project-accepts) in `bfloo/accepted-dangers.yaml`, and
no `--accept-danger` is given. Only the row differs:

```text
bfloo gate · passed · 1 danger accepted

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:5)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added
```

The exit code is `0`.

### An entry the deployed commit already holds

When the commit deployed now holds the same entry, the danger still passes, and the first line
and the row say the entry is earlier, with a note to check its reason:

```text
bfloo gate · passed · 1 danger accepted earlier

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:5)  column-dropped
  │                      the entry was already deployed: check that its reason still holds
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added
```

The exit code is `0`.

### The target has drifted

Someone added a column and a table to production by hand, and made `users.email` nullable. Here
`--accept-danger` is given, and the drift blocks anyway:

```bash
bfloo gate --env production --deployed main --migrate 'bun run scripts/migrate.ts' --accept-danger
```

```text
bfloo gate · blocked · production has drifted from what main deploys

  production ≠ main 7ecf845  ✗ 3 differences
  main 7ecf845 ──▶ drop-nickname 6775104

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  2 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  Drift on production
  ✗ audit   table only on production
    users
  ├─ ✗ email   differs: nullable on production, NOT NULL expected
  └─ ✗ phone   column only on production (text)

  Findings
  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, --accept-danger)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Rows in production
    – users.nickname   not counted: production differs from the deployed commit

  Next: put production right, or deploy what it holds. Nothing lets drift through. If production is not at main 7ecf845, give the commit deployed there with --deployed.
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The exit code is `1`. The text lists the first 20 differences, and the record holds all of them. The
same limit of 20 applies to the findings. When there are more, a line under the list says how many
and how to see them:

```text
  and 4 more differences: --record <file> writes them all
```

When the run writes the record with `--record`, the line says where the rest is, for findings as
for differences:

```text
  and 4 more differences: the record holds them all
```

The next step has two sentences, and the second is there only when there is drift. The first is for
a database someone changed. The second is for a wrong `--deployed`: the same report is what a gate
shows when production was never touched but runs another commit than the one you gave, so before
looking in the database, check that `main` is what runs on production. It names the environment,
the ref you gave and its short commit, as the line above them does.

When a check, an index, a default or another definition differs, its row says what differs, one
clause for each difference, with the target first and what the deployed commit makes after it. Here
three checks and an index of a production database differ:

```text
  Drift on production
  users
  └─ ✗ users_code_check   check constraint differs: calls extensions.norm(text) on production, public.norm(text) expected
  items
  ├─ ✗ items_name_check   check constraint differs: uses similarity(text, text) of your own (public) on production, pg_trgm's expected
  ├─ ✗ items_score_check  check constraint differs: the constant 0.4 on production, 0.3 expected
  └─ ✗ items_name_idx     index differs: operator class gist_trgm_ops (gist) on production, gin_trgm_ops (gin) expected
```

The first row calls a function of another schema than the one expected. The second calls a
function of your own that prints as the extension's does. The third holds another constant,
written as its value. The fourth is an index on another operator class. A clause begins with one
of these words: `calls` (another function), `operator`, `type`, `collation`, `operator class`,
`references` (another table, sequence, index or other relation), `column` (another column),
`the constant`, `uses` (two functions that print alike and are not the same one) or `definition`,
which shows both definitions as PostgreSQL prints them (on one line, where PostgreSQL prints
several, as it does a `CASE`) when the gate cannot say more, such as
`definition CHECK (b) on production, CHECK (a) expected`. When the two definitions print alike, the
clause says so once, `definition CHECK (a) on both, stored differently`, and so does a default or
an expression (`default now() on both, stored differently`). An object of your own is written with
its schema, `public.norm(text)`; an extension's with the extension,
`similarity(text, text) of pg_trgm`.
The record's [`drift`](#json-output) holds the same differences, each with its part, its kind and
both sides.

A difference names one state for each side, never the same fact twice: `NOT ENFORCED on production,
enforced expected` for a PostgreSQL 18 constraint turned off by hand, `NOT NULL (NOT VALID) on
production, nullable expected` for a column whose `NOT NULL` was added without checking what was
there, `generation virtual on production, stored expected` for a generated column that holds its
value the other way. A constraint's state is not repeated as a difference of its definition: a
foreign key turned `NOT ENFORCED` by hand reads `foreign key differs: NOT ENFORCED on production,
enforced expected`, and only another rule (another column, another check) adds its definition.

A partitioned table split by another key than the one your migrations make is one difference, with
the key each side holds as PostgreSQL prints it: `✗ events   differs: split by LIST (region) on
production, RANGE (created_at) expected`. The keys are shown, not compared: two keys that print
alike but refer to other things (another operator class, collation or function) are told apart, and
two that print differently but refer to the same things are not. Once a table's key differs, no
change of the bounds of its partitions is told, as the key already says it; a partition attached
to the table or detached from it still is. A table partitioned on one side and plain on the other
is the difference of its kind, not of its key.

### The gate could not be made

Each of these ends with exit code `4`, and says why on stderr as an error: what failed, where and
why in labelled lines, and one step to take. On a terminal, the checklist of the steps that ran
comes first, and a blank line sets the error apart from it. A variable the target's connection reads is not set:

```text
✗ bfloo gate could not be made: production could not be reached

  database   main
  variable   PRODUCTION_DATABASE_URL (not set)

  Next: set PRODUCTION_DATABASE_URL in the shell or a file the environment reads.
```

The target does not answer. The address is the host and port only, never a user or a password. A
target that is reached but cannot be read says `production could not be read` in the same shape.

```text
✗ bfloo gate could not be made: production could not be reached

  database   main
  address    localhost:54999
  why        localhost:54999 refused the connection

  Next: start PostgreSQL there, or check the host and port.
```

`why` is a short phrase, and `Next` is what the failure says to do. A failure with nothing more to
say than to try again, such as a refused password, gets the two commands that check the connection
instead:

```text
✗ bfloo gate could not be made: production could not be reached

  database   main
  address    127.0.0.1:54703
  why        the server refused the password for postgres, or has no role by that name

  Next: bfloo ping --env production checks the connection; bfloo env --env production shows where its variables come from.
```

A connection that asks for TLS that checks nothing on another machine's server is refused before
any connection, with the text to write in the config, shown to copy:

```text
✗ bfloo gate could not be made: production could not be reached

  database   main
  why        PRODUCTION_DATABASE_URL asks for sslmode=require: the connection is encrypted, but nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file

  Fix:
  │ allow_unverified_tls: true

  Next: add it to the connection main in the config, if you accept a connection that checks nothing on the server.
```

The target answers, but a read does not finish in time. Another session may hold a lock on a table
the run reads, as a migration that is running does, or the server may be busy, or the network may
have stalled. The words do not blame the host, as the server did answer, and say where to look:

```text
✗ bfloo gate could not be made: production could not be read

  database   main
  address    127.0.0.1:54703
  why        127.0.0.1:54703 answered, but a read did not finish in time

  Next: look in pg_stat_activity and pg_locks for another session's lock or a busy server, or check the network, then run it again.
```

The same words are said for any read of the target or of the throwaway database once the connection
is made. A connection that does not answer in time while it is made keeps `didn't answer in time`,
with the host and the network to check.

The target answers but runs a PostgreSQL version the gate does not work with:

```text
✗ bfloo gate could not be made: production runs a PostgreSQL version bfloo does not support

  database   main
  address    localhost:54999
  why        localhost:54999 runs PostgreSQL 14.12: Bfloo supports PostgreSQL 15 to 18.

  Next: use a database on PostgreSQL 15 to 18, the versions the gate works with.
```

The throwaway database is the target:

```text
✗ bfloo gate could not be made: the throwaway database is the target

  variable   BFLOO_REPLAY_DATABASE_URL
  target     main of production

  Next: the replay runs migrations: set BFLOO_REPLAY_DATABASE_URL to a separate empty PostgreSQL database.
```

Another run is using the throwaway database (the first run holds a lock on it until it ends; the
field is the host, the port and the database, never a user or a password, and with `--json` the
problem has the kind `no_database`):

```text
✗ bfloo gate could not be made: another bfloo run is using the throwaway database

  address   127.0.0.1:55440/replay

  Next: give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.
```

The lock on the throwaway database could not be taken (the address can't be reached, the server
refuses a setting the lock needs, or a pooler refuses its transaction, as PgBouncer in statement
mode does): the run ends before any command runs, and `why` is the reason in a short phrase, never
with a user or a password. With `--json` the problem has the kind `no_database`
([the same error in `bfloo review`](review.md#the-throwaway-database-could-not-be-locked)):

```text
✗ bfloo gate could not be made: the throwaway database could not be locked

  why   127.0.0.1:55440 answered with an error: transaction blocks not allowed in statement pooling mode

  Next: check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.
```

When the failure has advice of its own, it comes first, and the choice to leave the variable unset
follows: `Next: start PostgreSQL there, or check the host and port, or leave
BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker.` for a
refused connection, and `Next: create it, or check the database's name, or leave
BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker.` for a
database that does not exist. A failure with no advice of its own keeps the words above.

The lock was lost while the replay ran (a pooler's idle limit, the server or the network ended its
connection), or the check before the outcome could not confirm it still held (the database said it
is not, or gave no answer in time): the gate stops at its next step and gives no verdict, even
when the migrate command that was running finished, and even when a command failed, since another
run may have replayed on the database meanwhile. Exit code `4`, and with `--json` the problem has
the kind `replay_failed`
([what the two reasons say](review.md#the-throwaway-databases-lock-was-lost)):

```text
✗ bfloo gate could not be made: the throwaway database's lock was lost

  address   127.0.0.1:55440/replay
  why       the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it

  Next: run it again, and if the lock is lost again, set BFLOO_REPLAY_DATABASE_URL to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's idle_transaction_timeout).
```

The throwaway database could not be read, which is not the read of the target, but of the database
the migrations are replayed on. A pooler whose pool for it is one server connection has none free
for the read of the server's version, which comes right after the lock is taken, so the read gets
no answer in time. Exit code `4`, and with `--json` the problem has the kind `replay_failed`
([what it says and why](review.md#the-throwaway-database-could-not-be-read)):

```text
✗ bfloo gate could not be made: the throwaway database could not be read

  why   127.0.0.1:55440 didn't answer in time, and a pooler may have no server connection free beside the one the run's lock holds

  Next: give the pooler a pool of two or more server connections for this database (PgBouncer's default_pool_size), or set BFLOO_REPLAY_DATABASE_URL to the database's direct address.
```

The throwaway database runs another major version than the target (the field is `address` for a
database in `BFLOO_REPLAY_DATABASE_URL`, and `image` for a container the Bfloo CLI started from
`--engine-image` or the config's `image`; it is read before any of your commands runs, and with
`--json` the problem has the kind `no_database`):

```text
✗ bfloo gate could not be made: the throwaway database is PostgreSQL 17, and production runs PostgreSQL 16

  address   127.0.0.1:55440/replay

  Next: give a PostgreSQL 16 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.
```

The throwaway database given in `BFLOO_REPLAY_DATABASE_URL` is in another encoding than the target
(read with its major, before any of your commands runs; with `--json` the problem has the kind
`no_database`):

```text
✗ bfloo gate could not be made: the throwaway database is in the encoding UTF8, and production is in LATIN1

  address   127.0.0.1:55440/replay

  Next: give a database in the encoding LATIN1 in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.
```

The throwaway the Bfloo CLI started would not make the database in the target's encoding, because
the image's role may not create a database (the server's own words are in `why`; the container is
removed, and with `--json` the problem has the kind `no_database`):

```text
✗ bfloo gate could not be made: the throwaway PostgreSQL could not make its database in the encoding LATIN1

  why     127.0.0.1:55440 answered with an error: permission denied to create database
  image   registry.example.com/team/postgres:16

  Next: use an image whose role may create a database, or give a database in the encoding LATIN1 in BFLOO_REPLAY_DATABASE_URL.
```

A failed migrate command, a folder in no git repository, a ref that names no commit and Docker
that cannot start the throwaway database are said as they are for
[`bfloo review`](review.md#a-migrate-command-that-fails), with `bfloo gate` in the first line. The
gate's error for a failed command has one more field, `environment`, which says what the command
was given ([what your commands are given](#what-your-commands-are-given)). A record that cannot be
written is `✗ bfloo gate could not write <file>`.

```text
✗ No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it

  Next: bfloo init starts one.
```

A throwaway database that holds a table in the schemas compared. The error names every table, as
[a review's](review.md#which-schemas-it-compares) does:

```text
✗ bfloo gate could not be made: the throwaway database is not empty

  database   replay
  address    localhost:54329
  holds      2 tables in the schemas compared: public.orders, public.profiles

  Next: set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database: the replay runs your migrations on it.
```

None of the schemas the target's database lists is in the database the deployed commit made, the
one the head made or the target: a name misspelt, or a schema your migrations never make. The
migrations ran, and the names are quoted as written:

```text
✗ bfloo gate could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'ap'

  migrations   ran at both commits

  Next: check the names of the schemas in bfloo/config.yaml, then run it again.
  See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

### A call that is wrong

```bash
bfloo gate --env staging --deployed main --migrate 'bun run scripts/migrate.ts'
```

```text
✗ bfloo/config.yaml has no environment 'staging'

  environments   production

  Next: bfloo env lists every environment and what it reads.
```

The exit code is `2`.

`--base`, which `bfloo review` takes, is a wrong call for the gate:

```bash
bfloo gate --env production --base main --migrate 'bun run scripts/migrate.ts'
```

```text
✗ bfloo gate has no option --base. Did you mean --deployed?

  Next: bfloo gate --help lists every option.
```

The exit code is `2`.

## See also

- [`bfloo review`](review.md): the same replay on a pull request, with no database to check.
- [The rows `bfloo gate` counts](gate-rows.md): how each count is made, what the role needs, what
  counting costs and when a count is not made.
- [Writing a migrate command](migrate-command.md): what `--migrate` must do.
- [The config file](config.md): environments, connections and `env_files`.
- [Findings](findings.md): every finding, and the safe way to write the step.
- [How it works](how-it-works.md), [JSON output](json.md) and [Exit codes](exit-codes.md).
