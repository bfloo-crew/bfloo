# `bfloo review`

`bfloo review` tells you what a pull request's migrations do to your database before they are
merged. It runs your own migrate command on a throwaway PostgreSQL database, compares the
database's structure before and after the pull request's migrations, and lists each destructive or
risky step as a finding. Use it in CI on every pull request, or by hand on a branch.

It needs the project's [`bfloo/config.yaml`](config.md), which says which schemas to compare
([`schemas`](config.md#databases)), and it never connects to your own database: it works on the
throwaway one alone. `bfloo init` writes the config.

## Usage

```bash
bfloo review --base <ref> --migrate <command> [options]
```

The review replays on PostgreSQL 16 unless you say another major, from 15 to 18, with
`--engine-version` or `version` in the config, or unless the database you give in
`BFLOO_REPLAY_DATABASE_URL` runs another one
([which one it takes](#which-postgresql-major-it-replays-on)).

## Options

| Option             | Value       | Default                                                         | What it does                                                                                                                                                                                                                     |
| ------------------ | ----------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--base`           | `<ref>`     | required                                                        | The pull request's base, a branch or a commit. The review starts where the head branched off it.                                                                                                                                 |
| `--head`           | `<ref>`     | `HEAD`                                                          | The pull request's head.                                                                                                                                                                                                         |
| `--migrate`        | `<command>` | required                                                        | The command that runs your migrations, run in a shell in each checkout.                                                                                                                                                          |
| `--install`        | `<command>` |                                                                 | A command to run first in each checkout, such as `npm ci`.                                                                                                                                                                       |
| `--url-variable`   | `<name>`    | `DATABASE_URL`                                                  | The variable your tool reads the database address from.                                                                                                                                                                          |
| `--time-limit`     | `<minutes>` | `10`                                                            | Minutes each command may run, 1 to 35791.                                                                                                                                                                                        |
| `--engine-image`   | `<image>`   | the config's `image`, else the pinned `postgres:<major>-alpine` | The Docker image of the throwaway PostgreSQL, used when the Bfloo CLI starts the database itself (`BFLOO_REPLAY_DATABASE_URL` not set). It wins over the config's `image`, and must run the major version the review replays on. |
| `--engine-version` | `<major>`   | `16`                                                            | The PostgreSQL major the review replays on, 15 to 18. [Which one it takes when left out](#which-postgresql-major-it-replays-on).                                                                                                 |
| `--db`             | `<name>`    |                                                                 | The database this run checks, by its name in the config; its schemas, version and image are the ones the review uses, and only accepted dangers naming it, or no database, apply.                                                |
| `--comment`        | `<file>`    |                                                                 | Writes the pull request comment's Markdown to this file, cut to fit the limit GitHub puts on a comment.                                                                                                                          |
| `--summary`        | `<file>`    |                                                                 | Writes the same Markdown to this file for a job's summary, whole unless it passes GitHub's 1 MiB.                                                                                                                                |
| `--record`         | `<file>`    |                                                                 | Writes the review record's JSON to this file.                                                                                                                                                                                    |
| `--head-branch`    | `<name>`    |                                                                 | The pull request's head branch, which the comment names in its compared line, as a link when `--repository-url` is given. With it left out, the comment shows the head's commit.                                                 |
| `--base-branch`    | `<name>`    |                                                                 | The pull request's base branch, named in the compared line the same way. With it left out, the comment shows the commit where the head branched off the base.                                                                    |
| `--repository-url` | `<url>`     |                                                                 | The repository's web address, such as `https://github.com/owner/repo`, which the comment's compared line links to. With it left out, the names are not links.                                                                    |
| `--run-url`        | `<url>`     |                                                                 | The address of this run, such as `https://github.com/owner/repo/actions/runs/1`, which the comment's cut lists link to as the run's job summary. With it left out, they say it in words.                                         |
| `--json`           |             |                                                                 | Prints the review record as JSON, for scripts and agents.                                                                                                                                                                        |
| `-h`, `--help`     |             |                                                                 | Shows the help.                                                                                                                                                                                                                  |

`--comment`, `--summary` and `--record` must name three different files. An empty text counts as
left out for every option except `--time-limit`, `--db` and `--engine-version`, which refuse it.
Each file is created or replaced, never through a symbolic link: a path that is a link in your
repository, or goes through one there, is refused with its next step, and so is a link elsewhere
that leads to a file. A device or a pipe you name is written. With `/dev/stdout`, the file's text
comes before the report, in the same output.

`--head-branch`, `--base-branch` and `--repository-url` only change the comment's compared line
and the links of its last dropdown ([the pull request comment](#the-pull-request-comment)); the
review, the text and the record do not change. They are what the [GitHub Action](github-action.md)
gives from the pull request, so that line names the branches and links them. `--repository-url` is
an `http` or `https` address of a host and a path, with no query, no `#` and no trailing slash (one
is dropped); any other text is a wrong call (exit code `2`) that says the value as you typed it:

```text
✗ --repository-url must be the repository's web address, such as https://github.com/owner/repo, not 'github.com/o/r'
```

`--summary` and `--run-url` only matter for a comment too long for GitHub
([when the comment is too long](#when-the-comment-is-too-long)): `--comment` is cut to fit, and
`--summary` is the same text, cut only when it is over the much larger limit of a job's summary.
`--run-url` has the shape `--repository-url` has, and is a
wrong call the same way when it has not (`--run-url must be the run's web address, such as
https://github.com/owner/repo/actions/runs/1, not '…'`).

`--engine-version` is a whole number from 15 to 18. Anything else (`14`, `19`, `17.4`, `x`, an
empty text) is a wrong call (exit code `2`) that says the value as you typed it:

```text
✗ --engine-version must be a PostgreSQL major from 15 to 18, not '19'

  Next: bfloo review --help lists every option.
```

`--db` is a name by the rule the config's names keep to: lowercase letters, digits, `-` and `_`,
starting with a letter. It must be one of the databases of the `bfloo/config.yaml` in the folder you
run in (or one above it), or the call is wrong (exit code `2`, with the nearest name). With
[no config](#a-review-needs-a-config), or one [with problems](#a-config-with-problems), the review
ends with exit code `4` before the name is looked at. With `--db`, the review replays that database
alone: its `version`, its `image` and its `schemas` are the ones that count.

`--engine-image` is the image the throwaway is started from, and it wins over the `image` of the
config ([which image a run starts](config.md#databases)). Where the databases a review replays name
different images and `--engine-image` is not given, the review is a wrong call (exit code `2`) that
names each database with its image and says to replay one database with `--db <name>`, or to say
the image with `--engine-image`:

```text
✗ bfloo/config.yaml names different images for the databases a review replays on one throwaway database

  main        supabase/postgres:17.12.0.002
  analytics   postgres:17-alpine

  Next: replay one database with --db <name>, or say the image with --engine-image.
  See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

With `--json` it is an `invalid_option` problem whose message holds the same, the link included.

## What it reads and writes

**The base is the merge base.** The merge base is the commit where the head's history branched off
the base's, the one `git merge-base` finds. A base branch that has gained migrations since the pull
request started is not judged against what the pull request never changed.

**It reads committed files only.** It makes a temporary checkout of the merge base and another of
the head, git worktrees in a temporary folder. Files you have not committed are not there, and
neither are `.env` files or `node_modules` that git does not track.

**It runs your commands in each checkout, in this order:**

1. At the merge base: `--install`, if you gave one, then `--migrate`. The Bfloo CLI reads the
   database's structure.
2. At the head: `--install` again, then `--migrate` again, on the same database. The Bfloo CLI
   reads the structure again.

Because the second `--migrate` runs on the database the first one left, it applies only what the
pull request added. The comparison of the two structures is what the pull request's migrations do.
[Writing a migrate command](migrate-command.md) lists what your command must do for this to work.

**The database is a throwaway one, and it must be empty.** It is one of two:

- The one at the address in `BFLOO_REPLAY_DATABASE_URL`, if the variable is set. The database must
  hold no tables in the schemas compared, or the run stops and names them: it will not run your
  migrations on someone's data. A table in a schema the config does not list is not looked for
  ([which schemas](#which-schemas-it-compares)). The Bfloo CLI leaves the tables your migrations
  made in it, so the next run needs it emptied or replaced.
  While a run uses it, the Bfloo CLI holds a PostgreSQL advisory lock on it, on a connection of its
  own that it closes when the run ends, however it ends. A second run on the same address is
  [refused](#another-run-is-using-the-throwaway-database), so two runs never replay on one
  database at once. Give each run its own database. The lock is held by a transaction that stays
  open for the whole run, and the connection stays open on that database with it, so a migrate
  command that drops the database fails with "being accessed by other users". The transaction
  reads no table, so a `CREATE INDEX CONCURRENTLY` in your migrations is not made to wait for it.
  A transaction pooler lends a server connection for as long as a transaction lasts, so the lock
  holds through a pooled address. The Bfloo CLI's own tests run it through PgBouncer in
  transaction mode: a second run on the pooled address is refused, the lock of a process that is
  killed, or whose connection is cut, is gone, and a `CREATE INDEX CONCURRENTLY` in your
  migrations goes by it. They do not run Supavisor (Supabase's pooler) or Neon's pooler, so for
  those it is what any transaction pooler gives, not something tested. The pool needs a server
  connection for the lock and at least one more for the run: with a pool of one the run fails once
  the pooler's wait limit passes (PgBouncer's `query_wait_timeout`), saying the database
  ["could not be read"](#the-throwaway-database-could-not-be-read) and that a pooler may have no
  server connection free.
  The run never replays on a given database without holding the lock. A lock that can't be taken
  (an address that can't be reached, a server that refuses a setting the lock needs, PgBouncer in
  statement mode, which forbids a transaction of several statements) ends the run before any
  command runs, with the throwaway database
  ["could not be locked"](#the-throwaway-database-could-not-be-locked).
  A lock that is lost during the run (a pooler that ends a transaction left idle, such as
  PgBouncer's `idle_transaction_timeout`, off unless set; a server that ends the connection; a
  network that cuts it) stops the run at its next step, between its install and migrate commands
  and the structure reads: a migrate command running when the lock was lost is let finish, and the
  run never gives a verdict, as another run may have replayed on the database meanwhile
  ([the lock was lost](#the-throwaway-databases-lock-was-lost)). The Bfloo CLI hears the loss from
  the connection as it happens. A network that drops a connection without a word is heard only
  when TCP keep-alive notices, which may take minutes, so before it gives any outcome the run asks
  the database, on the lock's own connection and inside its transaction, whether it still holds
  the lock, and waits only a few seconds for the answer: a lock that is not held, or an answer that
  does not come, gives no verdict either. The question is asked when the replay failed too, so a
  command that failed because another run's tables were in the database is not blamed on your
  migrations: when the lock is lost, the error says so, whatever the command did.
- Otherwise, a PostgreSQL the Bfloo CLI starts with Docker, from `--engine-image`, else the `image`
  of the databases in the config (every database, or the one `--db` names). With neither, it is
  the image of the major the review replays on ([below](#which-postgresql-major-it-replays-on)): on
  Alpine, pinned by a digest, PostgreSQL 16 unless told otherwise. When you give a database, the
  config's `image` is not used, and the last line of the text's footer says so, and the pull
  request comment too ([the note](#which-postgresql-major-it-replays-on)). The
  [GitHub Action](github-action.md) leaves this to the Bfloo CLI too. The container listens on
  `127.0.0.1` only, with a password made for the run. The first run pulls the image, which can take
  a while.

**It removes what it made.** The container and the two checkouts (in a temporary folder named for
the run, `worktrees-of-…`) are removed when the run ends with a verdict or an error.

**An interrupted run leaves them for the next one.** Ctrl+C, a cancelled job or a closed terminal
stops the install or migrate command at once, with everything it started, and ends the run before
it can remove the container and the checkouts. A run that is killed leaves them too, and cannot
stop its command. The next run that starts a container removes the containers such runs left,
whichever repository they were for. The next run in the same repository removes the checkouts they
left, and never another worktree of yours.

**A run elsewhere keeps its own.** Runs in two containers, or on two machines, can share one Docker
or one repository, as on some self-hosted CI runners. The Bfloo CLI cannot see whether a run in
another container or on another machine has ended. So it removes what that run left only when the
run can no longer be going: one day after it started, plus four times its `--time-limit`. A run
that was interrupted before the computer restarted counts as a run elsewhere too.

To remove the containers yourself, use the command below. It also ends every review and gate that
is running with this Docker, other people's included.

```sh
docker rm -f -v $(docker ps -aq --filter label=bfloo.throwaway)
```

With nothing to remove, `docker` says that it needs an argument.

**Git submodules are not checked out.** The checkouts hold the repository's own files only: a
submodule's folder is empty, so a migration that lives inside one is not run, and the review would
pass without it. When the base or the head holds a `.gitmodules` file, the review says so once, in
the footer of the text and under the checks in the comment, and the record has `submodules: true`.
When the pull request moves one (its commit differs between the base and the head), the comment
also draws a warning box under its compared line that names it, and the record lists its path in
`run.submodules_moved`. Nothing else changes: the exit code is the same.

**A merged migration that is removed or edited gets a warning.** A database that ran it skips it from
then on, so the replay sees no change. The review names each such file under its first line and in a
warning box of the comment, and lists them in the record as `run.migrations_removed` and
`run.migrations_edited`. The outcome and the exit code stay the same. A migration that is only
renamed or moved, with its content unchanged, gets no warning, as long as the new place is still a
migration file ([which files count](how-it-works.md#a-merged-migration-removed-or-edited)).

### Which PostgreSQL major it replays on

A review has no database of yours to ask, so it is told the major, and replays on it, for the
address in `BFLOO_REPLAY_DATABASE_URL` and for the image the CLI starts (`--engine-image` or the
config's `image`) alike. The first of these that says one wins:

1. `--engine-version`, a whole number from 15 to 18.
2. The `version` of the databases in [`bfloo/config.yaml`](config.md#databases) that the
   review replays: every database in the file, or the one `--db` names. A database without the key
   has no say. A review replays every database of the project on one throwaway database, so the
   keys that are set must agree.
3. The database in `BFLOO_REPLAY_DATABASE_URL`: it runs a major, so the review replays on that
   one, if it is 15 to 18. A team that gives a database of a major has said which.
4. PostgreSQL 16.

The Bfloo CLI reads the server's version once it answers, before any of your commands runs, and
stops when it is another major version than the one chosen (for a database you gave and nothing
else named, only a major outside 15 to 18 stops it). A team whose migrations need extensions names
an image that has them with the config's [`image`](config.md#databases) or `--engine-image`, of
the major chosen: the image says no major, so write the image's in `version`. A config `image` of
another major than the one chosen stops the run the same way, and its next step says to write
`version` beside `image` or to change the `image`. [`bfloo gate`](gate.md) has no such choice: it
replays on the major of the database it checks.

The footer of the text says where the major came from when something chose it, after the version:
`Replayed on PostgreSQL 17.4 (--engine-version).`, `(bfloo/config.yaml)`, or, for the database
you gave, `Replayed on PostgreSQL 15.20 (BFLOO_REPLAY_DATABASE_URL).` With the default, which
nothing said, it says only the version. The pull request comment says it in the last part of its
last dropdown, [how it was run](#the-pull-request-comment), always: the version and where its major
came from, even when it was the default.

When the config gave the image the throwaway was started from, the line says that too, after the
version, with where each value came from, and says nothing of an image otherwise (`--engine-image`
or the pinned image). The comment's "How it was run" names the image in every case, with the
digest Docker reported (left out when the image's name already ends in that digest, as the pinned image's does) and who chose it:

```text
Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).
```

When the config names an image and you gave a database in `BFLOO_REPLAY_DATABASE_URL`, no image
is started: the run uses your database, and the text's footer ends with a note saying so, naming
the databases that name the image, with the link to [the config page](config.md#databases). The
pull request comment has the note too, as a line of "How it was run" under the database given.
There is no such note with `--engine-image`, or when no database names an image:

```text
• bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

In the pull request comment, the two lines of "How it was run":

```text
- On the database given in `BFLOO_REPLAY_DATABASE_URL`
- Image `supabase/postgres:17.12.0.002` not used: `image` in [`bfloo/config.yaml`](https://github.com/acme/shop/blob/f1e6839…/bfloo/config.yaml) names it for `main`, but a database was given
```

**Keys that disagree.** Where two databases of the file say different majors, and no
`--engine-version` is given, the review is a wrong call (exit code `2`) before anything runs. It
names each database with its major, and the two ways out:

```text
✗ bfloo/config.yaml names different PostgreSQL versions for the databases a review replays on one throwaway database

  main        PostgreSQL 16
  analytics   PostgreSQL 17

  Next: replay one database with --db <name>, or say the version with --engine-version.
  See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

With `--json` it is an `invalid_option` problem whose message holds the same, the link included.

### A review needs a config

The config says which schemas to compare, and a review has no default for it. Run where no
`bfloo/config.yaml` is, in the folder or any folder above it, the review cannot be made (exit
code `4`, as for [`bfloo gate`](gate.md)). It ends at once, before it starts Docker or checks out
anything, and says it as every command does:

```text
✗ No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it

  Next: bfloo init starts one.
```

With `--json` it is a `no_project` problem whose message is the first line.

### Which schemas it compares

Each database of the config lists its [`schemas`](config.md#databases), and the review compares
those and no others: the tables, columns, constraints, indexes and enum types in them. A table in
another schema is no change and no finding, so the schemas a platform keeps for itself (Supabase's
`auth` and `vault`, say) can stay out of the list, and a migration that references them still
runs: it is the throwaway's own database that holds them
([the Supabase recipe](#a-supabase-project)).

A review replays every database it reads on one throwaway database, so it takes one list. The
databases it reads are every database in the file, or the one `--db` names. Their lists must name
the same schemas (the order is only how a row is shown). Where they don't, the review is a wrong
call (exit code `2`) before anything runs. It names each database with its list, and the way out:

```text
✗ bfloo/config.yaml lists different schemas for the databases a review replays on one throwaway database

  main        public
  analytics   app

  Next: replay one database with --db <name>.
  See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

With `--json` it is an `invalid_option` problem whose message holds the same, the link included.

The throwaway database must hold no table in the schemas it compares. One that does is refused
(exit code `4`), naming every table it found, a migration tool's and an extension's included,
which the guard counts too:

```text
✗ bfloo review could not be made: the throwaway database is not empty

  database   test_db
  address    127.0.0.1:54329
  holds      2 tables in the schemas compared: public.orders, public.profiles

  Next: set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database: the replay runs your migrations on it.
```

A table in a schema the config does not list does not count: the guard covers the schemas compared
only.

**A name no database has.** The record's `schemas` lists which schemas the review compared, which
the base's and the head's databases have and it did not compare, and which listed ones neither has
([JSON output](json.md#the-schemas-a-run-compared)). When none of the listed schemas is in either
database, a name is misspelt (or a schema is never made), and a review of nothing would pass for
ever. It is refused after the migrations ran, as a review that could not be made (exit code `4`, a
`config` problem with `--json`), quoting the names as written:

```text
✗ bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'ap'

  migrations   ran at both commits

  Next: check the names of the schemas in bfloo/config.yaml, then run it again.
  See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

If only some of the names are missing, the review goes on and the record says which, in
`not_found`, and the report marks each one on its row and under the block, outside the counts
(`pubic` is a typo for `public`, and `app` a schema the databases have and the config does not
list):

```text
bfloo review · passed · no destructive or risky steps found in what was checked

  main 66fa02b ──▶ add-posts 4f00ccd
  from where add-posts branched off main

  Schemas
    ✓ compared (2)       public · pubic ⚠ in no database   (bfloo/config.yaml)
    – not compared (1)   app

  ⚠ 'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling.
    https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md

  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes

  + posts   table added

  Replayed on PostgreSQL 16.16.

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The pull request comment says it twice. Under its compared line, a warning box (`> [!WARNING]`),
one for all the schemas of the kind, a list in it when there are several:

```text
> [!WARNING]
> Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.
```

And, in its last dropdown, "What was checked", the schema is in a part of its own, apart from the
schemas compared:

```text
#### 1 schema not found

- `pubic`
```

A schema the pull request creates is in the head's database, so it is never marked. One that
production has and the migrations never make is not a typo: [`bfloo gate`](gate.md) reports it as
drift.

### A config with problems

A `bfloo/config.yaml` that is there must be one the review can use. When the
file has problems (a key it cannot use, such as `version: 19`, or text that is not YAML)
or cannot be read, the review cannot be made (exit code `4`). It ends at once, before it starts
Docker or checks out anything, as a key in it, such as `version`, would not take part.
It says the problems as `bfloo` and every other command that needs the config say them: each with
its place and the text that puts it right, and the link to [every config option](config.md):

```text
✗ bfloo/config.yaml has 1 problem

  1  bfloo/config.yaml:4:14  databases.main.version
     version must be a PostgreSQL major from 15 to 18, not '19'.
     Fix:
     │ version: 17

  Next: put it right in bfloo/config.yaml.
  See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

With `--json` the problems are the same document of `config` problems every command prints (one for
each problem, with its `file`, `line`, `column`, `path` and `fix`), or one `unreadable` problem for
a file that cannot be read, and the exit code is `4`.

### What it compares and what it writes

**What it compares.** Tables, columns, constraints, indexes and enum types, in the schemas the
config lists ([which](#which-schemas-it-compares)). It leaves out the tables it cannot judge as
your schema, and lists them at the end of its report:

- the tables of the `bfloo` schema,
- the tables an extension created (the enum types an extension created are left out of the
  comparison too, but are not listed),
- the bookkeeping tables of migration tools, such as `schema_migrations`, `_prisma_migrations`,
  `__drizzle_migrations` or `django_migrations`, matched by exact name.

**What it writes.** Only the files you ask for, and only after the review is made (a review that
could not run still writes the comment, `--comment` and `--summary`, and no record:
[when the review could not run](#when-the-review-could-not-run)):

- `--comment` writes the pull request comment as Markdown, cut to fit the limit GitHub puts on a
  comment. The first line is a marker the Bfloo CLI uses to find its comment again. The Bfloo CLI
  does not post the comment: your CI does, or the [GitHub Action](github-action.md) does for you.
- `--summary` writes the same comment for a job's summary, which holds far more than a comment
  does: whole unless it is over the 1 MiB GitHub takes from a step, and then cut the same way
  ([when the comment is too long](#when-the-comment-is-too-long)). The two files are the same text
  when the comment is short enough.
- `--record` writes the review record as JSON, the same document `--json` prints, formatted with
  two spaces. A character a terminal or an editor would act on or show out of order (DEL, a C1
  control, a right-to-left override, the line and paragraph separators) is written as its `\u`
  escape, as `--json` writes it, and JSON reads it back as the same text. It holds the PostgreSQL version the migrations were replayed on, as
  `engine_version` (`16.16`), so a record says which server judged the change, and whether the
  repository has git submodules the replay did not check out, as `submodules` (`true` or `false`).
  Its `run` says how the review was made: where the PostgreSQL major came from, the image the
  throwaway was started from with the digest Docker reported for it, whether the database was
  started or given, which submodules moved, which merged migrations were removed or edited, and
  whether the base was taken as an empty database, as `base_taken_as_empty`
  ([JSON output](json.md#how-the-run-was-made)).

### What the text shows

The first line names the command, the outcome (`passed` or `failed`) and why, in one sentence.
Under it:

- The two sides compared, `base ──▶ head`, each as a name and a short commit hash, and where the
  head branched off.
- When the base has no migrations yet and its commands failed there, a note under those lines, after
  a blank line: `• main has no migrations yet: compared with an empty database`
  ([why](migrate-command.md#when-the-base-has-no-migrations-yet)). The comment has a `> [!NOTE]`
  box with the same news, before its warnings, and the checklist's step reads
  `main has no migrations yet: an empty database`.
- The `Schemas` block: a row of the schemas compared (`✓ compared (2)`), the ones a database has in the config's
  order, then the ones no database has,
  with `(bfloo/config.yaml)` after them, and a dim row of the schemas not compared
  (`– not compared (8)`): every other schema the databases the review read have, empty ones
  included, in byte order. PostgreSQL's own schemas and the `bfloo` schema are never listed, and a
  row with nothing in it is left out. A long list is listed whole, never cut: a terminal wraps it at
  its width, 100 columns at most, and a pipe keeps it on one line. A listed schema that no database
  has, the base's or the head's, is marked on its row (`pubic ⚠ in no database`), with a line under
  the block that says to check its spelling and the link to [the config](config.md)
  ([an example](#which-schemas-it-compares)); the pull request comment lists it as not found, in a
  part of its own. It is outside the counts and leaves the verdict as it is. A schema the pull
  request creates is in the head's database, so it is not marked.
- A row `⚠ taken off (1)` under the schemas not compared, when the pull request takes a schema off
  the config's `schemas` list: the config as the merge base holds it is read too, and each schema
  its list for the database has that the list the review read lacks is named, with
  `(by this pull request, in bfloo/config.yaml)` after it. The review did not look at that schema,
  so a migration that changes it makes no finding; the row is there so the shorter list is seen.
  The comment's closed line `What was checked` says `this pull request took 1 off the list` and its
  list has a part of its own. Nothing else changes: it is no danger and the exit code is as it
  was. A merge base with no config, or one that can't be read, has nothing to tell.
- The merged migrations the head removed or edited, when there are any: a warning with the first 10
  files, how many more there are, and what to do in their place. A pass then says so in its first
  line, in yellow
  (`bfloo review · passed · no changes found in what was checked; 1 merged migration removed`). They
  are outside the counts and leave the verdict as it is
  ([which files count](how-it-works.md#a-merged-migration-removed-or-edited)).
- The counts, each with its mark: `✗` danger, `⚠` warning, `•` note.
- The findings as a tree by table, the tables holding a danger first, and within a table the
  gravest first. Each row has its mark, what it is about (a column, an index, a constraint, or
  the table itself), what happens to it, and its code in dim text. The first 20 findings are
  listed and the rest are counted (`and 5 more findings: --record <file> writes them all`, or
  `and 5 more findings: the record holds them all` when the run writes the record); the record holds
  all of them. With no findings, the changes are listed instead, each with a sign: `+` added, `-`
  removed, `~` changed. The count of changes takes in the plain ones that no finding is about, such
  as a column added with a default. With findings, those are counted and not listed; the pull
  request comment, `--json` and `--record` have them.
- After a failed review, `Next:` and the step to take. When there are findings, a line points to
  [Findings](findings.md), which tells what each code means and the safe way to write the step.
- The footer, in groups a blank line apart, with no title over any, in this order:
  - which PostgreSQL the migrations were replayed on, in full as the server names it
    (`Replayed on PostgreSQL 16.16.`, and when the major was not the default, where it came from:
    `Replayed on PostgreSQL 17.4 (--engine-version).`, `(bfloo/config.yaml)` or
    `(BFLOO_REPLAY_DATABASE_URL)`), and above it, in a repository with git submodules, one more
    line:
    `⚠ this repository has git submodules; the replay does not check them out, so migrations inside one are not run`;
  - the [references not checked](#references-not-checked);
  - the tables left out (`Not compared`), the first 20 listed and the rest counted;
  - what the review checked and what it did not (`Checked:` and `Not checked:`, the same in every
    review). The second names four kinds, counts the others and ends with the link to
    [the list of them all](how-it-works.md#not-checked);
  - the files written.

  All of it is dim but the references' tree and the link.

On a terminal, the steps that ran are shown as a checklist on stderr while the command works, and
the colours mark what a word is: paths, commands, names. In a pipe, or with `NO_COLOR` set, the
text is plain.

The check fails (`failed`, exit code 1) when there is a `danger` finding that nothing accepts. A
`warning` or a `note` is shown and never fails it.

### References not checked

A pass speaks for the schemas compared. What their tables refer to in a schema that is not
compared (a foreign key to `auth.users`, a column of a type made in `extensions`) is no finding and
changes no verdict, but a pass would leave it unsaid, so the footer lists it: a tree for each
schema the references point into, the target's name split at its dots, and under its last part each
reference, whole and qualified (`public.profiles.id` for a column, `public.posts` for a table,
`public.event_notes (event_id, event_occurred_at)` for a key of several columns), with the words for
how it refers. Names are bold and the branches dim. The tree is sorted by name at every level, a
table's own reference (a partition) before its columns, and is never cut. The words are
[the table in How it works](how-it-works.md#references-into-schemas-not-compared).

A review lists the references the change adds, and counts the rest. A reference counts as added
when the base has none with the same names, so a table, column, constraint or index that the
change renames adds the references it carries. The heading says both:

```text
  References not checked, as their schemas are not compared: 2 this change adds, 18 more unchanged
```

A part that is zero is dropped: `20 unchanged` alone, with no tree, when the change adds none, and
`2 this change adds` when none is left unchanged. With no reference at all there is no line. The
pull request comment lists the same references in a dropdown of its own, grouped by what they refer
to ([the comment's dropdown](#the-references-not-checked-dropdown)), and the record lists every
one, each with `added` ([JSON output](json.md#the-references-into-schemas-not-compared)).
[`bfloo gate`](gate.md) lists every reference of the head it replayed, with the total in its
heading.

### A danger the project accepts

A danger that the project's `bfloo/accepted-dangers.yaml` accepts passes the check. The file is read
as the head commit holds it, so a pull request that adds an entry is the pull request that
accepts the danger, and whoever reviews it approves it. An entry names a danger by its code, its
object (`schema`, `table`, `column`, or the enum type and its label) and, for a type change, the
types before and after, and says why it is safe in `reason`; every value must equal the finding's
exactly, both types of a type change included: a pull request is one change, and its entry was
approved for exactly it. ([`bfloo gate`](gate.md#a-deploy-that-spans-several-pull-requests) judges
every pull request merged since the deploy as one change, and matches a type change by its final
type alone.) An entry with a `database` matches only a run that names that database with `--db`; one
without matches every run.

A review whose dangers are all accepted passes, in yellow, and says so: the first line says
`passed · 1 danger accepted` (the count, and nothing else), the counts line says how many dangers
were accepted, and each accepted row ends with the file and the line of the entry. The record says
how each finding was accepted in its `accepted`. A danger no entry accepts fails the check as
before, and the next step gives the entry to paste. An entry that
names a danger but differs from it in one key, such as a typo in a column, adds a note under the
danger's row. So does an entry that names the danger exactly but is for another database: the note
says which entry, which database it is for and what this run named
(`this run named no database (--db)`, or `this run checks main`); the danger still fails the
check. An entry that matches nothing is not mentioned.

The next step says to add the entry to the file, and the entry is printed between two dim rules as
the file holds an entry, two spaces in, so it pastes straight under `dangers:`. When the head commit
holds no `bfloo/accepted-dangers.yaml` yet, the next step says to create the file with these lines,
and the lines between the rules are the whole new file, `dangers:` first at the left edge. A link to
[Accepted dangers](accepted-dangers.md) follows the entry. A review never names `--accept-danger`:
that switch is the gate's.

When the head is the commit checked out in your folder and `bfloo/accepted-dangers.yaml` there
differs from the commit's (edited, staged, untracked or deleted), the text adds a line above the
next step, as [A file with changes not committed](#a-file-with-changes-not-committed) shows. The
review reads the commit, so commit the file first. The line is not in the pull request comment,
the record or `--json`.

An entry that the file at the merge base already holds (the same code, database and keys) still
accepts, and is told as earlier: the row ends with `(accepted earlier, bfloo/accepted-dangers.yaml:5)`,
a note under it says `the entry is older than this pull request: check that its reason still holds`,
and the first line says `1 danger accepted earlier`. With new and earlier entries together it says
`2 dangers accepted, 1 of them earlier`.
Every key, every message and how to make the approval mean something are in
[Accepted dangers](accepted-dangers.md).

### The pull request comment

`--comment` writes the same review as Markdown, for GitHub to draw. This is a comment as the
command writes it (your commit ids differ), for a pull request that drops a column, adds an index
and adds a table, run with `--head-branch drop-nickname --base-branch main --repository-url
https://github.com/acme/shop`:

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

### <picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/note-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> 1 Note

#### Changes to `public` schema

1. Index **`users_email_idx`** on `users` added: if it is not built CONCURRENTLY, writes to `users` wait until it is done. [`index-added`](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#index-added)

---

### <picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/added-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> 1 Added

#### Changes to `public` schema

1. Table **`orders`** added.

---

<details>
<summary>Equivalent SQL</summary>

```sql
-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.
-- These are not the statements the migrations ran.

-- Note 1
CREATE INDEX users_email_idx ON public.users USING btree (email);

-- Danger 1
ALTER TABLE public.users DROP COLUMN nickname;

-- Added 1
CREATE TABLE public.orders (id integer PRIMARY KEY, user_id integer NOT NULL);
```

</details>

<details>
<summary>What was checked: 1 of 1 schema, on PostgreSQL 16.16</summary>

#### 1 schema compared

- `public`

#### 1 table not compared

- `schema_migrations`, a migration tool's own table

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

Its parts, in order:

- The first line is the marker the [GitHub Action](github-action.md) finds the comment by, which
  GitHub does not show. The Action adds the project's folder and the database to it, so that
  [each has a comment of its own](github-action.md#more-than-one-database-or-project).
- The banner, a picture of the outcome: green and a tick for a pass, amber and an exclamation mark
  for a pass that let dangers through (`bfloo review passed with dangers accepted`), red and a
  cross for a failure. It is two files, a narrow one for a window up to 1219 pixels wide (a phone)
  and a wide one, each with its alternative text, read from this repository at the tag of the
  Bfloo CLI that wrote the comment (`main` for a development build). Where an image does not load,
  the next line says the same in words.
- The sentence, in plain text, starting with the outcome's word in bold. It is one of these, the
  counts being the review's:

  ```text
  **Failed:** 4 dangers block this pull request.
  **Passed:** nothing destructive or risky found in tables, columns, constraints, indexes and enum types.
  **Passed:** no change to the tables, columns, constraints, indexes and enum types compared. [What it does not check](#user-content-bfloo-not-checked)
  **Passed:** no dangers in tables, columns, constraints, indexes and enum types; 2 warnings and 1 note to read.
  **Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.
  **Passed:** 1 danger accepted by an entry from before this pull request. Check that its reason still holds.
  **Passed:** 2 dangers accepted, 1 of them by an entry from before this pull request. Approve it only if each reason holds.
  ```

  The pass with no change ends with a link, `What it does not check`, that opens the closed
  dropdown at its `Not checked` list (it points at an anchor written before that list, which
  GitHub prefixes with `user-content-`; the anchor's name also holds the folder and the database
  the comment is about, when there are any). The [GitHub Action](github-action.md#when-it-comments)
  posts this comment only when a migration file changed or something else is worth saying.

  A failure counts the dangers no entry accepts (`1 danger blocks`, in the singular). A pass with
  warnings or notes names only the kinds there are. The five kinds are what a snapshot reads
  ([how it works](how-it-works.md)): a pass says nothing of anything else, which a pull request
  may change. For a pass that let dangers through, the warnings and notes to read come after the
  count (`; 2 warnings to read`), then what the approver is to check.

- The compared line: a small `compared` icon, then `Compared` and the two sides, each name in a
  code span. A side is the branch `--head-branch` or `--base-branch` gave, else the commit as seven
  characters (the head's, and for the base the commit where the head branched off it). With
  `--repository-url`, a name is a link: to the branch, or to the whole commit. The line ends with
  what the comment is about: the database `--db` named, the project's folder when it is not the
  repository's root, or both, as in `` for the database `billing` in `apps/api` ``.
- The warning boxes, when they apply, GitHub's own alert (`> [!WARNING]`), one for each: the merged
  migrations the pull request removes, those it edits
  ([which files count](how-it-works.md#a-merged-migration-removed-or-edited)), a schema in the
  config's `schemas` list that no migration makes, and a pull request that moves a git submodule.
  One migration, schema or submodule is told in a sentence, several as a list in the one box, which
  names the first 10 migrations and counts the rest:

  ```text
  > [!WARNING]
  > This pull request removes a migration that `main` has: `db/migrations/20260105120000_drop_phone.sql`. A database that ran it keeps what it did. To undo it, add a new migration.

  > [!WARNING]
  > Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.

  > [!WARNING]
  > This pull request moves the submodule `vendor/billing-db`. The replay does not check submodules out, so migrations inside it were not run.
  ```

  A box is drawn at the top of the comment only, never inside a list or a fold.

- The groups, each a level-3 title with the group's icon, its count and its word, in this order:
  Dangers, Warnings and Notes, the findings by severity; then, under a `---`, Removed, Changed
  and Added, the plain changes no finding judges (the rule only when a group of findings comes
  before). A title says its whole count: `3 Dangers`, `1 Note`, and for dangers with some
  accepted, `2 Dangers, 1 accepted`. Under a title, a level-4 heading for each schema
  (``Changes to `ref` schema``), in the order the config lists them, and the items as one numbered
  list whose numbers run on across the schemas, in the order of the review's diff inside a schema.
- An item says what happens, with the object's name in bold code and without its schema (a table
  of another schema keeps it), then, for a finding, its code, a link to its section of
  [Findings](findings.md). A column reads ``Column **`users.nickname`** dropped: its data is lost.``;
  a constraint or an index is named by its kind and its table (``Unique index **`users_email_idx`**
on `users` added: …``); an enum type's label reads ``Enum type **`order_status`** label `new`
removed: …``; a partition reads ``Partition **`ticks_2026_11`** of `ticks` changes its bounds …``.
  When a table or column is dropped, what PostgreSQL drops with it is told in its item (``dropped,
with its index `users_email_idx` and its foreign key …``), never as an item of its own.
- A danger the file accepts keeps its number in the Dangers group, and one line under it says by
  which entry, as in the next two lines. The reason is shown literally (an `@name` is kept in a
  code span, so it pings no one): it can't add a heading, a link or a mention. A danger an entry
  nearly names, or one named for another database, has the text's note as a line under its item.

  ```text
  Accepted in `bfloo/accepted-dangers.yaml` line 5: “The notes moved to order_notes.”
  Accepted earlier, by an entry from before this pull request (`bfloo/accepted-dangers.yaml` line 5): “The notes moved to order_notes.”
  ```

- After the Dangers group, when the pull request accepts dangers, a line for the approver, left
  out when there is none to say: one for the dangers a new entry accepts, and one of its own for
  those an earlier entry accepts (`are` and `their` for several):

  ```text
  **This pull request accepts 1 danger.** Approve it only if each reason holds.
  **1 danger is accepted by an entry from before this pull request.** Check that its reason still holds for this change.
  ```

- Then, after a failed review, the next step, with the entries to copy folded away under it:

  ```text
  **Next:** fix the danger, or accept it by adding this entry to `bfloo/accepted-dangers.yaml` ([how to accept a danger](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md)).
  ```

  The step counts the dangers no entry accepts (`these entries` for several; `creating
bfloo/accepted-dangers.yaml with this entry` for a file the head commit lacks; with no entry to
  name, only `**Next:** fix the dangers.`). The fold, `Entries to copy into
bfloo/accepted-dangers.yaml`, holds a block of YAML of every entry, as the file holds it (two
  spaces in, and `dangers:` first for a new file), each under a `# Danger N` comment with the
  number its danger has in the group.

- After the groups, one `---` and then the folds, three dropdowns, each closed until opened:
  - **Equivalent SQL**, left out when there is no change. One `sql` block of the SQL of every
    change, in an order that runs: renames first, then what is dropped (a foreign key before the
    table it points at), then what is made, then what points at what was made. Its first lines are
    a SQL comment saying the Bfloo CLI wrote the script from the difference between the two
    schemas, in an order that runs, and that it is not the statements your migrations ran (the
    Bfloo CLI never sees those). Each statement is under a `-- Danger 1` line that names its item,
    with the numbers the groups draw (`Warning 2`, `Added 3`); an item whose statements the order
    separates (a type is made again before and dropped after a column that uses it) has its line
    again. A statement of a change no item shows has no place here. Each statement is on one line.
    A character that the page would show as nothing, or that reorders the text (a zero-width space,
    a right-to-left override), and a line break inside a string or a quoted name, is written as its
    code in PostgreSQL's own form, `E'a\u202eb'` for a string and `U&"a\202eb"` for a name, so the
    block shows what a statement holds and still means the same when it is pasted. A value is
    written as a literal that reads the same whatever the server's `standard_conforming_strings`
    is: an enum label or a storage option's value that holds a backslash is an escape string
    (`E'a\\b'`).
  - **The references not checked**, when the change adds any: [the next heading](#the-references-not-checked-dropdown).
  - **What was checked**, always. Its closed line says how many of the database's schemas the
    review compared and on which PostgreSQL, the schemas really compared out of the schemas
    compared and not compared together:
    `What was checked: 5 of 14 schemas, on PostgreSQL 18.7`. Inside, a small title for each part
    with its count first and one name a line under it, a part with nothing in it left out: the
    schemas compared; the schemas not found (the config lists them and no migration makes them);
    the schemas not compared; the references into schemas not compared (how many are new in this
    change, listed in the dropdown above, and how many are unchanged); the tables not compared,
    each with why in a few words (`a migration tool's own table`, `the Bfloo CLI's own table`,
    `made by the extension postgis`); `Checked` and `Not checked`, one kind a line with what it
    covers, with `migrations inside a git submodule: the replay does not check submodules out` as
    the last line of `Not checked` in a repository that has git submodules; and `How it was run`.

#### The references not checked dropdown

When the change adds references into schemas that are not compared ([References not
checked](#references-not-checked)), a dropdown of their own lists them, grouped by what they refer
to. Its closed line counts them: `2 new references into schemas not compared, 18 more unchanged`
(only `2 new references into schemas not compared` when none is unchanged). Inside, each thing
referred to is written whole, with its schema, in bold code once (`auth.users.id`), and under it
one line for each thing that refers to it, in words that say what refers:

| The words                              | What refers                                                 |
| -------------------------------------- | ----------------------------------------------------------- |
| foreign key `x` on column `y`          | A foreign key over one column (`columns` for several)       |
| the type of column `y`                 | The type of a column                                        |
| the default of column `y`              | A column's default                                          |
| the generated expression of column `y` | A generated column's expression                             |
| the collation of column `y`            | A column's collation                                        |
| check `x` on table `y`                 | A check constraint                                          |
| index `x` on table `y`                 | An index (an operator class, a function in its expressions) |
| table `y`, a partition of it           | A partition of the thing referred to                        |
| table `y`, which inherits from it      | A table that inherits from it                               |
| table `y`, a table of this type        | A typed table                                               |
| table `y`, which depends on it         | Any other dependency PostgreSQL records                     |

```text
- **`auth.users.id`**
  - foreign key `profiles_id_fkey` on column `public.profiles.id`
- **`extensions.citext`**
  - the type of column `public.profiles.handle`
```

A foreign key over several columns refers to `auth.users (tenant_id, id)`, and a function to
`auth.uid()`. The things referred to are in byte order of their whole name. No title says how many
lines the list holds, so a list that is cut stays true.

#### How it was run

The last part of the last dropdown says, a fact a line, how the review was made, so a reader can
judge it:

```text
- PostgreSQL 18.7, from `version` in [`bfloo/config.yaml`](…)
- Image `timescale/timescaledb:2.32.1-pg18` (`sha256:70e6526ad8e3…`), from `image` in [`bfloo/config.yaml`](…)
- Schemas compared, from `schemas` in [`bfloo/config.yaml`](…)
- Commits [`f1e6839`](…), the tip of `step-2-foundation`, and [`3fddeb1`](…), where it branched off `main`
- Bfloo CLI 0.2.0
```

The first line says where the major came from: from the config's `version`, from
`--engine-version`, the Bfloo CLI's default, or the version of the database you gave in
`BFLOO_REPLAY_DATABASE_URL`. The second says the image, with the digest Docker reported when it
said one and the image's name does not already end in it, and who chose it: the config's `image`, `--engine-image`, or the image the Bfloo CLI
pins. For a database you gave, it says `On the database given in BFLOO_REPLAY_DATABASE_URL` (the
variable in a code span) and, when the config names an image that the database made unused, one
more line: the image, `not used`, the config's `image` key as the place that names it, the
databases it is named for, and `but a database was given`. The config is a link to the file at the
head commit when `--repository-url` is given; the commits are links to the two commits, and the
branches are named when `--head-branch` and `--base-branch` are (the two hashes alone otherwise).

#### When the comment is too long

GitHub allows 65,536 characters in one comment, and the comment is cut to fit them. The banner,
the sentence, the compared line, the boxes, every group's title with its whole count, the lines for
the approver, the `Next:` line, the lists of the schemas compared and not found, and "How it was
run" always stay (only a config naming an enormous number of schemas can still pass the limit).
The rest is cut from the end, in this order, each list only as far as the comment needs and each
ending with the number it leaves out and where the whole text is:

1. the Equivalent SQL (its block ends with `-- and 12 more statements, in this run's job summary`);
2. the references' list;
3. the lists inside "What was checked": the schemas not compared, then the tables not compared;
4. the Notes, then Added, then Changed, then Removed, then the Warnings, then the Dangers, each
   group's items from its end;
5. last, the entries to copy under the Dangers, only when nothing else is left to cut, which end
   with `# and 3 more entries, in this run's job summary`.

A cut list ends with `- and 12 more, in this run's job summary`, the words a link to the run when
`--run-url` is given (the [GitHub Action](github-action.md) gives it), plain words without it.
`--summary` writes the same text for a job's summary, which holds far more than a comment does:
GitHub takes at most 1 MiB from a step, so the summary is whole unless it is longer than that
(1,000,000 bytes, as the file is measured), and then it is cut the same way and in the same order,
each cut list ending only with `and 12 more`, as the summary is the fullest text there is. The
record holds every item whatever is cut.

Every name from your database, a table, a column, an index or a type, is in a code span, so a name
that holds Markdown or HTML shows as it is written. The record and `--json` do not change.

#### When the review could not run

A review that could not be made ([exit code `4`](#exit-codes)) from the moment the Bfloo CLI has
found the two commits writes a comment of its own to `--comment` and, the same text, to
`--summary`, so a pull request says why there is no verdict instead of keeping an earlier
comment. It does so for the problems the Bfloo CLI finds after that: your install or migrate
command failing or running past `--time-limit`, a migrate command that made no tables, none of the
schemas listed in the databases the migrations made, Docker or the throwaway database (not
started, not empty, in use, of another major, not reachable), a database address in
`BFLOO_REPLAY_DATABASE_URL` it cannot use, and a `bfloo/accepted-dangers.yaml` with problems. It
writes no record. A wrong call, no config, a config with problems, no git repository or a ref that
names no commit are found before, and write no comment (the [GitHub Action](github-action.md)
writes its own for them). The commits are resolved before the
database address is read, so a ref that names no commit and an address that cannot be used together
are told as the ref. The exit code is `4`, and what the
command prints on stderr, or with `--json`, is as ever, with a file it could not write told after
the problem. This is the comment, for a migrate command
that failed at the head, run with the same options as above:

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

The banner is grey with a dash, and the sentence under it starts `**Could not review:**` and says
what failed, with the commit as a link when the failure is at one (the base or the head). Then the
compared line, as in any comment, and the facts of the error as a short list, in the words of the
error on stderr: the command, how it ended, why, the image, the database's address with its
password blanked, or one line for each problem of a `bfloo/accepted-dangers.yaml`. Then the next
step, and the last lines the command printed in a closed dropdown, each line cut to 500
characters. The last lines are never shown as printed: the password of the database the review used
(the throwaway, or the one you gave in `BFLOO_REPLAY_DATABASE_URL`) and the password of any address
of the form `scheme://user:password@` in them are replaced with `***`, in the comment, in the
job summary and on the terminal. The comment starts with the same marker, so the next run edits it
in place.

## Environment variables

| Variable                    | What it does                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `BFLOO_REPLAY_DATABASE_URL` | The address of the empty throwaway database. When it is not set, Docker starts one. |

Your own migrate command runs in your shell's environment, with these changes:

- the variable named by `--url-variable` (`DATABASE_URL` by default) holds the throwaway
  database's address, whatever it held in your shell. For a database the Bfloo CLI started, it
  ends with `?sslmode=disable`, and one you gave is passed on exactly as you wrote it
  ([which tools that matters to](migrate-command.md#a-tool-that-asks-for-tls-or-rejects-sslmode));
- the variables libpq reads (`PGHOST`, `PGDATABASE`, `PGPASSWORD` and every other name that starts
  with `PG` and a capital letter) are removed, so a tool cannot reach your own database through
  them.

Everything else in your environment is passed on, because a review runs on a pull request and
must run your tool as your CI does. [`bfloo gate`](gate.md#what-your-commands-are-given) differs:
it runs in the deploy job, whose environment holds what deploys, and gives its commands a small
environment instead. The address and its password are replaced by
`***` in every line of your command's output that the Bfloo CLI shows (a password of four
characters or more wherever it appears, a shorter one only where it stands alone; the address
always is).

`BFLOO_REPLAY_DATABASE_URL` is a variable and never an option, because an option, with its
password, shows in the list of a machine's processes. Its TLS rules are those of a `url`
connection in [the config file](config.md): an address on another machine that asks for TLS without
checking the server is refused. Use `sslmode=verify-full`, or a database on `localhost`.

## Exit codes

| Code | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The review was made and the check passes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `1`  | The review was made and the check fails: a `danger` finding that is not accepted. This code is for that alone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `2`  | The call is wrong: `--base` or `--migrate` is left out, `--time-limit` is not a whole number of minutes from 1 to 35791, `--engine-version` is not a whole number from 15 to 18, the config's databases name different `version`s and no `--engine-version` is given, different `image`s and no `--engine-image` is given or different `schemas` ([which](#which-schemas-it-compares)), `--db` is not a name or names a database the config does not have, two of `--comment`, `--summary` and `--record` name one file, `--repository-url` or `--run-url` is not a web address. Another option would put the call right. |
| `3`  | The Bfloo CLI crashed: a bug, said on stderr with its stack.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `4`  | The review could not be made, so there is no verdict. The reason is said on stderr, and from the moment the commits are found in the comment of [a review that could not run](#when-the-review-could-not-run).                                                                                                                                                                                                                                                                                                                                                                                                            |

The review could not be made (`4`) when:

- the folder has [no `bfloo/config.yaml`](#a-review-needs-a-config), or the project's
  `bfloo/config.yaml` [has problems or cannot be read](#a-config-with-problems);
- the folder is in no git repository, or git is not installed;
- `BFLOO_REPLAY_DATABASE_URL` is set but is not an address the Bfloo CLI can read;
- it is not set, and Docker is not installed, is not running, or cannot start the image;
- `--base` or `--head` names no commit (in CI, a shallow clone lacks the history: fetch all of
  it), or the two share no commit;
- the project's `bfloo/accepted-dangers.yaml`, as the head commit holds it, has problems. It is
  checked before the throwaway database starts or any migration runs, and every problem is listed
  at once with its line, its place and the text that puts it right (`invalid_acceptances` with
  `--json`), or git cannot show that file at the head commit. A file of more than 1 MiB is such a
  problem (`bfloo/accepted-dangers.yaml is 3.2 MiB; the limit is 1 MiB.`), and the list shows its
  first 20 problems and counts the rest;
- the throwaway database holds a table in the schemas compared (the error names every one), or
  cannot be reached;
- another run of the Bfloo CLI is using the throwaway database at the address in
  `BFLOO_REPLAY_DATABASE_URL` (the error names the address and says to give each run its own);
- the throwaway database runs another major version than the one the review replays on
  ([chosen as above](#which-postgresql-major-it-replays-on): PostgreSQL 16 unless told otherwise),
  whether it is the address in `BFLOO_REPLAY_DATABASE_URL` or the container started from
  `--engine-image` or the config's `image` (the error says which version it runs, and the image
  or the address, never its password), or the database in `BFLOO_REPLAY_DATABASE_URL`, given with
  no major named, runs a major outside 15 to 18;
- your install or migrate command exits with any code but 0, runs past `--time-limit`, or is ended
  by a signal. The error names the command, the commit and the last 20 lines of its output;
- none of the schemas the config lists is in the databases the migrations made ([a name no
  database has](#which-schemas-it-compares));
- your migrate command ends with exit code 0 at both commits and made no tables in the schemas
  compared: neither commit has a table there, nor an enum type, nor a migration tool's own table
  (`schema_migrations`, `_prisma_migrations`) if the tool keeps it in one of them, and the command
  made none of those schemas itself. A command that does nothing would otherwise pass for ever. A
  first migration (nothing at the base, tables, enum types or a schema at the head) and a project
  whose tool made only its own table in a schema compared are not this. A run in which none of the
  listed schemas exists is refused before it, and says so;
- a file asked for with `--comment`, `--summary` or `--record` cannot be written. The review is
  still printed, and the other files are still written.

A pipeline can therefore tell a migration that is dangerous (`1`) from a tool that could not check
it (`4`). With `--json`, a review that could not be made prints a problem document on stdout
instead of the record; see [JSON output](json.md). All the codes are in [Exit codes](exit-codes.md).

## JSON output

`--json` prints the review record as one line of JSON, and `--record` writes the same document to
a file, indented. Every key is in snake_case, at every depth. This is the record of a pull request
that drops one column, formatted here for reading:

```json
{
  "format_version": 1,
  "bfloo_version": "0.2.0",
  "base": {
    "ref": "main",
    "commit": "5c7c1acae8b2e08a1dc643e459196d472bebea2c"
  },
  "head": {
    "ref": "HEAD",
    "commit": "8bedb7f437315ebc55041b6c350643cd2c66bf91"
  },
  "database": null,
  "engine_version": "16.16",
  "submodules": false,
  "run": {
    "major_from": "default",
    "image": {
      "name": "postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d",
      "digest": "sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d",
      "from": "pinned"
    },
    "database": "started",
    "submodules_moved": [],
    "migration_files_changed": true,
    "migrations_removed": [],
    "migrations_edited": [],
    "base_taken_as_empty": false
  },
  "schemas": {
    "compared": ["public"],
    "not_compared": [],
    "not_found": []
  },
  "references": [],
  "changes": [
    {
      "type": "column-removed",
      "table": { "namespace": "public", "name": "users" },
      "column": {
        "name": "nickname",
        "type": "text",
        "not_null": false,
        "not_null_validated": true,
        "default": null,
        "identity": null,
        "generated": null,
        "generated_kind": null,
        "collation": null
      },
      "sql": "ALTER TABLE public.users DROP COLUMN nickname;"
    }
  ],
  "findings": [
    {
      "code": "column-dropped",
      "severity": "danger",
      "table": { "namespace": "public", "name": "users" },
      "column": "nickname",
      "changes": [
        {
          "type": "column-removed",
          "table": { "namespace": "public", "name": "users" },
          "column": {
            "name": "nickname",
            "type": "text",
            "not_null": false,
            "not_null_validated": true,
            "default": null,
            "identity": null,
            "generated": null,
            "generated_kind": null,
            "collation": null
          },
          "sql": "ALTER TABLE public.users DROP COLUMN nickname;"
        }
      ],
      "facts": { "type": "text", "virtual": false },
      "partitions": [],
      "sentence": "`users.nickname` is dropped: its data is lost.",
      "docs": "https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#column-dropped",
      "accepted": null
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
  "counts": { "danger": 1, "warning": 0, "note": 0, "accepted": 0 },
  "outcome": "failed"
}
```

| Field            | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format_version` | The version of the record's format, `1`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `bfloo_version`  | The version of the Bfloo CLI that wrote it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `base`           | `ref`, the base as you typed it, and `commit`, the full hash of the merge base.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `head`           | `ref`, the head as you typed it, and `commit`, its full hash.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `database`       | The database the run checked, the name `--db` gave; `null` when it gave none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `run`            | How the run was made: `major_from` (`default`, `config`, `option` or `database`), the `image` the throwaway was started from (`name`, `digest`, `from`; `null` for a database given), `database` (`started` or `given`), `submodules_moved`, the git submodules whose commit moved, `migration_files_changed`, whether a migration file changed, `migrations_removed` and `migrations_edited`, the merged migrations the head removed or edited, and `base_taken_as_empty`, whether the base was compared as an empty database ([JSON output](json.md#how-the-run-was-made)).                                                                                                               |
| `schemas`        | The schemas the run compared and did not: `compared`, the config's listed schemas that the base's or the head's database has; `not_compared`, every other schema they have; `not_found`, the listed ones neither has ([JSON output](json.md#the-schemas-a-run-compared)).                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `references`     | The references into schemas not compared: the head's, each with its `target`, `from`, `kind` and, in a review, `added` ([JSON output](json.md#the-references-into-schemas-not-compared)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `changes`        | Every change between the two structures, each with a `type`, what it is about and the `sql` that makes it ([JSON output](json.md#the-sql-of-a-change)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `findings`       | The destructive and risky steps among the changes, each with its `code`, `severity`, the `changes` it is made of, its `facts`, the `partitions` it also holds for (`[]` for most: [a change to a partitioned table](findings.md#a-change-to-a-partitioned-table)), its `sentence` (a sentence, in Markdown), its `docs` link to [Findings](findings.md) and `accepted`: `null`, or, for a danger the project's `bfloo/accepted-dangers.yaml` accepts, `by`: `"file"`, `match` (always `"exact"` in a review) and `entry`, the file's `path` from the repository's root, the `line` the entry starts on, its `reason` and `new`, `false` when the merge base's file already holds the entry. |
| `left_out`       | The tables left out, with `why`: `bfloo`, `extension` or `bookkeeping`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `checked`        | What the review looked at, by name: [every name and what it covers](how-it-works.md#what-a-snapshot-reads).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `not_checked`    | What it did not look at, by name: [every name and what it covers](how-it-works.md#what-a-snapshot-reads).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `counts`         | How many findings each severity has: `danger`, `warning` and `note`; and `accepted`, how many findings the project's file accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `outcome`        | `passed`, or `failed` when there is a `danger` finding that is not accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

The record holds no time. [JSON output](json.md) lists the kinds of change and what the record
promises.

## Examples

### Review a branch from your terminal

```bash
bfloo review --base main --migrate 'bun run scripts/migrate.ts' --comment comment.md --record record.json
```

```text
bfloo review · failed · 1 danger blocks this pull request

  main 8dacecd ──▶ drop-nickname 13b02a8
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  3 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.

  ──────────────────────────────
dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked

  Wrote the comment to comment.md.
  Wrote the record to record.json.
```

The exit code is `1`. This project has no `bfloo/accepted-dangers.yaml` yet, so the next step says
to create it, and the lines between the two rules are the whole file, `dangers:` first at the left
edge and the entry two spaces in, with no bar: copy them as they are. When the file exists, the
next step says `add this entry to` it, and the lines are the entry alone, to paste under
`dangers:`. While it runs, a checklist of the steps is shown on stderr, each with its time
(not with `--json`, in a pipe or in CI, where `CI` is set to anything but nothing, `0` or `false`).

### A file with changes not committed

The same review, in a folder where `bfloo/accepted-dangers.yaml` is new and not committed:

```text
bfloo review · failed · 1 danger blocks this pull request

  main 82c6972 ──▶ drop-nickname 01ede3a
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nickname   dropped: its data is lost  column-dropped

  • bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (drop-nickname 01ede3a)

  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.

  ──────────────────────────────
dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The line ends with the head's name and its short hash. The file is not in the commit, so the review
could not read the entry: commit the file, then run the review again.

### A review whose danger the project accepts

The same pull request, with this in `bfloo/accepted-dangers.yaml` at the head commit, copied from
the entry above with the reason filled in:

```yaml
# Dangers this project accepts, each named exactly, with why it is safe.
# A pull request that adds an entry is approved in its review.

dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: Unused since the March release; copied to the archive first.
```

```text
bfloo review · passed · 1 danger accepted

  main 5c7c1ac ──▶ drop-nickname e333b48
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  3 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:5)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The exit code is `0`. The head's id differs from the sample above because the file is part of the
head commit. `:5` is the line the entry starts on.

### A review whose danger an earlier entry accepts

When the file at the merge base already holds the entry, because the pull request that added it was
merged before, a pull request that drops the column again passes the same way, and the review says
that nobody approved the entry for this change:

```text
bfloo review · passed · 1 danger accepted earlier

  main aa424af ──▶ drop-nickname a03b12a
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  3 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:5)  column-dropped
  │                      the entry is older than this pull request: check that its reason still holds
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The exit code is `0`, and the record has `"new": false` in that finding's `entry`.

### A review with nothing to report

```bash
bfloo review --base HEAD --migrate 'bun run scripts/migrate.ts'
```

```text
bfloo review · passed · no changes found in what was checked

  HEAD 5c7c1ac ──▶ main 5c7c1ac
  from where main branched off HEAD

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The exit code is `0`. A pass speaks only for what was checked: a migration that changes a view, a
function, a trigger, a sequence, a row-security policy, a role, a grant or rows, or any other
thing that is not under `Checked`, is not looked at, which is why the sentence says
`in what was checked`
([what a snapshot reads and does not read](how-it-works.md#what-a-snapshot-reads)). When there are changes
but no findings, the first line says that no destructive or risky steps were found in what was
checked, and the changes are listed:

```text
bfloo review · passed · no destructive or risky steps found in what was checked

  main 66fa02b ──▶ add-posts 4f00ccd
  from where add-posts branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes

  + posts   table added

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

### Use a database you started yourself

```bash
BFLOO_REPLAY_DATABASE_URL=postgres://postgres:postgres@localhost:54329/replay \
  bfloo review --base main --migrate 'bun run scripts/migrate.ts'
```

On a database that holds tables, it stops with exit code `4` and this on stderr:

```text
✗ bfloo review could not be made: the throwaway database is not empty

  database   replay
  address    localhost:54329
  holds      2 tables in the schemas compared: public.orders, public.profiles

  Next: set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database: the replay runs your migrations on it.
```

### A migrate command that fails

```bash
bfloo review --base main --migrate 'bun run scripts/nope.ts'
```

```text
✗ bfloo review could not be made: the migrate command failed at the base commit

  command   bun run scripts/nope.ts
  commit    5c7c1ac (main)
  ended     exit code 1

  The end of its output
  │ error: Module not found "scripts/nope.ts"

  Next: run the command in a clean checkout of main to see why.
```

A pull request that adds the project's first migrations is another case. The base has none to run,
and a command that fails there for that reason, having made no table in the schemas compared, no
enum type and none of the schemas the config lists, does not stop the review. The review compares
the head with an empty database
([When the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet)). A
command that fails there after it made one of those still ends as above, and so does one that fails
at the head, whose next step then says the base's command failed too.

On a terminal, the checklist of the steps that ran comes first, and a blank line sets the error
apart from it. The exit code is `4`. The error names the command, the commit (its short hash and the name you gave
it), how the command ended, the last 20 lines of its output, and what to do. With `--json`, the
problem is printed on stdout as a document, its `message` the same error in one string; this one
is from a migrate command that printed `oops` and exited with code 3:

```json
{
  "problems": [
    {
      "kind": "replay_failed",
      "message": "bfloo review could not be made: the migrate command failed at the base commit. command: echo oops >&2; exit 3. commit: 5c7c1ac (main). ended: exit code 3.\nThe end of its output:\noops\nRun the command in a clean checkout of main to see why."
    }
  ]
}
```

When `BFLOO_REPLAY_DATABASE_URL` holds an address of a transaction pooler the Bfloo CLI
recognises, a migrate command that fails has one more sentence in its next step (not an install
command, and not a command that was only interrupted):

```text
  Next: run the command in a clean checkout of main to see why. The address in BFLOO_REPLAY_DATABASE_URL is Neon's pooled host, a transaction pooler, which keeps no session, and many migrate tools take session-level advisory locks, which need one. Give the database's direct address there.
```

It is the same `Next:` line in the problem's `message` with `--json`, and the record has no new
field. The Bfloo CLI recognises two addresses, by the host and the port alone:

- Neon's pooled host: a host ending in `.neon.tech` whose first label ends with `-pooler`. It is
  named `Neon's pooled host`.
- Supabase's shared transaction pooler: a host ending in `.pooler.supabase.com` on port `6543`. It
  is named `Supabase's pooler on port 6543`, and its sentence asks for the database's direct
  address or its session pooler (the same host on port 5432). Supabase's direct address is IPv6
  only, which GitHub's hosted runners lack, so the session pooler is named too.

These are not recognised, and a failed command on them gets no hint: Supabase's session pooler (on
port `5432`), which keeps a session; Supabase's dedicated pooler (the host
`db.<project>.supabase.co` on port `6543`, on its Pro plan and above, a transaction pooler
according to Supabase's documentation); and any other pooler, such as a PgBouncer of your own,
which no host name tells. The hint is a pointer for a command that failed, not a finding that the
pooler was the cause. That a transaction pooler keeps no session, and that migrations belong on a
direct address (or Supabase's session pooler), is what Neon's and Supabase's own documentation
say, read on 2026-11-28 and not run: the Bfloo CLI's tests ran PgBouncer in transaction mode, and
the recognition of the two hosts is tested on host names alone, as no run reached Neon's pooler or
Supabase's.

### A migrate command that made no tables

```bash
bfloo review --base main --migrate 'true'
```

```text
✗ bfloo review could not be made: the migrate command made no tables

  command   true
  commits   main bd31f06 and change cd1e642
  ended     exit code 0 at both

  Next: check that the command runs your migrations on the database in DATABASE_URL.
  See what a migrate command must do: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/migrate-command.md
```

The command ran at both commits and ended with exit code 0, but left the schemas compared with no
table or enum type (and none of a migration tool's own table that is kept in one of them), and made
none of those schemas: there is nothing to compare, and a review that passed would say nothing. A
project whose tables are all in a schema the config does not list meets it too: add the schema to
`schemas`. When the command made such a schema, the error names it in a `made` line and says to
check that the command found your migrations, and to list the schema if they make things in it (an
example is on
[the migrate command page](migrate-command.md#a-migrate-command-that-made-no-tables)). A first
migration that makes only an enum type is reviewed with the type listed as added, and one that
makes only a schema passes with no change listed. The usual causes are a command that reads another
variable than the one the Bfloo CLI gives the address in (the `DATABASE_URL` in the step is the
variable `--url-variable` names), and one that only generates files.
[Writing a migrate command](migrate-command.md#a-migrate-command-that-made-no-tables) lists them.
The exit code is `4`, and with `--json` the problem has the kind `replay_failed`.

### A throwaway on another PostgreSQL

```bash
bfloo review --base main --migrate 'bun run scripts/migrate.ts' --engine-image postgres:18
```

```text
✗ bfloo review could not be made: the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise

  image   postgres:18

  Next: say --engine-version 18 to replay on it, use a PostgreSQL 16 image with --engine-image, or leave the option out and bfloo starts one.
```

The words after `and` say why that major is the one expected: `bfloo replays on PostgreSQL 16 unless
told otherwise`, `you asked for PostgreSQL 17` (`--engine-version`), or `bfloo/config.yaml says
PostgreSQL 17 for main` (the config's `version`, with a link to [every config
option](config.md)). When nothing said a major (the first of these) and the image runs a major the
Bfloo CLI works with, 15 to 18, the first step offers `--engine-version` with that major, which
replays on the image's own. When you or the config said the major, the step offers the image of
that major and leaving the option out only. When the image came from the config's `image`, there
is no option to leave out: the step says to write `version` beside `image` (after
`--engine-version`, when nothing said a major) or to change the `image`, and the problem links
[every config option](config.md). The Bfloo CLI reads the server's version as soon as it answers,
before your commands run, and removes the container it started. For an address
in `BFLOO_REPLAY_DATABASE_URL` the field is `address` (`127.0.0.1:55440/replay`, the host, the port
and the database, never a user or a password) and the step is `give a PostgreSQL 16 database in
BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.` [`bfloo gate`](gate.md) says the
same of its own database, naming the environment: `production runs PostgreSQL 17`. The exit code is
`4`, and with `--json` the problem has the kind `no_database`.

### Another run is using the throwaway database

```text
✗ bfloo review could not be made: another bfloo run is using the throwaway database

  address   127.0.0.1:55440/replay

  Next: give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.
```

Two runs given one address would see each other's tables and migrations. The second is refused
before it reads or runs anything, and the first is not disturbed; once the first ends, the address
is free again. The field is the host, the port and the database, never a user or a password. A
database the Bfloo CLI starts itself is its own to the run, so this never happens to one. The exit
code is `4`, and with `--json` the problem has the kind `no_database`.

### The throwaway database could not be locked

```text
✗ bfloo review could not be made: the throwaway database could not be locked

  why   127.0.0.1:54999 answered with an error: transaction blocks not allowed in statement pooling mode

  Next: check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.
```

A run on a database you gave never replays without the lock on it, so when the lock can't be taken
the run ends before the version is read and before any command runs. `why` is the reason in a short
phrase, as the server or the network gave it, with the host and port and never a user or a
password. Three things end here: the address can't be reached (`refused the connection`, or
`didn't answer in time`); the server refuses a setting the lock needs for its transaction, with
the words it gave (for example, a role that may not call `set_config`); or a pooler refuses the
transaction, as PgBouncer in statement mode does (the example). When the connection has advice of
its own, `Next:` says it first and then the choice to leave `BFLOO_REPLAY_DATABASE_URL` unset, as
for a refused connection:

```text
  Next: start PostgreSQL there, or check the host and port, or leave BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker.
```

For a database that does not exist the advice is `create it, or check the database's name`. With no
advice of its own, `Next:` is as in the example. The exit code is `4`, and with `--json` the problem
has the kind `no_database`.

### The throwaway database could not be read

```text
✗ bfloo review could not be made: the throwaway database could not be read

  why   127.0.0.1:55440 didn't answer in time, and a pooler may have no server connection free beside the one the run's lock holds

  Next: give the pooler a pool of two or more server connections for this database (PgBouncer's default_pool_size), or set BFLOO_REPLAY_DATABASE_URL to the database's direct address.
```

After the lock is taken, the run reads the server's version before any command runs. A transaction
pooler lends one server connection to the lock's transaction for the whole run, so a pooler whose
pool for this database is one server connection has none left for that read: the read waits until
the pooler's wait limit (PgBouncer's `query_wait_timeout`) and the pooler ends it, which the
Bfloo CLI reports as no answer in time. The example is what a run on that pooler gives. When the
read gets no answer in time right after the lock was taken through the same address, `why` adds
that a pooler may have no server connection free, and `Next:` gives the two ways out: a pool of
two or more server connections for the database, or the database's direct address. It is a
guess, as the Bfloo CLI cannot see the pooler's pool: a database that is simply slow to answer
says the same. A read that fails for another reason (a refused connection, a wrong password)
keeps its own words, and its `Next:` is the connection's own advice first, as for the lock above,
or else the one that says to check the address in `BFLOO_REPLAY_DATABASE_URL` or leave it unset.
A read that was connected and then ran past its time limit is not a host that did not answer. It
is said as `127.0.0.1:55440 answered, but a read did not finish in time`, with the advice to look in
`pg_stat_activity` and `pg_locks` for another session's lock or a busy server, or to check the
network, then run it again. A database the Bfloo CLI started itself takes no lock. A lock
that was lost while the read waited is said as [lost](#the-throwaway-databases-lock-was-lost)
instead. The
exit code is `4`, and with `--json` the problem has the kind `replay_failed`.
[`bfloo gate`](gate.md) says the same, headed by `bfloo gate could not be made`.

### The throwaway database's lock was lost

```text
✗ bfloo review could not be made: the throwaway database's lock was lost

  address   127.0.0.1:55440/replay
  why       the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it

  Next: run it again, and if the lock is lost again, set BFLOO_REPLAY_DATABASE_URL to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's idle_transaction_timeout).
```

The lock that keeps other runs off the throwaway database went while this run was replaying, so
another run may have replayed on the database meanwhile, and what this run read is no verdict. The
run stops at its next step and gives none, even when the migrate command that was running when the
lock went finished, and even when a command failed: the lost lock is what the error says, as the
failure may be another run's doing. `why` says how the loss was found out, and what that supports.
Either the lock's connection ended or failed while the run went on (the server, a pooler's idle
limit such as PgBouncer's `idle_transaction_timeout`, or the network ended it: the message does
not say which), or, before the outcome, the check could not confirm that the lock is still held
(the database said it is not, or gave no answer in time) though the connection had not said it
ended. For that second way `why` reads:

```text
  why       the check before the outcome could not confirm that the lock is still held (not held, or no answer in time), though its connection had not said it ended: a pooler's idle limit or the network may have dropped it
```

`Next:` says to run it again, and if the lock is lost again to set `BFLOO_REPLAY_DATABASE_URL` to
the database's direct address, or to raise the pooler's idle limit for transactions (PgBouncer's
`idle_transaction_timeout`), as those are the likely causes. The field is the host, the port and
the database, never a user or a password. The exit code is `4`, and with `--json` the problem has
the kind `replay_failed`. [`bfloo gate`](gate.md) says the same, headed by
`bfloo gate could not be made`.

### A command that runs too long

```bash
bfloo review --base main --migrate 'sleep 100' --time-limit 1
```

```text
✗ bfloo review could not be made: the migrate command failed at the base commit

  command   sleep 100
  commit    5c7c1ac (main)
  ended     past its time limit of 1 minute
  printed   nothing

  Next: make it finish sooner, or raise --time-limit.
```

The exit code is `4`.

### Other reasons a review could not be made

Each ends with exit code `4`, in the same shape: what failed, where and why in a few labelled
lines, and one step to take. A folder in no git repository:

```text
✗ bfloo review could not be made: this folder is in no git repository

  folder   .

  Next: run it inside the repository of the migrations.
```

A `--base` that names no commit. In a shallow clone (CI's default checkout), the step is to fetch
the full history instead: `in CI, fetch the full history (actions/checkout with fetch-depth: 0).`

```text
✗ bfloo review could not be made: 'nope' names no commit here

  ref      nope
  option   --base

  Next: git branch -a lists the branches, git log the commits.
```

Docker missing, with no `BFLOO_REPLAY_DATABASE_URL` set:

```text
✗ bfloo review could not be made: the throwaway PostgreSQL could not be started

  why     there is no docker on the PATH
  image   postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d

  Next: start Docker, or set BFLOO_REPLAY_DATABASE_URL to an empty PostgreSQL database.
```

A `BFLOO_REPLAY_DATABASE_URL` that points at a database that does not answer is said by the lock,
which is taken first ([the lock could not be taken](#the-throwaway-database-could-not-be-locked));
the problem has the kind `no_database`, as it does for any address the lock can't be taken on.

A file that cannot be written. The review itself was made and is printed first, so the error
starts `bfloo review could not write` and not `could not be made`:

```text
✗ bfloo review could not write /nope/c.md

  why   nothing is at that path

  Next: check that the folder exists and can be written to, then run it again.
```

When Docker's own output explains a failure (an image that cannot be pulled, a server that does
not answer), its last lines are shown under `The end of what Docker said`, as a failed command's
output is.

### A call that is wrong

```bash
bfloo review --base main --migrate x --time-limit 0 --comment a --record a
```

```text
✗ --time-limit must be a whole number of minutes from 1 to 35791, not '0'

✗ --comment and --record name the same file: the second would replace the first

  Next: bfloo review --help lists every option.
```

The error says the value it got, between single quotes, an empty one as `''`. A number with a minus
sign, such as `-1`, is a value too, and gets the same error. The exit code is `2`. With `--json`, a
wrong option, a wrong value or a missing required option is a problems document on stdout
(`invalid_option`, [JSON output](json.md)), and the exit code is the same.

### A Supabase project

A Supabase project's migrations lean on what the platform provides: a foreign key to `auth.users`,
a row-level security policy that calls `auth.uid()`, the roles `anon`, `authenticated` and
`service_role`. A plain PostgreSQL image has none of them, so such a migration cannot replay on it.
Give the review Supabase's own image, which does, and list only your own schema:

```yaml
databases:
  main:
    schemas: [public]
    version: 17
    image: supabase/postgres:17.12.0.002
```

```bash
bfloo review --base main --migrate 'supabase migration up --db-url "$DATABASE_URL"'
```

- `image` is the image the Bfloo CLI starts as the throwaway. Use the tag of the major your project
  runs, and pin it by digest in CI. The key says no major: the image must run the major the review
  replays on, here 17, which `version: 17` says (`--engine-version 17` says it without that key,
  and the Action's `engine-version` input too).
- The other way is the option, which wins over the key and needs no config key:
  `--engine-image supabase/postgres:17.12.0.002`.
- **A database you start yourself** from that image goes in `BFLOO_REPLAY_DATABASE_URL` as the
  image's own `postgres` database, never a database made inside the container, such as one made
  with `CREATE DATABASE replay`: the schemas of the platform, `auth` among them, are in `postgres`
  only, so a migration that refers to `auth.users` fails in another database (SQLSTATE `3F000`,
  schema does not exist). The emptiness check looks only at the schemas the config lists, so the
  platform's own tables in `auth` and the like do not count: keep those schemas out of `schemas`. Or
  leave the variable unset and let the Bfloo CLI start the image from the config's `image`.
- **In [the GitHub Action](github-action.md#inputs)** the migrate command is the `migrate` input,
  and the image is the config's `image`, which the Bfloo CLI starts (a digest can go in the key:
  `image: supabase/postgres@sha256:<digest>`). The runner needs Docker and the Supabase CLI (set
  it up in a step before the Action):

  ```yaml
  - uses: bfloo-crew/bfloo@v0.2.0
    with:
      migrate: supabase migration up --db-url "$DATABASE_URL"
  ```

  The `engine-image` input is the alternative to the key, not an addition: it starts the container
  itself and gives the review its address, so the config's `image` is then not used (the job
  log says so), and `engine-version: 17` takes the place of `version: 17`.

- `schemas: [public]` lists the schema your migrations make. The image holds tables of its own in
  `auth` and `vault`: they are in no listed schema, so the check that the database is empty does not
  count them, and they are never a change.
- The report's `Schemas` block lists the schemas the image has and the review did not compare,
  such as `auth`, `storage` and `vault`, and `supabase_migrations`, where Supabase's migration tool
  keeps its history, and the record's `schemas.not_compared` holds the same list. It is the list
  to go by.
- What your tables refer to in those schemas, a foreign key to `auth.users`, a column of a type
  made in `extensions`, is listed as [references not checked](#references-not-checked), so a pass
  says what it leaves to the platform.
- List every schema your migrations make: if they make one of their own besides `public`, add it,
  or a change that touches only it passes without a word.
- A review reads tables, columns, constraints, indexes and enum types. A row-level security policy
  or a function that calls `auth.uid()` is not read ([what a snapshot does not
  read](how-it-works.md#what-a-snapshot-reads)): the migration that holds it only has to run.
  A policy on a table of the platform's own, such as `storage.objects`, or one that calls
  `auth.jwt()`, is not among what has been checked to replay on the image.

A pull request that adds a `profiles` table, with a foreign key to `auth.users` and a `citext`
column, on a project that already has 18 such references, passes and says (the row of schemas not
compared is wrapped as a terminal 100 columns wide wraps it; a pipe prints it on one line):

```text
bfloo review · passed · no destructive or risky steps found in what was checked

  main 66fa02b ──▶ add-profiles 4f00ccd
  from where add-profiles branched off main

  Schemas
    ✓ compared (1)       public   (bfloo/config.yaml)
    – not compared (9)   auth · extensions · graphql · graphql_public · pgbouncer · realtime
                         · storage · supabase_migrations · vault

  1 change   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes

  + profiles   table added

  Replayed on PostgreSQL 17.12 (bfloo/config.yaml).

  References not checked, as their schemas are not compared: 2 this change adds, 18 more unchanged
    auth (1)
    └─ users
       └─ id
          └─ public.profiles.id   foreign key profiles_id_fkey

    extensions (1)
    └─ citext
       └─ public.profiles.handle   column type

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

The pull request comment says the same, below the rule under its groups, in two dropdowns, each
closed until opened: the references the change adds, grouped by what they refer to, and, in "What
was checked", the schemas not compared and how many references there are:

```text
<details>
<summary>2 new references into schemas not compared, 18 more unchanged</summary>

- **`auth.users.id`**
  - foreign key `profiles_id_fkey` on column `public.profiles.id`
- **`extensions.citext`**
  - the type of column `public.profiles.handle`

</details>

<details>
<summary>What was checked: 1 of 10 schemas, on PostgreSQL 17.12</summary>

#### 1 schema compared

- `public`

#### 9 schemas not compared

- `auth`
- `extensions`
- `graphql`
- `graphql_public`
- `pgbouncer`
- `realtime`
- `storage`
- `supabase_migrations`
- `vault`

#### 20 references into schemas not compared

- 2 new in this change, listed in the dropdown above
- 18 unchanged

…
</details>
```

### A Neon database

Neon makes a branch of a database in seconds, so each pull request can have its own throwaway
database. Keep one branch whose database was never migrated, and make each run's branch from it:
a branch is a copy of its parent, so a parent with tables in the schemas the config lists makes a
branch the review refuses as not empty. For each pull request:

1. Make a branch from that empty parent (Neon's console, its CLI, its API or its GitHub Action all
   do), named for the pull request.
2. Read the branch's direct connection string, and give it in `BFLOO_REPLAY_DATABASE_URL`.
3. Run the review.
4. Delete the branch, as the last step, even when the review failed.

Neon's own documentation has the commands for steps 1, 2 and 4; they are Neon's, and may change.
Step 3, with the address of the branch:

```bash
BFLOO_REPLAY_DATABASE_URL='postgres://<user>:<password>@ep-quiet-wind-123456.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full' \
  bfloo review --base main --migrate 'npx drizzle-kit migrate'
```

- **Use the branch's direct address,** the host without `-pooler` in its name. The Bfloo CLI holds
  a lock on the database for the whole run, in a transaction on a connection of its own, so that
  two runs never replay on one database. Neon's pooled address is a transaction pooler, which
  lends a server connection for as long as a transaction lasts, so the lock is expected to hold
  there too. The Bfloo CLI's tests ran the lock through PgBouncer in transaction mode and do not
  run Neon's pooler, so the direct address is the one to give. Many migrate tools need it
  anyway, as they take session-level advisory locks, which a transaction pooler does not keep
  (Neon's documentation tells to use a direct connection for schema migrations): when your
  migrate command fails on a pooled address, the error says so
  ([the hint](#a-migrate-command-that-fails)).
- **`sslmode=verify-full`**, as for any address on another machine: an address that asks for TLS
  without checking the server is refused ([why](config.md#tls)).
- The review replays on the major the branch runs, when nothing else names one, as for any
  database you give. One that is not 15 to 18 is refused.
- The Bfloo CLI leaves the tables your migrations made in the branch: delete the branch when the
  pull request's run ends, and make a new one for the next.

## See also

- [Writing a migrate command](migrate-command.md): what `--migrate` must do.
- [Findings](findings.md): every finding, and the safe way to write the step.
- [How it works](how-it-works.md): the replay and the comparison.
- [`bfloo gate`](gate.md): the same replay in a deploy pipeline, checked against a real database.
  It names its start `--deployed`, the commit running on the target, used as given, where this
  command's `--base` is a pull request's base and the replay starts at the merge base.
- [The GitHub Action](github-action.md): `bfloo review` on every pull request.
- [JSON output](json.md) and [Exit codes](exit-codes.md).
