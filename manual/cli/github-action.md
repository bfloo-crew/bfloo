# The GitHub Action

The Bfloo CLI's GitHub Action checks every pull request that changes your database. You keep your
migration tool (Prisma, Drizzle, Rails, Django, plain SQL); the Action replays your migrations on a
throwaway PostgreSQL, compares the database's structure before and after, and comments on the pull
request what they do. A migration that loses data or can fail a deploy fails the check.

The Action runs [`bfloo review`](review.md) for you. It needs two files in your repository: the
workflow below and the project's config ([What to commit](#what-to-commit)). The quick starts for
[Drizzle](quick-start-drizzle.md), [Prisma](quick-start-prisma.md) and
[dbmate](quick-start-dbmate.md) go through both files step by step, each with its tool's commands.

## An example for a Prisma project

Save it as a workflow file, for example `.github/workflows/bfloo.yml`:

```yaml
name: Bfloo

on:
  pull_request:
    types: [opened, synchronize, reopened, edited] # edited: the base changed

permissions:
  contents: read
  pull-requests: write # to post the comment

jobs:
  review:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0 # the base commit's history is needed
          persist-credentials: false

      - uses: bfloo-crew/bfloo@v0.2.0
        id: bfloo
        with:
          migrate: npx prisma migrate deploy
          install: npm ci
```

A review is made against the base the pull request has when it runs. GitHub sends `edited`, which
the `types:` line lists, when a pull request is pointed at another base, so the review is made again
against the new one and the check never keeps a result for the old base.

The Action has two `with:` values here. `migrate` is the command that runs your migrations.
`install` runs first, once at the base and once at the head, to install what the migrations need.
Both are your commands ([your migrate command is your code](#your-migrate-command-is-your-code)).
The checkout is pinned to a commit, with its version in a comment.

Prisma reads `DATABASE_URL`, the Action's default `url-variable`. The Bfloo CLI sets that variable
for your migrate command, to the throwaway database's address, so you set nothing in the workflow. A
tool that reads another variable names it in `url-variable`.

For Drizzle, dbmate, Rails, Django or plain SQL files, take the two commands from
[One command for each tool](migrate-command.md#one-command-for-each-tool): what `--migrate` and
`--install` hold there goes in `migrate` and `install` here. The example is for Prisma 7 and 6:
Prisma 8 has no `prisma migrate deploy`, and the Bfloo CLI has not been run with Prisma 8
([the Prisma quick start](quick-start-prisma.md)).

If your pull request adds the first migrations, the base has none to run yet. The Bfloo CLI takes
the base as an empty database, and you write nothing: see
[When the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet).

## Pinning the Action

Pin the Action to a release's tag, `uses: bfloo-crew/bfloo@v0.2.0`. A release's tag never moves, so
a pinned tag is as safe as a commit. The full hash of the release's commit works too and gives the
same build as its tag, with a note of what it is in a comment: `uses: bfloo-crew/bfloo@` and the
hash, then `# v0.2.0`. This prints the hash of the commit the tag names:

```bash
git ls-remote https://github.com/bfloo-crew/bfloo 'refs/tags/v0.2.0^{}'
```

At a full hash, the Action lists this repository's tags with `git`, which needs no token, and
builds the release whose tag names that commit: the comment and the record name that release. When
a release and its candidate share the commit, it is the release. Any other ref is a development
build (`0.0.0-dev`): a short hash, a branch, a commit no release's tag names, and the Action used
from a fork, which runs other code. If the tags cannot be listed, the run is a development build
and the job's log has a warning that says so.

The Action builds the Bfloo CLI from source at the tag you pin, so it runs the same code as that
release, and not the release's own file (the `bfloo` binary of [Install](install.md)).

There is no moving tag such as `@v0`: what `0.x` keeps can change in a `0.x.0` release, so each
release is named whole ([what each version keeps](versioning.md)).

## What to commit

Two files go in your repository:

1. `bfloo/config.yaml`, which says which schemas to compare. [`bfloo init`](init.md) writes it. Its
   smallest form for a review is a database with its `schemas`, and an environment that says where
   the address is read from ([the config file](config.md)):

   ```yaml
   databases:
     shop:
       schemas:
         - public

   environments:
     local:
       connections:
         shop:
           url: { env: DATABASE_URL }
   ```

   The config must name an environment, but the review does not read the address in it: the
   address is read by `bfloo env`, `bfloo ping` and `bfloo gate`. Your job sets no `DATABASE_URL`
   for it. `bfloo init` also writes comments in the file, and a line `env_files` when it found your
   address in a `.env` file. List every schema your migrations make: a schema left out is not
   compared ([which schemas](review.md#which-schemas-it-compares)).

2. The workflow, such as `.github/workflows/bfloo.yml`: the example above.

You need no database of your own. The review never connects to your own database: it replays your
migrations on a throwaway PostgreSQL that the Bfloo CLI starts in Docker, so you give it no
address, no password and nothing from Neon or Supabase. There are two exceptions. A migration that
needs what a platform provides, such as Supabase's `auth` schema, replays on the platform's own
image ([a Supabase project](review.md#a-supabase-project)). And if your job sets
`BFLOO_REPLAY_DATABASE_URL`, the review uses that database as the throwaway, such as a branch of a
Neon database ([a Neon database](review.md#a-neon-database)).

## A team on PostgreSQL 17

The review replays on PostgreSQL 16 by default, unless the `engine-version` input or the
`bfloo/config.yaml` of the project says another major ([`version`](config.md#databases)):
the Bfloo CLI starts the throwaway database of that major by itself. It reads structure, never
rows.

Name the major in the workflow:

```yaml
- uses: bfloo-crew/bfloo@v0.2.0
  with:
    migrate: npx prisma migrate deploy
    install: npm ci
    engine-version: '17'
```

or set `version: 17` under the database in `bfloo/config.yaml` and add nothing to the
workflow: the Bfloo CLI reads the key itself. The input wins over the config. See
[which major a review replays on](review.md#which-postgresql-major-it-replays-on).

## Making it a required check

The check is meant to hold a pull request back. GitHub does that only once the check is required:

1. Let the workflow run once on a pull request. GitHub offers only checks that passed in the
   repository in the last seven days.
2. In the repository's **Settings**, open **Rulesets**, then **New ruleset**, **New branch
   ruleset**. Give it a name.
3. Set its enforcement status to **Active**. A new ruleset starts as Disabled, and then holds
   nothing back.
4. Under **Target branches**, add the default branch.
5. Select **Require status checks before merging**, type the name of your job (`review` above), and
   click the plus.
6. Click **Create**.

A pull request can't merge now while the check fails. If you already have a branch protection rule
for `main`, add the check there instead.

Rulesets and protected branches need a paid GitHub plan in a private repository. In a public one
they are free.

Do not limit a required workflow to some paths (`paths:` under `on: pull_request`). When the
filter skips a pull request, GitHub leaves the required check pending ("Waiting for status to be
reported") and the pull request can't merge ([GitHub's page on required
checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)).
You do not need a filter: the Action runs on every pull request and posts a comment only [when
there is something to say](#when-it-comments).

A failed run is not always a dangerous migration. The comment and the job summary say which: a
finding, or a problem with the review itself (a migrate command that failed, a base that was not
fetched, a time limit passed, a database that could not be reached). The job ends with the exit
code of `bfloo review` ([all the codes](exit-codes.md)), and the `outcome` output tells the two
apart too: a migration with a danger nothing accepts ends with code 1 and `failed`; a review that could not be made
ends with code 4 and `could-not-review`; a wrong call (a bad `time-limit`, say) ends with code 2.
For a problem, the comment's banner is grey and reads "bfloo review could not run", its sentence
starts "Could not review:", and it shows the next step or the last lines of what the Bfloo CLI
said, which end with its next step. It replaces the comment an earlier run left, so a stale
"passed" never stays beside a red check, and that holds for a step before the review that fails
too (setting up Bun, building the Bfloo CLI, starting the throwaway database): a last step of the
Action, which runs after a failure, replaces the earlier comment, or posts one when there is none,
if this run left none. It does so on a pull request of the repository with `comment` left `true`,
and not for a fork's pull request, whose token cannot write, nor for a run that was cancelled (a
newer run, with `cancel-in-progress`, may already have posted its own). The whole message is in the log of the
"Review the migrations" step.

The Action can be used more than once in a job (two databases, two folders: [each has its own
comment](#more-than-one-database-or-project)): each use gets its own database and removes it (one the Bfloo CLI starts goes when its review ends; one the
Action starts from `engine-image` goes with `BFLOO_REPLAY_DATABASE_URL` emptied afterwards). A
database you provide yourself through that variable is left alone.

## What it does

On each run, in your job:

1. It builds the Bfloo CLI from the Action's own code (the version you name in `uses:`).
   When you name a release's tag (`uses: bfloo-crew/bfloo@v0.2.0`), or the full hash of the commit
   it names, the Bfloo CLI it builds is that release's version, which "How it was run" in the
   comment names and which the comment's images and links are read at; for any other ref it is a
   development build ([pinning the Action](#pinning-the-action)).
2. It leaves the database to the Bfloo CLI, which starts an empty PostgreSQL in Docker of the major
   the review replays on (16 unless the config or the `engine-version` input says another),
   reachable from the runner only, with a password made for the run, and removes it when the review
   ends. On a runner of your own, a cancelled job leaves it for the next review to remove
   ([why](review.md#what-it-reads-and-writes)). The runner needs Docker (GitHub's `ubuntu` runners
   have it). If you name an image in `engine-image`, the Action starts that one itself instead, and
   removes it when the job ends.
   If your job already sets `BFLOO_REPLAY_DATABASE_URL` (to a service container, say), the review
   uses that database and nothing is started.
3. It runs `bfloo review`: your `install` and `migrate` commands, in a checkout of the point where
   the pull request branched off its base (the merge base of the base and the head, not the tip of
   the base) and then of its head, on that one database. The structure of the database is read
   after each, in memory, and the two are compared. A column renamed is told from a column dropped
   and added again by PostgreSQL's own ids. [How it works](how-it-works.md) tells more.
4. It writes the result as the pull request's comment ([when there is something to
   say](#when-it-comments); updated on each push, never repeated), as the job summary (the comment's
   whole text, which the comment is cut to fit; the summary is cut only past the 1 MiB GitHub takes
   from a step), and as a JSON record. It fails the job when a
   finding is a `danger` no entry accepts. The dangers are the steps that lose data or can fail a
   deploy: [Findings](findings.md) lists them all, with the safe way to write each step. Constraint,
   index and partition changes are warnings or notes, never dangers.

   The comment is posted only on a `pull_request` event, and not for a fork's pull request; on
   other events the review is in the job summary and the outputs.

In the job's log, no line the Bfloo CLI prints is a workflow command, whatever a table or a column
is called: a line that would start with `::`, or hold `##[`, is written with its first colon or
bracket as its code (`\u003a`, `\u005b`), so the runner shows it and does not act on it. Outside
GitHub Actions the text is written as it is.

If the Action cannot start the review, the step fails with the reason listed. A repository with
[no `bfloo/config.yaml`](review.md#a-review-needs-a-config), or with one that
[has problems](review.md#a-config-with-problems), ends the review at once with code 4. A config that
lists different schemas for its databases is a wrong call (code 2), unless the `database` input
names one ([which schemas](review.md#which-schemas-it-compares)). The Action has no mode for
[`bfloo gate`](gate.md): the gate belongs in your deploy pipeline, which you write.

## When it comments

The Action runs on every pull request, but it posts a new comment only when there is something to
say:

| The pull request                                                                                       | The comment                                        |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Changes something the Bfloo CLI compares, or there is a finding or a warning to show                   | The full comment                                   |
| Changes a migration file but nothing the Bfloo CLI compares, such as a migration that only adds a view | A short comment with a link to what is not checked |
| Changes no migration file and nothing the Bfloo CLI compares                                           | None                                               |

A migration file is a `.sql` file, or a file in a folder whose name has `migrat`, `drizzle`,
`alembic` or `changelog` in it: the usual places of Prisma, Drizzle, Rails, Django, dbmate,
golang-migrate, goose, Knex, Flyway, Liquibase, Alembic, Ecto, Supabase and Sqitch. One that was
added, changed, removed or moved between the two commits the review replayed counts. When git cannot
say whether one was, the Action comments. A new
[reference into a schema not compared](how-it-works.md#references-into-schemas-not-compared), a
schema the config lists that is not there and one taken off its list are something to show too.

With no comment, the check is still there and green, and the job summary has the whole text. A
comment an earlier push left is always updated, so a pull request never keeps a result that is no
longer true. A review that could not run always comments.

The rule has one limit. A project that keeps its migrations in another kind of folder, in files
that are not `.sql`, gets no comment for a pull request that changes only what the Bfloo CLI does
not compare. The check and the job summary are there all the same.

## More than one database or project

Use the Action once for each database of your config, with the `database` input, or once for each
project of the repository, with `working-directory`. Each use has a comment of its own on the pull
request, which only its own later runs update, so one result never replaces another:

```yaml
jobs:
  review:
    runs-on: ubuntu-24.04
    strategy:
      fail-fast: false # a danger in one database does not stop the review of the other
      matrix:
        database: [app, billing]
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0 # the base commit's history is needed
          persist-credentials: false

      - uses: bfloo-crew/bfloo@v0.2.0
        with:
          migrate: npm run migrate:${{ matrix.database }}
          install: npm ci
          database: ${{ matrix.database }}
```

This workflow has two checks, `review (app)` and `review (billing)`:
[make both required](#making-it-a-required-check).

The line of the comment that says what was compared ends with what the comment is about:

| The inputs                                            | The line                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `database: billing`                                   | Compared `drop-nickname` with `main` for the database `billing`               |
| `working-directory: apps/api`                         | Compared `drop-nickname` with `main` in `apps/api`                            |
| `database: billing` and `working-directory: apps/api` | Compared `drop-nickname` with `main` for the database `billing` in `apps/api` |
| Neither                                               | Compared `drop-nickname` with `main`                                          |

- **After a rename**, of the database in the config or of the folder, the next run posts a new
  comment. The one under the old name stays as it was on the pull requests that are open then:
  delete it there. So does the "could not review" comment of a mistyped `database`, once the name
  is put right.
- **Two uses for the same database and folder share one comment**, such as a review on PostgreSQL 16
  and another on 17. It says the result of the one that ended last. Each has its own check and job
  summary, which say its own.

## What the comment looks like

The comment is the one [`bfloo review --comment`](review.md#the-pull-request-comment) writes (the
job summary is the same text, whole unless it is over the 1 MiB GitHub takes from a step, which
`--summary` writes): a
banner and a sentence that say the verdict, the two branches compared, each linked to GitHub, a
note box when the base has no migrations yet (the Bfloo CLI compared with an empty database:
[when the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet)), a
warning box when the pull request removes or edits a migration that is already merged
([which files count](how-it-works.md#a-merged-migration-removed-or-edited)), when the config lists a
schema no migration makes or when the pull request moves a git submodule, the findings and the
changes in groups (Dangers, Warnings, Notes, then Removed, Changed and Added), each numbered and
under the schema it is in, what to do next with the entries to copy folded away, and below a rule
three closed dropdowns: the Equivalent SQL of every change, in an order that runs; when the pull
request adds references into schemas not compared, those, grouped by what they refer to
([References not checked](review.md#references-not-checked)); and "What was checked", which says
what was and was not compared, how many references and which tables were left out, what a pass
speaks for and how the review was run (the PostgreSQL, the image, the two commits and the Bfloo
CLI's version). The Action gives the Bfloo CLI the pull request's head
and base branch names and the repository's address (`--head-branch`, `--base-branch` and
`--repository-url`), which the compared line names and links; the address only when it is a plain
`http` or `https` address, and the head branch only when it is in your repository, so the line
never links a page that is not there (it shows the head's commit then). The first line, which
GitHub does not show, is how a later run finds the comment; the Action adds the folder and the
database to it when the run has them, as in `<!-- bfloo:review dir=apps/api database=billing -->`.
For a pull request that
drops a column:

````text
<!-- bfloo:review -->
<picture><source media="(max-width: 1219px)" srcset="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-failed-narrow.svg" width="280" height="48"><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-failed.svg" width="720" height="48" alt="bfloo review failed"></picture>

**Failed:** 1 danger blocks this pull request.

<picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture> Compared [`drop-nickname`](https://github.com/acme/shop/tree/drop-nickname) with [`main`](https://github.com/acme/shop/tree/main)

### <picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/danger-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> 1 Danger

#### Changes to `public` schema

1. Column **`users.nickname`** dropped: its data is lost. [`column-dropped`](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#column-dropped)

**Next:** fix the danger, or accept it by creating `bfloo/accepted-dangers.yaml` with this entry ([how to accept a danger](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md)).

<details>
<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>

```yaml
dangers:
  # Danger 1
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
```

</details>

---

<details>
<summary>Equivalent SQL</summary>

```sql
-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.
-- These are not the statements the migrations ran.

-- Danger 1
ALTER TABLE public.users DROP COLUMN nickname;
```

</details>

<details>
<summary>What was checked: 1 of 2 schemas, on PostgreSQL 16.16</summary>

#### 1 schema compared

- `public`

#### 1 schema not compared

- `drizzle`

#### Checked

- tables: plain and partitioned tables, and their partitions
- columns: the type, default, NOT NULL, identity, generation and collation of each
- constraints: primary key, unique, foreign key, check and exclusion constraints
- indexes: the indexes of tables, not those of materialized views
- enum types: the labels and their order

<a name="bfloo-not-checked"></a>

#### Not checked

- views: views and materialized views, and the indexes of a materialized view
- functions: functions, procedures and aggregates
- triggers: triggers and event triggers
- rules: rewrite rules (CREATE RULE)
- sequences: a sequence's definition, also of the one behind an identity column, and its current value
- domains: a domain's base type, default, NOT NULL and checks
- composite types: the attributes of a composite type
- range types: range types and multirange types
- base types: types made in C with CREATE TYPE, and shell types
- casts and operators: casts, operators, operator classes and operator families
- collations and conversions: collations themselves, and encoding conversions
- text search: configurations, dictionaries, parsers and templates
- languages and access methods: procedural languages, transforms, and access methods themselves
- statistics objects: extended statistics (CREATE STATISTICS)
- foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables
- publications and subscriptions: what logical replication publishes and subscribes to
- extensions: the extension itself, its version and its schema
- schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges
- table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index
- column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint
- inheritance: INHERITS parents and typed tables
- comments and security labels: COMMENT ON and SECURITY LABEL
- row security: a table's two row-level security flags (enabled and forced) and its policies
- owners: who owns a table, a type or another object
- grants: privileges given by GRANT and taken by REVOKE
- default privileges: ALTER DEFAULT PRIVILEGES
- roles: roles and their memberships
- cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins
- rows: the data in tables, large objects and planner statistics

#### How it was run

- PostgreSQL 16.16, the Bfloo CLI's default
- Image `postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d`, the image the Bfloo CLI pins
- Schemas compared, from `schemas` in [`bfloo/config.yaml`](https://github.com/acme/shop/blob/f1e68391e4e1faeadc5401d6904163e463d49256/bfloo/config.yaml)
- Commits [`f1e6839`](https://github.com/acme/shop/commit/f1e68391e4e1faeadc5401d6904163e463d49256), the tip of `drop-nickname`, and [`3fddeb1`](https://github.com/acme/shop/commit/3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719), where it branched off `main`
- Bfloo CLI 0.2.0

</details>
````

The first line is a marker GitHub does not show, which the Action finds its comment by, so each
push edits the one comment. It edits a comment only when the account its token writes as wrote it:
with the default token that is `github-actions[bot]`, and with a `github-token` of an app or a user,
that account. A comment with the same first line from anyone else is left alone, and the Action
posts its own. It edits the comment only while the commit it reviewed (`head`) is still the pull
request's head: a run for an older commit that ends after a newer one leaves the newer comment, and
says so in its log. When the Action cannot read the account its token writes as, or the pull
request's head, it posts nothing and warns in the log. The job summary holds the same text, whole (GitHub takes at most 1 MiB from a step: past that
the summary is cut the same way, each cut list ending `and 12 more` with no link): a comment that
is too long for GitHub is cut from its end, each list it cuts ending with the number it leaves out and a link to
the run's job summary, where the rest is
([when the comment is too long](review.md#when-the-comment-is-too-long)). The images are read from
this repository, at the tag of the release the Action runs; where they do not load (a reader who
cannot see this repository), the sentence under the banner says the verdict in words.

A pull request can accept a danger itself, by adding an entry to `bfloo/accepted-dangers.yaml`, and
the entry above is what to add. The Action reads the file as the pull request's head commit holds
it, so a pull request that adds the entry passes, the check green and the `outcome` output
`passed`, and the comment shows each accepted danger with the entry's file, its line and its
reason, for whoever reviews the pull request to approve. An entry that the file at the merge base
already holds is not new: its line says `Accepted earlier, by an entry from before this pull
request`, the sentence under the banner says so too, the line about what this pull request accepts
counts only the new entries (and is left out when there is none), and a line of its own says how
many dangers are accepted by an entry from before the pull request, so the reviewer checks that
the reason still holds. [Accepted dangers](accepted-dangers.md#old-entries) shows it.

````text
<!-- bfloo:review -->
<picture><source media="(max-width: 1219px)" srcset="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-accepted-narrow.svg" width="280" height="48"><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-accepted.svg" width="720" height="48" alt="bfloo review passed with dangers accepted"></picture>

**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.

<picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture> Compared [`drop-nickname`](https://github.com/acme/shop/tree/drop-nickname) with [`main`](https://github.com/acme/shop/tree/main)

### <picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/danger-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> 1 Danger, 1 accepted

#### Changes to `public` schema

1. Column **`users.nickname`** dropped: its data is lost. [`column-dropped`](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#column-dropped)
   - Accepted in `bfloo/accepted-dangers.yaml` line 2: “Unused since the March release; copied to the archive first.”

**This pull request accepts 1 danger.** Approve it only if each reason holds.

---

<details>
<summary>Equivalent SQL</summary>

```sql
-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.
-- These are not the statements the migrations ran.

-- Danger 1
ALTER TABLE public.users DROP COLUMN nickname;
```

</details>

<details>
<summary>What was checked: 1 of 2 schemas, on PostgreSQL 16.16</summary>

#### 1 schema compared

- `public`

#### 1 schema not compared

- `drizzle`

#### Checked

- tables: plain and partitioned tables, and their partitions
- columns: the type, default, NOT NULL, identity, generation and collation of each
- constraints: primary key, unique, foreign key, check and exclusion constraints
- indexes: the indexes of tables, not those of materialized views
- enum types: the labels and their order

<a name="bfloo-not-checked"></a>

#### Not checked

- views: views and materialized views, and the indexes of a materialized view
- functions: functions, procedures and aggregates
- triggers: triggers and event triggers
- rules: rewrite rules (CREATE RULE)
- sequences: a sequence's definition, also of the one behind an identity column, and its current value
- domains: a domain's base type, default, NOT NULL and checks
- composite types: the attributes of a composite type
- range types: range types and multirange types
- base types: types made in C with CREATE TYPE, and shell types
- casts and operators: casts, operators, operator classes and operator families
- collations and conversions: collations themselves, and encoding conversions
- text search: configurations, dictionaries, parsers and templates
- languages and access methods: procedural languages, transforms, and access methods themselves
- statistics objects: extended statistics (CREATE STATISTICS)
- foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables
- publications and subscriptions: what logical replication publishes and subscribes to
- extensions: the extension itself, its version and its schema
- schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges
- table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index
- column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint
- inheritance: INHERITS parents and typed tables
- comments and security labels: COMMENT ON and SECURITY LABEL
- row security: a table's two row-level security flags (enabled and forced) and its policies
- owners: who owns a table, a type or another object
- grants: privileges given by GRANT and taken by REVOKE
- default privileges: ALTER DEFAULT PRIVILEGES
- roles: roles and their memberships
- cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins
- rows: the data in tables, large objects and planner statistics

#### How it was run

- PostgreSQL 16.16, the Bfloo CLI's default
- Image `postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d`, the image the Bfloo CLI pins
- Schemas compared, from `schemas` in [`bfloo/config.yaml`](https://github.com/acme/shop/blob/f1e68391e4e1faeadc5401d6904163e463d49256/bfloo/config.yaml)
- Commits [`f1e6839`](https://github.com/acme/shop/commit/f1e68391e4e1faeadc5401d6904163e463d49256), the tip of `drop-nickname`, and [`3fddeb1`](https://github.com/acme/shop/commit/3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719), where it branched off `main`
- Bfloo CLI 0.2.0

</details>
````

The banner is amber with an exclamation mark, not the green tick of a pass, as a pass someone should know the cost of. A reason is text a
person wrote, so the comment shows it literally: it can't add a heading, a link or a mention (an
`@name` is kept in a code span, so it pings no one). A danger that no entry accepts still fails the
check, and the comment gives its entry to paste. For a project with several databases, the
`database` input says which one the run checks, so only the entries that name it, or no database,
accept a danger. [Accepted dangers](accepted-dangers.md) tells the file in full, and how to make
GitHub's review approve it.

When the review could not run, the comment is this instead: a grey banner, a sentence that says
what failed and at which commit, what was compared, the facts of the failure, the next step, and
the end of what the command printed in a closed dropdown (here a migrate command that failed at
the head):

````text
<!-- bfloo:review -->
<picture><source media="(max-width: 1219px)" srcset="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-not-run-narrow.svg" width="280" height="48"><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-not-run.svg" width="720" height="48" alt="bfloo review could not run"></picture>

**Could not review:** the migrate command failed at the head commit, [`f1e6839`](https://github.com/acme/shop/commit/f1e68391e4e1faeadc5401d6904163e463d49256).

<picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture> Compared [`drop-nickname`](https://github.com/acme/shop/tree/drop-nickname) with [`main`](https://github.com/acme/shop/tree/main)

- Command: `npx prisma migrate deploy`
- Ended: exit code 1

**Next:** run the command in a clean checkout of `f1e6839` to see why.

<details>
<summary>The last 2 lines it printed</summary>

```text
Error: P3009 migrate found failed migrations in the target database
Migration `20261130_drop_nickname` failed to apply cleanly
```

</details>
````

The Bfloo CLI writes this itself from the moment it has found the two commits, for whatever stops
the review after that: the install or migrate command failing or running past its time limit, a
migrate command that made no tables, Docker or the throwaway database, the database you gave, a
`bfloo/accepted-dangers.yaml` that breaks a rule. The list holds what the error says (the command
and how it ended, why, the image, the database's address with its password blanked), the next
step is the error's own, and the dropdown holds the last lines the command printed, the
password of the database and of any address in them replaced with `***`. The job summary holds the
same text.

For whatever stops the Action before that (a wrong call, no `bfloo/config.yaml`, a
`bfloo/config.yaml` with problems, the Bfloo CLI crashing, or a step before the review such as
setting up Bun, building the Bfloo CLI or starting the throwaway database) the Action writes the same form itself: the grey banner, a
sentence that names the step that failed, the database and the folder the review is for when the
run has them, a link to the run's log and, when the Bfloo CLI printed something, the last 40 lines of it in the dropdown, with the password of any address of the form
`scheme://user:password@` replaced with `***`. In the case of a step before the review there is
nothing to print, so there is no dropdown. The banner is read at the tag of the release the Action
is used at (`uses: bfloo-crew/bfloo@v0.2.0`, or that release's full hash), and on `main` for a
development build.

The Bfloo CLI sees only the database's structure at the merge base and at the head, so a migration
done in two steps is told as one change: see
[what the Bfloo CLI sees and does not](findings.md#what-the-bfloo-cli-sees-and-what-it-does-not).

## Pull requests from forks

A pull request from a fork gets a token that cannot write, so the Action posts no comment. It
still runs, writes the review in the job summary, and fails the job on a danger nothing accepts. Nothing else
changes, but note that the fork's migrations are code that runs in your job (see below), and that the
summary's compared line shows the head's commit, as a link to it, where it would name your own
head branch.

## Inputs

| Input               | Default                        | What it is                                                                                                  |
| ------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `migrate`           | (required)                     | The command that runs your migrations, run in a shell in each checkout                                      |
| `install`           | none                           | A command to run first in each checkout, such as `npm ci`                                                   |
| `url-variable`      | `DATABASE_URL`                 | The variable your tool reads the database address from                                                      |
| `time-limit`        | `10`                           | Minutes each command may run, 1 to 35791                                                                    |
| `base`              | the pull request's base commit | The base; the review starts where the head branched off it (merge base)                                     |
| `head`              | the pull request's head commit | The commit the pull request ends at                                                                         |
| `working-directory` | the workspace                  | The folder the Bfloo CLI runs in: your repository, or a project's folder in it                              |
| `comment`           | `true`                         | `true` posts a comment when there is something to say, and updates an earlier one; anything else posts none |
| `engine-image`      | none                           | An image the Action starts as the throwaway database (see below)                                            |
| `engine-version`    | none (the config's, else 16)   | The PostgreSQL major to replay on, 15 to 18 (`--engine-version`)                                            |
| `database`          | none                           | The database this run checks, by its name in the config (`--db`)                                            |
| `github-token`      | the job's token                | The token that posts the comment; it needs `pull-requests: write`; only its own account's comment is edited |

With `engine-image` left out, the Action starts no database: the Bfloo CLI starts its own, from
the config's [`image`](config.md#databases) of the databases the review replays (which must
agree), else from the same pinned image of the major the review replays on as `bfloo review`
starts when run by hand, so a review on your machine and one in CI use the same database. A team
whose migrations need extensions names an image in the config, which the Bfloo CLI then starts,
or gives the `engine-image` input, which the Action starts itself (pin it by its digest) before it
hands the review its address in `BFLOO_REPLAY_DATABASE_URL`, ending with `?sslmode=disable` as the
Bfloo CLI's own does ([TLS](migrate-command.md#a-tool-that-asks-for-tls-or-rejects-sslmode)).
Either image must run the major the review replays on (`engine-version`, else the config's
`version`, else 16); when the review says the throwaway
database is another PostgreSQL major, change the image, or the major, so they agree (or the
service container, if you set the variable yourself). `engine-version` is given to `bfloo review`
as `--engine-version`, and left out when empty.

Which of the two wins is plain: the `engine-image` input starts the container itself and gives the
review its address, so the review runs on a database it was given, and the config's `image` is
not used (the footer of the job log ends with a note that says so, and the pull request comment
carries it after its line of what was checked). A team that keeps its image in the config
therefore leaves `engine-image` out. The database the Action gives from `engine-image` is the
image's own `postgres` database, which holds the schemas of a platform's image such as Supabase's;
a service container you start yourself from such an image must be given the same way, as its
`postgres` database and not one made inside it ([a Supabase
project](review.md#a-supabase-project)).

The base's history must be fetched: set `fetch-depth: 0` on the checkout, as the example does.

## Outputs

| Output    | What it is                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------- |
| `outcome` | `passed`, `failed` (a danger nothing accepts) or `could-not-review` (no review was made, below) |
| `record`  | The path of the review record, a JSON file; empty when none was written                         |

The outcome is `could-not-review` when no record was written, when `bfloo review` exited with 4 (the
review could not be made, even if a file was written before the problem), or when a step before the
review failed (the build, the database). A review that fails and cannot write its comment or record
file still prints its findings, but ends with 4, so the outcome is `could-not-review`. The job
passes only with a record that says so.

The comment and the job summary end each finding with its code as a link to its section of the
[findings page](findings.md), which tells what the finding means and the safe way to write the
step.

The record is the review's data: the commits, every change, every finding with its code, severity,
`sentence` (one sentence in Markdown, each name in a code span; its words are not kept between
releases) and `docs` (the link to its section of the findings page), and the outcome. Every key in
it, at every depth, is snake_case (`format_version`, `bfloo_version`, `left_out`, `not_null`). [The
JSON page](json.md) lists its fields. Upload it as an artifact if you want to keep it:

```yaml
- uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
  if: ${{ !cancelled() && steps.bfloo.outputs.record != '' }}
  with:
    path: ${{ steps.bfloo.outputs.record }}
```

The step reads the Action's outputs by the `id: bfloo` of the example above.

## Your migrate command is your code

The `install` and `migrate` commands are yours, and the Bfloo CLI runs them as written, in a
shell, with the permissions of the job, once for the base and once for the head. On a pull request
that is the pull request's own code: a branch can change what `npm ci` or the migration files do. So
treat the job as you treat the tests of a pull request. Give it no more than it needs
(`contents: read`, and `pull-requests: write` only for the comment), keep production secrets out
of it, and never run it for a fork's pull request with the `pull_request_target` event, whose
token can write.

What your migrate command must do is on [its own page](migrate-command.md).

## See also

- [`bfloo review`](review.md), the command the Action runs.
- [A Supabase project](review.md#a-supabase-project) and
  [a Neon database](review.md#a-neon-database): the platform's image or branch as the throwaway
  database.
- [Findings](findings.md), every finding the comment can hold.
- [Exit codes](exit-codes.md) and [JSON output](json.md).
- [What each version keeps](versioning.md), and how to pin the Action.
- [How it works](how-it-works.md).
