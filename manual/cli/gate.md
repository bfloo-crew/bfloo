# `bfloo gate`

`bfloo gate` runs in a deploy pipeline, before your own migrate command runs on a real database.
It checks two things and blocks the deploy when either fails: the database is what the commit
deployed now makes (it has not drifted), and the commit about to be deployed does nothing
dangerous. It reads the database and never writes to it. Besides the database's structure, it counts
the rows that some findings are about, and shows the numbers beside the findings
([Rows it counts in the target](#rows-it-counts-in-the-target)).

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

This job is an example to adapt: the migrate command is that of a Prisma project, and `./deploy.sh`
stands for what deploys yours, its migrations included. The quick starts for
[Drizzle](quick-start-drizzle.md), [Prisma](quick-start-prisma.md) and
[dbmate](quick-start-dbmate.md) go through this job step by step, each with its tool's commands. For
another tool, take `--install` and `--migrate` from
[One command for each tool](migrate-command.md#one-command-for-each-tool). If the deployed commit
has no migrations yet, see
[When the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet).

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
  contents: write # to move the tag

jobs:
  deploy:
    runs-on: ubuntu-24.04
    env:
      PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0 # the tags and the history the gate needs

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH" # so the next steps find bfloo

      - name: Gate
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy'

      - name: Deploy
        run: ./deploy.sh # yours: what deploys your project, its migrations included
        env:
          DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}

      - name: Move the tag
        run: git tag -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
```

#### Knowing which commit is deployed

`--deployed` must be the commit running on the target now, the one whose migrations the target
holds. The Bfloo CLI cannot know it: **your pipeline knows it, and passes it.** The gate uses it as
given: it is not a merge base, and the gate does not look for a better one.

One common way is to move a git tag to the commit each deploy puts live, and to give that tag as
`--deployed`, as the workflow above does: its last step moves the tag. The tag must be fetched in
the deploy job, which `fetch-depth: 0` does there. Nothing here is something the Bfloo CLI does for
you: it only reads the commit you give.

Run the tag step only when the deploy succeeded. It force-moves a tag that only your pipeline
writes: give the deploy job nothing else to force-push, and never use a branch name.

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

**When the target is empty**, because nothing was ever deployed to it, that is a commit from before
your first migration, such as the first one of the repository. The gate then compares the empty
database with a commit that makes nothing, finds no drift, and reads every table as added. It runs
your commands at that commit too, which has no migrations: give them
[the guard](migrate-command.md#the-guard), or the run stops with exit code 4. Start at step 2 with
that commit. If your first commit already has migrations, there is none to give: run the first
deploy without the gate, then make the tag at the commit you deployed.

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

| Option              | Value       | Default                                                         | What it does                                                                                                                                                                                                                                                   |
| ------------------- | ----------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--env`             | `<name>`    | required                                                        | The environment in the config whose database is the target.                                                                                                                                                                                                    |
| `--deployed`        | `<ref>`     | required                                                        | The commit deployed to the target now, whose migrations the target should hold. It must be the commit running on the target.                                                                                                                                   |
| `--head`            | `<ref>`     | `HEAD`                                                          | The commit to deploy.                                                                                                                                                                                                                                          |
| `--migrate`         | `<command>` | required                                                        | The command that runs your migrations, run in a shell in each checkout.                                                                                                                                                                                        |
| `--install`         | `<command>` |                                                                 | A command to run first in each checkout, such as `npm ci`.                                                                                                                                                                                                     |
| `--url-variable`    | `<name>`    | `DATABASE_URL`                                                  | The variable your tool reads the database address from.                                                                                                                                                                                                        |
| `--time-limit`      | `<minutes>` | `10`                                                            | Minutes each command may run, 1 to 35791.                                                                                                                                                                                                                      |
| `--engine-image`    | `<image>`   | the config's `image`, else the pinned `postgres:<major>-alpine` | The Docker image of the throwaway PostgreSQL, used when the Bfloo CLI starts the database itself (`BFLOO_REPLAY_DATABASE_URL` not set). It wins over the config's `image`, and must run the same major version as your database (PostgreSQL 15, 16, 17 or 18). |
| `--pass-env`        | `<names>`   |                                                                 | Variables your commands also get, by name, separated by commas. [What your commands are given](#what-your-commands-are-given) says which they get without it.                                                                                                  |
| `--accept-danger`   |             |                                                                 | Lets through the dangers the project's file does not accept. Set it only in a job a person approved. Drift is never let through.                                                                                                                               |
| `--no-rows`         |             |                                                                 | Does not count the target's rows that the findings are about ([what the gate counts](#rows-it-counts-in-the-target)).                                                                                                                                          |
| `--rows-time-limit` | `<seconds>` | `60`                                                            | Seconds all the row counts together may take, 1 to 3600. A call that gives it with `--no-rows` is wrong.                                                                                                                                                       |
| `--record`          | `<file>`    |                                                                 | Writes the gate record's JSON to this file.                                                                                                                                                                                                                    |
| `--json`            |             |                                                                 | Prints the gate record as JSON, for scripts and agents.                                                                                                                                                                                                        |
| `-h`, `--help`      |             |                                                                 | Shows the help.                                                                                                                                                                                                                                                |

An empty text counts as left out for every option except `--time-limit`, `--rows-time-limit` and
`--pass-env`, which refuse it.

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
environment lists), checks that the server runs PostgreSQL 15 to 18, and reads the structure in a
read-only transaction. Unless `--no-rows` is given, it then counts the rows of the findings it can
count, in read-only transactions too ([below](#rows-it-counts-in-the-target)). It keeps no history
and writes nothing to the target, and the address and password are never printed.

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
16.16.`, in full as the server names it, which the record holds as `engine_version`), and its
record holds both lists as `checked` and `not_checked`, whatever its outcome. The two lines are
`Checked:` and `Not checked:`, the same in every report. A change to a view, a function, a trigger,
a sequence, a row-security policy, a role, a grant or a row, or to any other thing that is not
under `Checked`, is neither drift nor a finding
([what a snapshot reads and does not read](how-it-works.md#what-a-snapshot-reads)).

The footer's groups are a blank line apart, with no title over any, in this order: the line of the
PostgreSQL version; the [references not checked](#references-not-checked); the tables left out; the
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
NULL, a unique key fails if two rows share a value, a check fails if one row's expression is false,
a foreign key fails if a row's key matches no row of the table it points at, an enum label the
change removes fails if a row still holds it, a change to a narrower type fails if a row holds a
value the type cannot hold, and a column or a table the change drops takes the data in it with it. A
review cannot say how much, as it never connects to a database. The gate can. Unless `--no-rows` is
given, it counts those rows on the target itself, and shows the numbers in a block of their own
under the findings, headed with the environment's name:

```text
  Rows in production
    ✗ orders.shipped_at (public.orders.shipped in production)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first
    ✓ orders.paid_at                                            no row holds NULL (48,310 rows)
    ✗ appointments.room_id                                      appointments has 3,120 rows: the migration fails unless it fills room_id itself
    ✓ visits.seat_id                                            visits has no rows: the column can be added
    ✗ customers_email_key                                       1 value is held by 2 rows: the migration fails unless it changes them first
    ✓ orders_number_key                                         no value is held by two rows (48,310 rows)
    ✗ products.price_positive                                   7 of 9,120 rows break the check: the migration fails unless they change first
    ✓ products.stock_check                                      no row breaks the check (9,120 rows)
    ✗ products.price_range (changed rule)                       2 of 9,120 rows break the check: the migration fails unless they change first
    ✗ orders.orders_customer_id_fkey                            3 of 48,310 rows point at no row of public.customers: the migration fails unless they change first
    ✓ orders.orders_region_id_fkey                              every row with a key points at a row of public.regions (48,310 rows)
    ✗ orders.orders_shop_id_fkey                                3,120 of 48,310 rows have a key, and public.shops is new: the migration fails unless it fills public.shops first
    ✗ orders.nickname                                           48,102 of 48,310 rows hold a value: dropping the column loses them
    ✓ orders.legacy                                             no row holds a value (48,310 rows): dropping the column loses nothing
    ✗ orders.status                                             310 of 48,310 rows hold a value: dropping and adding the column again loses them
    ✗ order_status.cancelled                                    214 of 57,430 rows hold it (orders.status 200, refunds.tags 14): the migration fails unless they change first
    ✓ plan.legacy                                               no row holds it (accounts.plan, accounts.plans; 9,120 rows)
    ✓ ticket_state.lost                                         no column in production uses ticket_state
    – mood.sad                                                  not counted: orders.period holds mood inside a range, which the count does not read
    ✗ prices.amount                                             2 of 9,120 rows hold a value integer cannot hold: the migration fails unless they change first; 31 more hold a fraction, which it rounds
    ✗ rates.value                                               31 of 9,120 rows have more than 2 decimals: the migration rounds them, and can fail on rates_value_key, which it checks again after
    ⚠ jobs.size                                                 no row holds a value integer cannot hold (3,120 rows), but jobs_size_check then computes in integer, which can overflow
    ✗ users.id                                                  no row holds a value integer cannot hold (48,310 rows), but its sequence is at 3,000,000,000: the migration fails unless the sequence is set lower first
    ✗ audit_log                                                 1,204,511 rows: dropping the table loses them
    ✗ events                                                    1,204,511 rows in 2 partitions: dropping the table loses them
    – invoices.due_at                                           not counted: another session needed the table
```

There is a line for each finding that was counted, in the findings' order, named as the tree of the
findings names it (the table and the column, in bold); the line of a check, a foreign key, a unique
key or a primary key whose rule the change replaces
([`constraint-replaced`](findings.md#constraint-replaced)) says `(changed rule)` after its name, as
its count is of the rule after the change. `✗` says rows were found that the migration fails on,
or that it would change or lose, whatever the finding's severity (a `not-null-validated` warning
too), or a sequence it fails on, `✓` that none was, `⚠` that none was but a check or an index could
still fail the migration (below), and `–` that the count was not made, with the reason
([below](#when-a-count-is-not-made)). Without colour the marks and the words say the same. A gate
with nothing it counts has no block. On a terminal, the count is the last line of the checklist
while it runs (`Counting rows in production…`, then `Counted rows in production`, or
`Could not count rows in production` when no count at all was made).

**What is counted.** The findings below, and no others in this version:

| Finding                                                                                                                                                                                       | What the gate counts                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`not-null-added`](findings.md#not-null-added) on a column kept                                                                                                                               | The rows that hold NULL in the column                                                                   |
| `not-null-added` on a column the change adds                                                                                                                                                  | Every row of the table: nothing fills the new column in the rows already there, so each would hold NULL |
| [`not-null-validated`](findings.md#not-null-validated)                                                                                                                                        | The rows that hold NULL in the column                                                                   |
| [`unique-index-added`](findings.md#unique-index-added)                                                                                                                                        | The values held by more than one row, and the rows that hold them (below)                               |
| [`constraint-added`](findings.md#constraint-added) for a unique key or a primary key                                                                                                          | The same, for the key's index                                                                           |
| [`constraint-added`](findings.md#constraint-added), [`constraint-validated`](findings.md#constraint-validated) and [`constraint-enforced`](findings.md#constraint-enforced) for a check       | The rows whose check is false, which the statement fails on (below)                                     |
| [`constraint-added`](findings.md#constraint-added), [`constraint-validated`](findings.md#constraint-validated) and [`constraint-enforced`](findings.md#constraint-enforced) for a foreign key | The rows whose key is set and points at no row of the table it names (below)                            |
| [`constraint-replaced`](findings.md#constraint-replaced) for a check, a foreign key, a unique key or a primary key whose new rule is validated and enforced                                   | The same as for the one added, by the new rule                                                          |
| [`column-dropped`](findings.md#column-dropped)                                                                                                                                                | The rows that hold a value in the column, which dropping it loses (below)                               |
| [`column-replaced`](findings.md#column-replaced)                                                                                                                                              | The same, for the old column: dropping it and adding it again loses its values                          |
| [`table-dropped`](findings.md#table-dropped)                                                                                                                                                  | Every row of the table, which dropping it loses (below)                                                 |
| [`enum-label-removed`](findings.md#enum-label-removed)                                                                                                                                        | The rows that still hold the label, in every column the migration converts (below)                      |
| [`type-changed`](findings.md#type-changed) to a narrower type                                                                                                                                 | The rows that hold a value the new type cannot hold, and those the migration rounds or cuts (below)     |

The gate sees the structure the migrations leave, not their statements, so it cannot tell that a
migration fills a new column itself: the line for a new column says so
(`the migration fails unless it fills room_id itself`). Not counted in this version: every other
kind of finding (an exclusion constraint too), a `NOT NULL` column that is generated (what it
computes decides, not the rows), a virtual generated column that is dropped (it stores no value, so
nothing is lost), a type change that only widens the type or that the CLI does not know, and a
finding about a table or column the deployed commit's database does not have, such as a table the
change adds. Such a finding has no line in the block, and its `rows` is `null` in the record.

**Duplicates of a key.** A new unique index, unique key or primary key is counted as the index
would compare the rows: each key column by its operator class and its collation, a row with a NULL
in a key column left out (unless the key is `NULLS NOT DISTINCT`, which counts NULLs as equal), and
the table read once for the key. The line says how many values more than one row holds and how many
rows hold them (`1 value is held by 2 rows`). Two kinds of key are counted the same way:

- **A key over an expression**, such as `CREATE UNIQUE INDEX ON customers (lower(email))`. The gate
  counts the values the expression gives, so two addresses that differ only in case are one value
  here and a duplicate. The expression is evaluated by the target's own functions, which have to be
  the replay's: before it counts, the gate asks the target whether it has each function, operator,
  type and collation the expression names, with the same signature and the same overloads as the
  replay. One it lacks, or has with other overloads, is not counted
  (`not counted: production has no public.normalize(text)`, or
  `production has another public.normalize`). A function the change replaces with a new body under
  the same signature is run as the target has it, with its old body, for a key and for a check
  alike: the gate compares a function by its signature and its overloads, not by its body. A
  function the expression runs may fail on a row (a division by zero, say): the line then says
  `the key's expression fails on a row (22012, division by zero): the migration fails on it too`,
  naming the error by its SQLSTATE and never giving the server's message, as it could quote a value
  of your data. An error of the server's own (it ran out of memory, a connection was lost) is told
  as `the server stopped the count`, with its SQLSTATE, and is no failure on a row.
- **A partial key**, one with a condition (`CREATE UNIQUE INDEX ... WHERE active`). Only the rows
  the condition takes are counted, as the index holds only those, and the expression of a key is
  never evaluated on a row the condition leaves out, so a condition that guards a division is
  respected.

A key over a column the change adds has nothing to count (`new_column`), and one whose expression
or condition names a column the change renames is not counted either (`renamed`): the replay's
print of the expression says the column by its new name, which the target does not have yet. A
key column the change gives another type, or a class or collation the target has otherwise, is
`not_same`. Exclusion constraints are never counted. A unique key or a primary key whose rule the
change replaces (`constraint-replaced`, over other columns, say) is counted the same way, by its new
key, when the new rule is validated and enforced.

**The rows a check would refuse.** A check added (or validated, or enforced) fails when a row's
expression is false; a row whose expression is NULL passes, as PostgreSQL has it. The gate counts
the rows whose expression is false, of all the table holds, by the expression as the replay printed
it: `7 of 9,120 rows break the check: the migration fails unless they change first` (`1 of 9,120
rows breaks the check` for one), or `no row breaks the check (9,120 rows)`, and the record gives
the SQL that lists them. The line is named as the tree of the findings names it, the table and the
constraint (`products.price_positive`).

- **The same rows as the statement.** A check is counted through its table, a partitioned table's
  partitions and a table's inheritance children included, as `ADD CONSTRAINT` checks them. A
  check that is `NO INHERIT` is counted over the table's own rows alone. A table with a foreign
  partition or child is counted over its local tables, as above, and a partition whose detach was
  cancelled half way is left out. A count over local tables says how many it summed, after the
  rows: `no row breaks the check (1,204,511 rows in 3 partitions)` for a partitioned table, and
  `in 3 tables` for a plain table with a foreign child, its own among them.
- **What the expression uses has to be the replay's.** As for a key over an expression, the gate
  asks the target whether it has each function, operator and type the check names, the same as the
  replay does. One it lacks is not counted (`not_same`). A check that reads a column the change adds
  (`new_column`), or one it renames (`renamed`), or whose column the change gives another type or
  generation expression (`not_same`, `products.price's type changes in this change`) is not
  counted either, as the target holds the column otherwise. A check that fails on a row (a
  division by zero) is told by its SQLSTATE alone:
  `the check fails on a row (22012, division by zero): the migration fails on it too`.
- **A check added `NOT VALID` or `NOT ENFORCED` is not counted,** as it checks no row now; its
  `VALIDATE CONSTRAINT` or enforcing later is, as the statement then fails on the rows that break
  it.
- **A check replaced is counted as one added.** A check whose rule the change replaces
  (`constraint-replaced`: dropped and added again under its name with another expression) is
  counted by its new expression, when the new rule is validated and enforced, and not when it is
  `NOT VALID` or `NOT ENFORCED`. The line says the same words.

**The rows a foreign key would refuse.** A foreign key added (or validated, or enforced) fails when
a row has a key that no row of the table it points at holds. A row whose key has a NULL is left
alone under the default `MATCH SIMPLE`, as PostgreSQL has it, and under `MATCH FULL` a key of
several columns fails when some of its columns are NULL and some are not, and passes when all are.
The gate counts, of all the rows of the table, those PostgreSQL would refuse:
`3 of 48,310 rows point at no row of public.customers: the migration fails unless they change first`
(`1 of 48,310 rows points at no row of public.customers: the migration fails unless it changes
first` for one), or `every row with a key points at a row of public.regions (48,310 rows)`, and the
record gives the SQL that lists them. The line is named as the tree of the findings names it, the
table and the constraint (`orders.orders_customer_id_fkey`), and names the table the key points
at as production has it.

- **The same rows as the statement.** The key's table is counted over its own rows when it is a
  plain table, as a foreign key is never inherited by the tables that inherit from it, and through
  its partitions, at any depth, when it is partitioned. The table the key points at is read the same
  way: a plain table over its own rows alone, so a key held only by a table that inherits from it
  is no match, and a partitioned table through its partitions, less one whose detach was cancelled
  half way. PostgreSQL makes no foreign key on a partitioned table with a foreign partition, so
  such a key is not counted (`not counted: events has a foreign partition, so the key cannot be
made on it`).
- **The same comparison as the key.** Each pair of columns is compared by the equality the key
  uses, as the replay printed it, with each side as the equality takes it: an integer against a
  bigint as a bigint, a `varchar` against `text` as text, and under the collation of the column the
  key points at where the two columns' differ, so a nondeterministic one is followed. The target
  has to have the operator, as for a key over an expression (`not_same`).
- **A table the change adds.** A key to a table the change creates has no row on production to
  compare with, and the table is empty when the key is made, unless the migration fills it first.
  The gate counts the rows that have a key: `3,120 of 48,310 rows have a key, and public.shops is
new: the migration fails unless it fills public.shops first` (`1 of 48,310 rows has a key`), or
  `no row has a key (48,310 rows)`. A migration that fills the new table before it makes the key,
  which the gate cannot see, does not fail on them.
- **A table the gate does not compare.** A key to a table of a schema the gate does not compare,
  such as `auth.users` on Supabase, is counted against the table production has, by the name the
  head's migrations give it. The role needs `SELECT` on the key's columns of that table, and `row
security` on it must show the role every row; otherwise the line says which table it could not
  read (`the gate's role may not read auth.users`).
- **A table the gate does not compare, its types.** The gate holds no snapshot of such a table, so
  it holds the type each key column has on production against the type the replay's equality takes
  there. A column that has another one is not counted (`not_same`), as comparing it would count
  other values than the migration's own check does: `not counted: auth.users.id is uuid on
production, text in the replay`. A `varchar` column counts as the `text` it is compared as.
- **A key over a period.** PostgreSQL 18's `PERIOD` matches a row's range by covering it with the
  referenced ranges, where the equality the replay prints for it is an overlap, which would take a
  range that only overlaps for a match. Such a key is not counted, with the reason
  `operator_class`: `not counted: bookings.bookings_room_fkey is over a period, whose ranges the
gate does not compare`.
- **Not counted:** a key over a column the change adds, or whose type or generation expression the
  change changes (`new_column`, `not_same`), on either table, and a key that is `MATCH PARTIAL`,
  which PostgreSQL does not implement. A key added `NOT VALID` or `NOT ENFORCED` checks no row now;
  its `VALIDATE CONSTRAINT` or enforcing later is counted. A key over only columns the change adds
  is told by no count: the finding says it passes (`constraint-added-on-new-columns`), as every row
  holds NULL there, and a key added `NOT VALID` over them has no finding.
- **A key replaced is counted as one added.** A foreign key whose rule the change replaces
  (`constraint-replaced`: to another table or other columns, say) is counted by its new rule, when
  that rule is validated and enforced, and not when it is `NOT VALID` or `NOT ENFORCED`. The line
  says the same words.

**Rows that hold a label.** PostgreSQL cannot remove a label from an enum type, so a migration
that removes one makes the type again without it and converts each column that uses the type
through its text. The conversion fails on the first row that still holds the label. The gate
counts those rows in every column the migration converts, each row once even when two of its
columns hold the label, out of all the rows of the tables it read: `214 of 57,430 rows hold it
(orders.status 200, refunds.tags 14): the migration fails unless they change first`. The line is
named as the tree of the findings names the label, its type and the label
(`order_status.cancelled`), and names each column that holds the label with its own count, three at
most, then `and 2 more columns`. When no row holds it, the line names every column it read:
`no row holds it (accounts.plan, accounts.plans; 9,120 rows)`.

- **Which columns.** A column of the type, an array of it in any number of dimensions, and a domain
  over either, at any depth, as the conversion (`ALTER COLUMN ... TYPE ... USING col::text::...`)
  reads them all the same. A column the change drops, gives another type or adds, and the columns
  of a table it adds, are not converted and not counted. A table or a column the change renames is
  read by the name production has, and so is a type it renames.
- **Partitions and inheritance.** Each table is read over its own rows (`FROM ONLY`). A
  partitioned table's column is told once, by the table, summed over its partitions
  (`events.status 1 in 2 partitions`). A partition whose detach is left pending (a
  `DETACH PARTITION ... CONCURRENTLY` that did not finish) is left out, as a conversion through
  the partitioned table does not reach it. A table that inherits from another is told on its own.
  A foreign table, a view, a materialized view and a temporary table are never read.
- **No column.** When production has no column of the type, the line says
  `no column in production uses ticket_state`, and when every column of it is one the change drops
  or gives another type, `no column the change keeps uses ticket_state`.
- **Not counted.** A column that holds the type inside a range, a multirange or a composite type
  is not read, and the whole count is not made (`nested_type`):
  `orders.period holds mood inside a range, which the count does not read`. Neither is it when a
  column of a schema the gate does not compare uses the type (`column_not_compared`):
  `audit.log.flag uses flag, in a schema the gate does not compare`. A count of only the other
  columns would read as the whole. The column named is the first, by table and column name. A
  column the role may not read, or a table whose row security shows the role only some rows, is
  told as for any other count, with the table named.
- **The query.** The record's `query` lists the rows that hold the label, one statement for each
  table that holds any, each over the table's own rows (`FROM ONLY`).

**The values a narrower type would not fit.** A change of a column's type converts every row. It
fails on the first value the new type cannot hold, and it changes some values without an error: a
`numeric` with a fraction is rounded, and a text loses the trailing spaces past its new length. The
gate counts both, each row in one of the two at most, with a test for each pair of types that
cannot fail itself:

| The type changes from | to                                                 | The migration fails on                                                         | The migration changes                                |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `bigint`, `integer`   | a smaller integer type                             | A value out of the new type's range                                            | Nothing                                              |
| `numeric`             | `smallint`, `integer`, `bigint`                    | A value out of the range once it is rounded, `NaN`, `Infinity`, `-Infinity`    | A value with a fraction, which it rounds             |
| `numeric`             | `numeric(p,s)` with fewer whole digits or decimals | A value with too many whole digits once it is rounded, `Infinity`, `-Infinity` | A value with more than `s` decimals, which it rounds |
| `text`, `varchar`     | a shorter `varchar(n)`                             | A value longer than `n` characters without its trailing spaces                 | A value with spaces past `n`, which it cuts          |
| `text`                | `integer`                                          | A value PostgreSQL does not read as an `integer`                               | Nothing                                              |

A NULL fits every type. The line says how many rows the migration fails on, then how many more it
changes: `2 of 9,120 rows hold a value integer cannot hold: the migration fails unless they change
first; 31 more hold a fraction, which it rounds`. When none fails, it says only what is changed
(`31 of 9,120 rows have more than 2 decimals: the migration rounds them`), and with neither,
`no row holds a value integer cannot hold (48,310 rows)`. The record gives the first number as
`count` and the second as `changed`.

- **Rows that fit may still fail on a key or a check.** After it converts a column, PostgreSQL
  checks every unique key, exclusion constraint, check and foreign key over it again, and makes
  its indexes again, with the new values: 1.001 and 1.002 are both 1.00 in a `numeric(8,2)`, and a
  unique key then refuses them. The gate does not count those rows. When rows are changed, the
  line names what is checked again, three at most, then `and 2 more`: `the migration rounds them,
and can fail on rates_value_key, which it checks again after`. A check or a foreign key that is
  `NOT VALID` or `NOT ENFORCED` is not checked again, and one the same change adds has a line of
  its own. A key or a check that only a partition has is named too. One that only a table made
  with `INHERITS` has is not, though the statement converts that table as well.
- **A check or an index may compute in the narrower type.** With `size` an `integer`, the check
  `size * 100000 > 0` multiplies as an `integer` and fails on a `size` of 30,000, which fits. The
  line then has `⚠`, even with no row that fails: `no row holds a value integer cannot hold (3,120
rows), but jobs_size_check then computes in integer, which can overflow`. Only an expression
  that adds, subtracts, multiplies, divides by something other than a constant, negates or takes
  the absolute value in a narrower type than the column had is named.
- **An identity column's sequence has to fit too.** A column made `GENERATED ... AS IDENTITY` has
  a sequence, which the type change narrows with it, and the migration fails when the sequence's
  value is past the new range, whatever the rows hold. The gate reads that value: `no row holds a
value integer cannot hold (48,310 rows), but its sequence is at 3,000,000,000: the migration
fails unless the sequence is set lower first`. The record gives it as `sequence_value`. Set it
  lower in a statement before the type change: in the same `ALTER TABLE` it comes too late. The
  sequence of a `serial` column keeps its own type, so the migration does not fail on it and the
  gate does not read it. Nor does it read the sequence of a column whose identity the change
  removes, as it cannot see whether that comes before the type change.
- **A sequence's own limits are not read.** A `START`, `MAXVALUE` or `MINVALUE` past the new range
  fails the same type change. When your migrations set it, the replay fails on it, and the gate
  stops there. One that was set on the target by hand is not seen, as the definition of a sequence
  is not compared.
- **A `USING` clause is not seen.** The gate compares the structure before and after, so it counts
  as if the migration converted each value the way PostgreSQL does on its own (`amount::integer`).
  A migration whose `USING` does something else (`USING left(code, 50)`) may not fail where the
  line says it does. A `text` column needs one to become an `integer`, so its line names the
  conversion it assumes: `3 of 9,120 rows hold a value code::integer fails on: the migration fails
unless they change first or its USING converts them`.
- **PostgreSQL 15 cannot test a text.** The test of `text` to `integer` is `pg_input_is_valid`,
  which PostgreSQL 16 brought. On 15 the count is not made (`no_safe_test`). Every other pair is
  counted there.
- **Which rows.** The table is read as the statement reads it: with its partitions and the tables
  that inherit from it, and over its local tables when one of those is a foreign table, as below.
  A partition the same change detaches or drops is still counted, as below. A stored generated
  column is counted by the values it holds. A column retyped more than once since the deployed
  commit is counted from its first type to its last.
- **Not counted:** a change that only widens the type, which fails on no row; one the Bfloo CLI
  does not know ([`type-changed-unknown`](findings.md#type-changed-unknown)), such as an array, a
  domain or a `character(n)`; a virtual generated column, which stores nothing to convert; and a
  stored generated column whose expression changes too.
- **The query.** The record's `query` lists the rows the migration fails on or, when there are
  none, the rows it changes.

**Foreign tables are never read.** A partition, or a table that inherits from the counted one, can
be a foreign table: its rows live on another server, through a foreign data wrapper such as
`postgres_fdw`. A count never reads one. The gate would reach a server it was never pointed at, and
PostgreSQL itself checks no foreign row when it adds a `NOT NULL`. A table with no foreign partition
or child is counted through the table. A table with one is counted over its local tables: itself
and its local partitions and children, at any depth, each read on its own, and the numbers added
up. The count is then of those rows (`12 of 48,310 rows hold NULL` counts the local rows), and it
has no `query` to copy, as a query through the table would read the foreign table and list rows the
statement never checks. The role needs the rights of each of them, and a table of them that the
role may not read, or whose count was not made, is the reason of the whole count, which the line
names before it: `not counted: public.orders_2024: the time for counting ran out`. A table whose
partitions and children are all foreign has no local row to check, and is counted as 0 rows, which
the lines say as they say any table with none: `no row holds NULL (0 rows)` for a count of NULLs,
and `orders has no rows: the column can be added` for a count of every row. A partition whose
`DETACH PARTITION ... CONCURRENTLY` was cancelled half way is left out of these counts, as
PostgreSQL leaves it out of the statements it runs on the table, but not out of what a dropped
table loses, as the drop takes it too. The count of what a drop loses never reads a foreign table
either, as **What a drop loses** below tells.

**A partition that leaves in the same change is still counted.** When the change also detaches a
partition of the table (`DETACH PARTITION`), or drops it, its rows are still counted with the
table's, for a `NOT NULL`, a key, a check, a foreign key and a narrower type. A migration that
detaches or drops the partition first never checks those rows, so the line can say the migration
fails when it goes through. One that does it last does check them, and fails as the line says. The
gate does not see the order of the statements, so it keeps the rows in the count. What a drop loses
has rules of its own, below.

**A key counts the rows it covers.** A unique key on a plain table covers that table's own rows and
never those of a table that inherits from it, so only the table's own rows are grouped: a value
held by the table and by its child is no duplicate, and the index is made. A unique key on a
partitioned table covers every partition, but PostgreSQL makes none when a partition, at any depth,
is a foreign table. Such a key is not counted, and the line says so:

`not counted: events has a foreign partition, so the key cannot be made on it`

The query that lists the duplicates reads the same rows.

**What a drop loses.** A migration that drops a column or a table succeeds, and the data is gone.
The gate counts what would be lost, from the rows of the target:

- **A dropped column** (`column-dropped`) counts the rows that hold a value in it, of all the rows
  the table holds: `48,102 of 48,310 rows hold a value: dropping the column loses them`. A value is
  anything but NULL, so a composite whose fields are all NULL is a value, as the column holds it. A
  column dropped and added again under its name (`column-replaced`) is counted the same way, by the
  old column, and says `dropping and adding the column again` for it. A stored generated column
  holds values and is counted like any other. A virtual generated column stores none, so the gate
  asks nothing of it.
- **A dropped table** (`table-dropped`) counts every row of it, and says
  `1,204,511 rows: dropping the table loses them`.
- **Each count is of the table's own rows,** and the query to copy says so:
  `SELECT * FROM ONLY public.audit_log LIMIT 100;`. A table that other tables inherit from is read
  `FROM ONLY` it; one with no such table is read in the same scan as its other counts, which reads
  the same rows. A table that other tables inherit from loses
  only its own rows when it is dropped: a child the change drops has a finding and a line of its
  own, and a child that defines the column itself keeps it when the parent drops it. A line counts
  its table's own rows: a child that inherits the column and lives in a schema the gate does not
  compare loses it too when the parent drops it, but has no line of its own, so its rows are in no
  count.
- **The names are the target's.** A dropped table is named as the finding names it, never followed
  through a rename: when `old` is dropped and `new` is renamed to `old`, the count is of the table
  the target has under that name before the change. A dropped column keeps its name, and a column
  renamed into its name is another column. The table of a column is followed through a rename or a
  move, as for any count (`orders.nickname (public.purchases.nickname in production)`). A column or
  table that the deployed commit's database lacks is not counted.
- **A partitioned table holds no row of its own;** its partitions do. Its line is the sum over its
  local partitions, at any depth, each read `FROM ONLY` once, and says how many:
  `1,204,511 rows in 2 partitions: dropping the table loses them`, or
  `48,102 of 1,204,511 rows in 2 partitions hold a value: dropping the column loses them`. The
  snapshot holds every partition, but the drop is told once, in the finding of the table, which
  lists them (`with its 6 partitions`, counting every partition, those that hold sub-partitions
  too), so a partition it takes has no line of its own; the count of partitions in the line is of
  the local partitions it reads, those that hold no sub-partition, empty or not. A partition
  dropped alone, its table kept, has its own finding and line. The sum leaves out a partition that
  the change detaches first (`DETACH PARTITION`), whose rows survive the drop, and a foreign
  partition, whose rows live on another server: dropping a foreign table deletes no remote row, and
  the gate never reads one. A dropped column's sum also leaves out a partition that the change
  drops as a table: it loses its rows to that drop and is counted in that drop's line, so the
  column's line does not count them again. A dropped table's sum keeps its partitions, which the
  finding lists. A partitioned table with no local partition at all has no partitions to say, and
  its line reads `no rows: dropping the table loses nothing`. A partition whose
  `DETACH PARTITION ... CONCURRENTLY` was cancelled half way is still dropped with its table, so a
  dropped table's sum holds it; a dropped column stays on it, so that sum does not. The query to
  copy reads through the table
  (`SELECT * FROM public.events LIMIT 100;`), and a table with a foreign partition, with a
  partition detached first or with one whose detach is pending has none, as such a query would
  list other rows than the sum counts.
- **A partition in a schema the gate does not compare** makes the whole count not made. The change's
  own fate for it, dropped with the table or detached first, cannot be seen:
  `not counted: old.events_19 is a partition of public.events in a schema the gate does not compare`
  (the table as the target names it).
  Any other partition that is not counted, such as one the role may not read, is the reason of the
  whole count, and the line names it first, as for any table counted over its local tables.

**What a line names.** When the change renames a table or a column, the target still has the earlier
name. The gate counts under it, and the line names it as well, after the environment's name:
`orders.shipped_at (public.orders.shipped in production)`.

**Numbers only.** The text and the record hold counts, never the value of a row, so a deploy job's
log or an artifact holds nothing of your data. The one other number is the last value of an identity
column's sequence, when a narrower type cannot hold it. Where rows were found, the record also gives
the SQL that lists them, `query`, for a person to run with their own access, such as `SELECT * FROM
public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;`. The Bfloo CLI never runs it.

The query that lists duplicates, the rows that break a check, the rows whose foreign key points
at no row, or the values a narrower type does not fit, runs in a read-only transaction
of its own: `BEGIN READ ONLY;`, `SET LOCAL search_path = pg_catalog, pg_temp;`, the `SELECT`, then
`COMMIT;`. The key's expression, condition, types and collations, the check's expression, or the
foreign key's operators and types, are
written as the replay printed them, with everything outside `pg_catalog` named by its schema. With
your own search path, a `public.lower(text)` could stand in for `lower(email)`, or a `public.text`
for `text`, and the query would list other rows than the count did. The path ends with the
transaction, so your session keeps its own, and the query writes nothing.

A number is the count at the moment the gate counted: rows written after it are not in it, and a
migration that fills the NULLs, changes the duplicates or fixes the rows that break the check
itself before it adds the rule, which the gate cannot see, does not fail on them.

**The verdict is as without the count.** A count never changes a verdict, a finding's severity or
the exit code. A count of `0` does not clear a danger, and a count above `0` does not make a warning
a danger: the file of [accepted dangers](accepted-dangers.md) and `--accept-danger` work as they did.
A count that cannot be made is told on its line and never fails the run.

**The words of a pass say what a count found.** A count that says the migration fails (rows that
hold NULL, share a value, break a check, point at no row, hold a label the change removes or a value
a narrower type cannot hold, the rows of a table that a new `NOT NULL` column has nothing to fill
in, and an identity column's sequence past its new type) does not block, but the verdict does not
say `nothing blocks this deploy` over it. A `passed` gate with such counts says how many, in yellow,
and gives a next step:

```text
bfloo gate · passed · the migration fails unless it changes rows in production first (2 counts)
```

```text
bfloo gate · passed · 1 danger accepted · the migration fails unless it changes rows in production first (1 count)
```

The gate counts before the migration runs, so it cannot tell whether the migration changes those
rows itself: if it does, as one that fills the NULLs before it adds the `NOT NULL`, it does not fail
on them. When no row fails and only an identity column's sequence is past its new type, the line
says `a sequence`, or `sequences`, in place of `rows`.

The next step, above the link to the findings, reads `change the rows counted above, or make the
migration change them first. The gate does not block on rows in this version.` When a sequence is
past its new type, it says to set the sequence lower, or higher, too. The rows a drop loses (a
column's values, a table's rows), those a type change only rounds or cuts, and a line marked `⚠` are
not such counts: a pass with only those reads as before. A `blocked` gate says what blocks it, as
before. The outcome, the exit code and the JSON record are the same with and without these words.

**When the target has drifted, nothing is counted.** A count rests on the target being what the
deployed commit makes, and the findings name its tables and columns. Each finding that would be
counted says `not counted: production differs from the deployed commit` (the environment's name in
place of `production`).

**`--no-rows`** turns counting off for a run. The gate reads the structure alone, as before: no
block is drawn, the `rows` of every finding in the record is `null`, and one dim line in the footer
says so:

```text
• Rows not read: --no-rows
```

#### What the gate's role needs

The gate counts with the connection it reads the target with, so with the role its address names.
Counting needs more of that role than reading the structure did: the `SELECT` right. Before it
counts, the gate asks PostgreSQL what the role may read, and whether row security applies to it.

- **A column counted for NULLs, for the values a drop loses, or for a narrower type needs `SELECT`
  on the column,** which `SELECT` on its table gives. A count of a table's rows, a dropped table's
  too, needs `SELECT` on the table or on any one of its columns. A partitioned table that a drop is
  counted over needs these rights on each of its partitions, which are read on their own, and on the
  table itself: a role granted only the table gets `not counted: public.events_a: the gate's role
may not read events`. A count of a key's duplicates needs `SELECT` on every column the key reads:
  its own columns, and every column its expressions and its condition read. Each needs `USAGE` on
  the table's schema. A role without them gets
  `not counted: the gate's role may not read orders.shipped`, and the run goes on. A role may also
  lack the right to run a function an expression calls (`EXECUTE`), which the gate tells the same
  way, though the line then reads `the gate's role may not run a function the key uses or read a
column it reads` (`the check uses` for a check, which needs `SELECT` on every column it reads, and
  every column for a whole-row reference). A count of the rows a foreign key refuses needs `SELECT`
  on the key's columns of its own table and on the columns it points at in the other table, with
  `USAGE` on both schemas, and the line names the table it could not read when it is the other one
  (`the gate's role may not read public.customers`, `row security on public.customers shows the role
only some rows`). A table with a foreign partition or child is counted over its local tables, and
  the role needs these rights on each of them, not on the table alone: a role granted the table only
  gets `not counted: public.orders_2024: the gate's role may not read orders.shipped`.
- **An identity column made a narrower type needs `SELECT` on its sequence too,** which `SELECT` on
  the table, or `GRANT SELECT ON ALL TABLES`, does not give. A role without it gets `not counted:
the gate's role may not read the sequence public.users_id_seq`, and this gives it:

  ```sql
  GRANT SELECT ON SEQUENCE public.users_id_seq TO bfloo_gate;
  ```

- **Row security may show a role only some rows of a table.** A count of some rows is smaller than
  the truth, so the gate gives no number: `not counted: row security shows the role only some rows`.
  A role row security does not apply to sees every row and is counted: a superuser, a role with
  `BYPASSRLS` and, unless the table forces row security (`FORCE ROW LEVEL SECURITY`), the table's
  owner.

#### What counting costs the target

A count is exact, never a sample or a cap: a sample cannot say that no row holds NULL, and that is
what a team wants to know. So counting reads the whole of each table it counts. In plain words:

- **One scan for the table's NULL, value, row and narrower type questions, however many findings ask
  them, plus one for each unique key, each check and each foreign key the change adds.** The scans
  run one after the other, the smallest table first (by PostgreSQL's own estimate of its size), so a
  table too large for the time limit does not keep the others from being counted. A scan of a large
  table is as heavy as any full scan of it: it reads what is not in memory from the disk, which the
  target's other work shares.
- **A count of what a drop loses reads a table the deploy itself never reads.** Dropping a column
  or a table reads no row, so a migration that only drops is fast, and its count is a scan of the
  whole table, or of every partition of a partitioned one, as heavy as any other. It is one scan of
  each table beside its other counts (a partition is read once, whatever findings ask of it), runs
  under the same `--rows-time-limit`, and gives way as the other scans do. A team that does not
  want the scan of a large table before it drops it passes `--no-rows`.
- **A scan of a unique key groups the rows by the key,** so the server sorts or hashes it and may
  write temporary files on its own disk for a large table. It runs under the same
  `--rows-time-limit`, gives way as the other scans do, and is read-only.
- **Each scan is one `SET LOCAL` and one `SELECT` in a read-only transaction of its own,** and the server refuses a
  write in it. It takes the shared lock any query takes, and no other. While a scan runs,
  PostgreSQL keeps the old versions of rows it would otherwise clean up, in every table, as it does
  for any query that long; the transaction ends with its scan, so this lasts no longer than the
  scan, and never past the time limit.
- **Two connections while it counts:** one counts, one watches (below). A server with no connection
  left for the watcher gets no count at all, as a count that nothing watches could hold up
  another session ([the table below](#when-a-count-is-not-made) gives the line). Both
  connections are closed when the counting ends. The watcher needs no right beyond the role's
  own. Where the role may see other roles' sessions (a superuser, or a member of
  `pg_read_all_stats`) it reads `pg_stat_activity`; otherwise it reads the table of locks,
  `pg_locks`, which any role may, so each check is one look at that table, which takes longer the
  more locks the server holds. It cancels only the count's own transaction, which a role may
  always do.
- **It gives way.** While a count reads a table, a schema change that another session asks for on it
  (an `ALTER TABLE`, say) waits for the count, and every query on the table that arrives after that
  change waits behind it. So about every half second the gate checks, on the second connection,
  whether a session waits on its count. When one does, it cancels its own count at once, and the
  line says `not counted: another session needed the table`. The target's sessions wait for a count
  for about that long at most, however long the count would have been. The gate cancels its own
  count only, never another session's work: the cancel names the count's server process and the
  time its transaction began.
- **It does not wait for a lock.** A table that another session holds a lock on is given up after a
  second: `not counted: another session held a lock on the table`.
- **On a replica,** PostgreSQL may cancel a read to apply the changes it gets from the primary. The
  count is then not made: `not counted: the replica cancelled the read to apply changes`.

#### The time limit

`--rows-time-limit` is the time all the counts of a run may take together, in seconds: 60 when left
out, a whole number from 1 to 3600, else a wrong call (exit code `2`). It is how long your deploy
job may wait for the counts. It starts when counting starts, so opening the two connections and
asking what the role may read are in it, and it does not include the gate's other work. When it is
spent, a count that is running is cancelled and the counts not yet started are not made: each says
`not counted: the time for counting ran out`. A team with large tables raises it. What keeps a count
from holding up your other sessions is giving way, not the limit. The reads keep to the limit;
closing the two connections at the end may add a few seconds when the server is slow to answer.

A gate stopped while it counts (Ctrl+C, or a deploy job cancelled) ends without waiting for the
count. When the server sees the gate's connection end and can check for a client that has gone
(PostgreSQL's `client_connection_check_interval`, which the gate sets for its own reads when the
server takes it), it ends the count within about a second. Otherwise, as behind a pooler that may
keep the server's connection open, the count runs on until its time is spent, and gives way to no
other session meanwhile.

#### When a count is not made

A count that is not made has a line with `–` and the reason, and a code in the record
([`not_counted`](json.md#a-findings-rows)). It is a fact about the run, not a failure of it: the
gate goes on, and the verdict and the exit code are as without the count.

| The line says                                                                                                                               | Because                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `production differs from the deployed commit`                                                                                               | The target has drifted, so nothing is counted                                                                                                                                                                                  |
| `the gate's role may not read orders.shipped`                                                                                               | The role has no `SELECT` on the column or table                                                                                                                                                                                |
| `row security shows the role only some rows`                                                                                                | Row security applies to the role on that table                                                                                                                                                                                 |
| `the time for counting ran out`                                                                                                             | `--rows-time-limit` was spent before this count was made                                                                                                                                                                       |
| `another session needed the table`                                                                                                          | A session waited on the count, which gave way                                                                                                                                                                                  |
| `another session held a lock on the table`                                                                                                  | The table was locked, and the count does not wait for a lock                                                                                                                                                                   |
| `the replica cancelled the read to apply changes`                                                                                           | The target is a replica, and PostgreSQL cancelled the read                                                                                                                                                                     |
| `public.orders_2024: the time for counting ran out`                                                                                         | The table has a foreign partition or child, so it is counted over its local tables, and the one named is the first that was not counted: the line puts its name before the reason                                              |
| `events has a foreign partition, so the key cannot be made on it`                                                                           | A unique key or a foreign key on a partitioned table with a foreign partition, which PostgreSQL cannot make (`foreign_partition`)                                                                                              |
| `old.events_19 is a partition of public.events in a schema the gate does not compare`                                                       | A partition of a partitioned table the change drops, or drops a column of, is in a schema the gate does not compare, so its fate cannot be seen (`partition_not_compared`)                                                     |
| `slug is new in this change`                                                                                                                | A column a key, a check or a foreign key reads (a foreign key's on either table) is added by the change (`new_column`)                                                                                                         |
| `region is renamed in this change, and the key's expression reads it by its new name`                                                       | A column the key's expression or condition reads is renamed by the change (`renamed`)                                                                                                                                          |
| `production has no public.normalize(text)`, `production has another public.normalize`                                                       | The target lacks a function, operator, type or collation the key's print names, or has other overloads of it (`not_same`)                                                                                                      |
| `the key's expression fails on a row (22012, division by zero)`                                                                             | The key's expression or condition raised an error on a row, named by its SQLSTATE only (`failed`)                                                                                                                              |
| `region is renamed in this change, and the check reads it by its new name`                                                                  | A column a check reads is renamed by the change (`renamed`)                                                                                                                                                                    |
| `orders.number's type changes in this change`, `products.total's generation expression changes in this change`                              | A column a key, a check or a foreign key reads (a foreign key's on either table) is given another type or another generation expression, so its rows hold other values after the change than the target's rows do (`not_same`) |
| `the gate's role may not read public.customers`, `row security on public.customers shows the role only some rows`                           | The table a foreign key points at is one the role may not read, or one row security shows it only some of (`no_read_right`, `row_security`)                                                                                    |
| `public.customers is not in the database`, `the equality of orders_customer_id_fkey could not be named`                                     | A table the key points at is not on the target, or its equality could not be named (`failed`, `not_same`)                                                                                                                      |
| `auth.users.id is uuid on production, text in the replay`                                                                                   | A key column of a table the gate does not compare has another type on the target than the replay's equality takes (`not_same`)                                                                                                 |
| `orders.period holds mood inside a range, which the count does not read`, `audit.log.flag uses flag, in a schema the gate does not compare` | A column the migration converts holds the type of a label the change removes inside a range or a composite type, or is in a schema the gate does not compare (`nested_type`, `column_not_compared`)                            |
| `bookings.bookings_room_fkey is over a period, whose ranges the gate does not compare`                                                      | A foreign key over a period (PostgreSQL 18), which the count cannot follow (`operator_class`)                                                                                                                                  |
| `the check fails on a row (22012, division by zero)`                                                                                        | A check's expression raised an error on a row, named by its SQLSTATE only (`failed`)                                                                                                                                           |
| `PostgreSQL 15 cannot test whether text converts to integer`                                                                                | A `text` column is made an `integer`, and the target has no `pg_input_is_valid`, the one test of a text that cannot fail itself (`no_safe_test`)                                                                               |
| `the gate's role may not read the sequence public.users_id_seq`                                                                             | An identity column is made a narrower type, and the role has no `SELECT` on its sequence (`no_read_right`)                                                                                                                     |
| `no second connection could be opened to watch the counts, so nothing was counted`                                                          | The gate could not open the connection that watches, and counts only with it                                                                                                                                                   |
| Words of their own                                                                                                                          | Another reason: a table or column the target turns out not to have, a connection lost while counting, or a count another session cancelled (`another session cancelled the count`)                                             |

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
[Accepted dangers](accepted-dangers.md) tells the file in full.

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

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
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

With the entry for `nick` beside the other, the same gate passes:

```text
bfloo gate · passed · 1 danger accepted

  production matches deployed-production a41468e  ✓ no drift in what was checked
  deployed-production a41468e ──▶ main 4f065d7

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nick   dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:7)  column-dropped

  Rows in production
    ✗ users.nick   8,420 of 48,310 rows hold a value: dropping the column loses them

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The exit code is `0`.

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

  production matches deployed-production 2a94ef7  ✓ no drift in what was checked
  deployed-production 2a94ef7 ──▶ main 231d841

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes

  orders
  └─ ✗ amount   type changes from integer to numeric(12,2): bfloo cannot tell whether this loses data or rewrites the table (accepted by its final type, bfloo/accepted-dangers.yaml:2; the entry says from bigint)  type-changed-unknown

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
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
every push. A run with it says how many findings it let through, in the first line when the gate
passes and in the counts (`1 danger (1 accepted)`), and marks each of them
`(accepted, --accept-danger)`. When the file accepts some dangers and the switch the rest, the
first line counts them together, `2 dangers accepted`, and each row says which way it passed.
With drift present, the gate is still blocked, and its first line says the drift is why.

### Letting a danger through, with a person's approval

`--accept-danger` must come from a person, never from the job that runs on every push. On GitHub,
that person is a reviewer of an [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
with required reviewers: GitHub pauses a job that names the environment until a reviewer approves
it in the run's page. The workflow then has three jobs:

1. `gate` runs the gate as usual, writes the gate record, and decides what comes next from the
   exit code and the record: `passed` (exit code `0`), `danger` (exit code `1` and no drift in the
   record: only danger findings block), or `stop` (drift, a gate that could not be made, a wrong
   call), which fails the run.
2. `deploy` deploys when the gate passed.
3. `deploy-accepting-danger` runs only when the gate blocked on danger alone. It names the
   environment `production-danger`, so it waits for a reviewer. Once approved, it runs the gate
   again with `--accept-danger` (the target may have changed while it waited, and drift still
   blocks), then deploys.

Create the environment `production-danger` in the repository's settings, under Environments, with
the people who may accept a danger as its required reviewers, and select "Prevent self-review" so
the person who pushed cannot approve their own danger.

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
      reason:
        description: Why the danger is accepted
        required: true

permissions:
  contents: write # to move the tag

jobs:
  deploy-accepting-danger:
    runs-on: ubuntu-24.04
    env:
      PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}
    steps:
      - name: Check who started it
        env:
          STARTED_BY: ${{ github.triggering_actor }}
          REASON: ${{ inputs.reason }}
          BRANCH: ${{ github.ref }}
        run: |
          case " alice bob " in # the people allowed to accept a danger
            *" $STARTED_BY "*) ;;
            *) echo "::error::$STARTED_BY may not accept a danger."; exit 1 ;;
          esac
          test "$BRANCH" = refs/heads/main
          echo "Danger accepted by $STARTED_BY: $REASON"

      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"

      - name: Gate, with the danger accepted
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy' --accept-danger

      - name: Deploy
        run: ./deploy.sh

      - name: Move the tag
        run: git tag -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
```

Anyone with write access to the repository can change that list. On Pro or Team, protect the
default branch with required pull request reviews, so a change to the workflow needs an approved
review too. On Free, the line is drawn at write access.

```yaml
name: Deploy

on:
  push:
    branches: [main]

permissions:
  contents: write # to move the tag

env:
  PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}

jobs:
  gate:
    runs-on: ubuntu-24.04
    outputs:
      verdict: ${{ steps.gate.outputs.verdict }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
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

  deploy:
    needs: gate
    if: needs.gate.outputs.verdict == 'passed'
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0

      - name: Deploy
        run: ./deploy.sh

      - name: Move the tag
        run: git tag -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production

  deploy-accepting-danger:
    needs: gate
    if: needs.gate.outputs.verdict == 'danger'
    environment: production-danger # a required reviewer approves this job before it runs
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0

      - name: Install the Bfloo CLI
        run: |
          curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"

      - name: Gate, with the danger accepted
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy' --accept-danger

      - name: Deploy
        run: ./deploy.sh

      - name: Move the tag
        run: git tag -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
```

The deploy steps are written twice here to keep the example whole; in your workflow, keep them in
one script both jobs call. Other CI systems have the same shape: a manual job, or an approval
step, that only the people allowed to accept a danger can start.

### What your commands are given

The gate runs in a deploy job, and a deploy job's environment holds what deploys: the target's
address and password, cloud keys, tokens. Your `--install` and `--migrate` commands run code you do
not control line by line (a dependency's install script, the migration tool), so they do not start
from that environment. They start from a small one, made in this order:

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

Docker and git, which the Bfloo CLI runs itself, are not your commands: they run with the whole
environment of the job, so Docker finds its daemon (`DOCKER_HOST`) and git its credentials.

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

| Code | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The gate was made and passes.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `1`  | The gate was made and blocks: drift, or a `danger` finding that neither the file nor `--accept-danger` accepted. This code is for that alone.                                                                                                                                                                                                                                                                                                                                          |
| `2`  | The call is wrong: `--env`, `--deployed` or `--migrate` is left out, `--base` is given (a gate takes `--deployed`), `--time-limit` is not a whole number of minutes from 1 to 35791, `--rows-time-limit` is not a whole number of seconds from 1 to 3600 or is given with `--no-rows`, `--pass-env` holds an empty list, an empty name, a name that is no variable's, a libpq variable or one the target's connection reads, or `--env` names an environment the config does not have. |
| `3`  | The Bfloo CLI crashed: a bug, said on stderr with its stack.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `4`  | The gate could not be made. The reason is said on stderr.                                                                                                                                                                                                                                                                                                                                                                                                                              |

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
- your install or migrate command fails, runs past `--time-limit` or is ended by a signal;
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
indented. It is the [`bfloo review`](review.md#json-output) record with its `outcome` changed,
its `base` named `deployed`, and two more fields, `environment` and `drift`; its `database` is the
target's, the `accepted` of each finding also says `--accept-danger` when that let the danger
through, and each finding has `rows`, what the gate counted for it. This is the record of a deploy that adds an index to a target with no drift, formatted
here for reading:

```json
{
  "format_version": 1,
  "bfloo_version": "0.2.0",
  "deployed": {
    "ref": "main",
    "commit": "5c7c1acae8b2e08a1dc643e459196d472bebea2c"
  },
  "head": {
    "ref": "HEAD",
    "commit": "cf11e7082c8b9fb65b639f0339ed95d1a4d4e6e1"
  },
  "database": "main",
  "engine_version": "16.16",
  "submodules": false,
  "run": {
    "major_from": "database",
    "image": {
      "name": "postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d",
      "digest": "sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d",
      "from": "pinned"
    },
    "database": "started",
    "submodules_moved": [],
    "migration_files_changed": true,
    "migrations_removed": [],
    "migrations_edited": []
  },
  "schemas": {
    "compared": ["public"],
    "not_compared": [],
    "not_found": []
  },
  "references": [],
  "changes": [
    {
      "type": "index-added",
      "table": { "namespace": "public", "name": "users" },
      "index": {
        "name": "users_email_idx",
        "definition": "CREATE INDEX users_email_idx ON public.users USING btree (email)",
        "method": "btree",
        "unique": false,
        "columns": ["email"],
        "includes": [],
        "nulls_not_distinct": false,
        "valid": true,
        "options": null
      },
      "sql": "CREATE INDEX users_email_idx ON public.users USING btree (email);"
    }
  ],
  "findings": [
    {
      "code": "index-added",
      "severity": "note",
      "table": { "namespace": "public", "name": "users" },
      "index": "users_email_idx",
      "changes": [
        {
          "type": "index-added",
          "table": { "namespace": "public", "name": "users" },
          "index": {
            "name": "users_email_idx",
            "definition": "CREATE INDEX users_email_idx ON public.users USING btree (email)",
            "method": "btree",
            "unique": false,
            "columns": ["email"],
            "includes": [],
            "nulls_not_distinct": false,
            "valid": true,
            "options": null
          },
          "sql": "CREATE INDEX users_email_idx ON public.users USING btree (email);"
        }
      ],
      "facts": {
        "definition": "CREATE INDEX users_email_idx ON public.users USING btree (email)",
        "unique": false
      },
      "partitions": [],
      "sentence": "Index `users_email_idx` on `users` is added: if it is not built CONCURRENTLY, writes to `users` wait until it is done.",
      "docs": "https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#index-added",
      "accepted": null,
      "rows": null
    }
  ],
  "left_out": [
    {
      "namespace": "public",
      "name": "schema_migrations",
      "why": "bookkeeping",
      "tool": "Rails, golang-migrate, dbmate and Ecto"
    }
  ],
  "checked": ["tables", "columns", "constraints", "indexes", "enum_types"],
  "not_checked": [
    "views",
    "functions",
    "triggers",
    "rules",
    "sequences",
    "domains",
    "composite_types",
    "range_types",
    "base_types",
    "casts_and_operators",
    "collations_and_conversions",
    "text_search",
    "languages_and_access_methods",
    "statistics_objects",
    "foreign_data",
    "publications_and_subscriptions",
    "extensions",
    "schemas",
    "table_options",
    "column_options",
    "inheritance",
    "comments_and_security_labels",
    "row_security",
    "owners",
    "grants",
    "default_privileges",
    "roles",
    "cluster_objects",
    "rows"
  ],
  "counts": { "danger": 0, "warning": 0, "note": 1, "accepted": 0 },
  "environment": "production",
  "drift": [],
  "outcome": "passed"
}
```

| Field                   | What it holds                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deployed`              | `ref`, the commit deployed to the target now as you typed it (`--deployed`), and `commit`, its full hash (not a merge base). A gate's record has no `base`.                                                                                                                                                                                                                                                                 |
| `environment`           | The name of the config's environment whose database was the target. Never its address.                                                                                                                                                                                                                                                                                                                                      |
| `drift`                 | The differences between what the deployed commit's migrations make and the target, as changes, found by name. Empty when there is none.                                                                                                                                                                                                                                                                                     |
| `drift[].differences`   | Of a `column-changed`, `constraint-changed`, `index-changed`, `partition-bound-changed` or `partition-key-changed` in `drift`: what differs, as a list of `{ "part", "kind", "before", "after" }`, `before` as the deployed commit's migrations make it and `after` as the target has it. [The parts and the kinds](json.md#what-differs-in-a-change).                                                                      |
| `database`              | The name of the target's database in the config, which an entry's `database` is matched to.                                                                                                                                                                                                                                                                                                                                 |
| `findings[].partitions` | The partitions the finding also holds for, `[]` when none: `{ "namespace", "name" }` each ([JSON output](json.md#a-findings-partitions)). A partition listed has no finding or `rows` of its own.                                                                                                                                                                                                                           |
| `findings[].accepted`   | How the finding was let through, or `null`: `{ "by": "file", "match", "entry": { "path", "line", "reason", "new" } }` for the file's entry (`match` is `exact`, or `final_type` for a type change [accepted by its final type](#a-deploy-that-spans-several-pull-requests), where the entry also has its own `from`; `new` is `false` when the commit already deployed holds it), `{ "by": "flag" }` for `--accept-danger`. |
| `findings[].rows`       | What the gate counted on the target for the finding, or `null` when it counted nothing for it (a finding that is not counted, or `--no-rows`): `{ "counted", "count", "changed", "sequence_value", "table_rows", "values", "name_in_target", "query", "not_counted" }`, every field in [JSON output](json.md#a-findings-rows).                                                                                              |
| `counts`                | The findings of each severity, and `accepted`, how many findings were accepted, by the file or the switch.                                                                                                                                                                                                                                                                                                                  |
| `outcome`               | `passed`, or `blocked` when there is drift or a danger finding that was not accepted.                                                                                                                                                                                                                                                                                                                                       |

The other fields are those of the review record: `format_version`, `bfloo_version`, `head`,
`engine_version` (the version the migrations were replayed on, as `16.16`), `submodules`
(whether the repository has git submodules the replay did not check out), `run` (how the gate was
made: its `major_from` is always `database`, as the target decides the major; see
[JSON output](json.md#how-the-run-was-made)), `schemas` (the schemas compared and not, from the
three databases the gate read), `references` (the references not
checked, those of the replayed head, each with `added` `null`), `changes`, `findings`, `left_out`,
`checked`, `not_checked` and `counts`. The target's left-out tables are in `left_out` with the
others. `checked` and `not_checked` name what the gate looked at and what it did not, as in the
review record. The full shape is in [JSON output](json.md).

## Examples

The examples run in a project whose `bfloo/config.yaml` has an environment `production` with one
database, read from the variable `PRODUCTION_DATABASE_URL`, and whose pipeline sets that variable.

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

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.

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

The same gate, in a folder where `bfloo/accepted-dangers.yaml` is new and not committed:

```text
bfloo gate · blocked · 1 danger is not accepted

  production matches main e16a405  ✓ no drift in what was checked
  main e16a405 ──▶ drop-nickname 35d7349

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nickname   dropped: its data is lost  column-dropped

  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them

  • bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit (drop-nickname 35d7349)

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

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The line ends with the head's name and its short hash. The gate reads the commit, so commit the
file first.

### A person approved the danger

```bash
bfloo gate --env production --deployed main --migrate 'bun run scripts/migrate.ts' --accept-danger
```

```text
bfloo gate · passed · 1 danger accepted

  production matches main 7ecf845  ✓ no drift in what was checked
  main 7ecf845 ──▶ drop-nickname 6775104

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  2 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, --accept-danger)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The exit code is `0`.

### The project accepted the danger in a pull request

The same deploy, when the commit being deployed holds the entry of
[`bfloo review`](review.md#a-danger-the-project-accepts) in `bfloo/accepted-dangers.yaml`, and
no `--accept-danger` is given:

```text
bfloo gate · passed · 1 danger accepted

  production matches main 5c7c1ac  ✓ no drift in what was checked
  main 5c7c1ac ──▶ drop-nickname e333b48

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  2 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:5)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The exit code is `0`.

### An entry the deployed commit already holds

When the commit deployed now holds the same entry, the danger still passes, and the first line
and the row say the entry is earlier, with a note to check its reason:

```text
bfloo gate · passed · 1 danger accepted earlier

  production matches main aa424af  ✓ no drift in what was checked
  main aa424af ──▶ drop-nickname a03b12a

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  2 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:5)  column-dropped
  │                      the entry was already deployed: check that its reason still holds
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Rows in production
    ✗ users.nickname   8,420 of 48,310 rows hold a value: dropping the column loses them

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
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

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The exit code is `1`. The text lists the first 20 differences and counts the rest; the record holds
all of them. The same limit of 20 applies to the findings.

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
- [Writing a migrate command](migrate-command.md): what `--migrate` must do.
- [The config file](config.md): environments, connections and `env_files`.
- [Findings](findings.md): every finding, and the safe way to write the step.
- [How it works](how-it-works.md), [JSON output](json.md) and [Exit codes](exit-codes.md).
