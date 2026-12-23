# Writing a migrate command

`bfloo review` and `bfloo gate` do not know your migration tool. You give them a command,
`--migrate`, that applies your migrations to the database named by a variable, and they run it for
you, twice, on a throwaway database. This page lists what that command must do, then shows one for
each common tool. If your command meets every rule below, the Bfloo CLI can use it.

## The rules

1. **It runs in the root of a checkout of committed files.** The command is run by the system's
   shell, with the temporary checkout's root as its working folder, not the folder you ran
   `bfloo` in. A project in a subfolder (a monorepo) must change folder itself:
   `--migrate 'cd packages/api && npx prisma migrate deploy'`. Only files git tracks are there:
   no untracked files, no `.env` that is not committed, and no `node_modules`.
2. **It reads the database address from one variable.** The variable is `DATABASE_URL`, or the one
   you name with `--url-variable`. The Bfloo CLI sets it to the throwaway database's address,
   whatever it held in your shell. For a database the Bfloo CLI starts, the address
   [ends with `?sslmode=disable`](#a-tool-that-asks-for-tls-or-rejects-sslmode). The libpq
   variables (`PGHOST`, `PGDATABASE`, `PGPASSWORD` and the others that start with `PG` and a
   capital) are removed, so your tool cannot reach your own database through them. Everything else in your shell's environment is passed on by
   `bfloo review`. At `bfloo gate` the command is given only the variables
   [listed and named there](gate.md#what-your-commands-are-given): a small environment, and the
   ones you name with `--pass-env`. A command that needs `NPM_TOKEN` to install its dependencies
   gets it with `--pass-env NPM_TOKEN`, and a variable the target's connection reads is never given.
3. **It needs nothing that is not committed.** Dependencies are not installed: use `--install`,
   such as `--install 'npm ci'`, which runs first in each checkout, and has the same time limit.
4. **It builds the whole schema from nothing at the base.** The throwaway database is empty when
   the first run starts, so the migrations at the base commit must create everything the base
   has.
5. **It applies only what is new.** It runs at the base commit, and then again at the head commit,
   on the same database. The second run must apply only the migrations the pull request added, and
   not fail on the ones already applied. Tools that record what they applied in a table of their
   own do this by themselves. A script of your own must do the same. The bookkeeping tables of
   the common tools are left out of the comparison.
6. **It exits with code 0 on success,** and with another code on any failure. Any other code
   stops the run.
7. **It does not read the terminal.** Its standard input is closed. A command that asks a question
   gets an end of input at once.
8. **It ends within the time limit.** Each command, `--install` included, may run `--time-limit`
   minutes (10 when left out, up to 35791). At the limit the command and everything it started
   are killed, and the run stops.
9. **It runs on the major version the replay is meant for.** For `bfloo gate`, it is your
   database's own (PostgreSQL 15 to 18); for `bfloo review`, the one `--engine-version` or the
   config's `version` names, else that of the database in `BFLOO_REPLAY_DATABASE_URL`,
   else PostgreSQL 16
   ([which major a review replays on](review.md#which-postgresql-major-it-replays-on)).
   The default throwaway database is that major without extensions. If your migrations need
   extensions, name an image that has them with `--engine-image` or the config's `image`, or give
   your own database in `BFLOO_REPLAY_DATABASE_URL`, either of them of that major: the Bfloo CLI
   reads the server's version before your command runs and stops on another major version, saying,
   for example,
   `the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise`.
   While `BFLOO_REPLAY_DATABASE_URL` is given, the Bfloo CLI keeps one connection open on that
   database, so a migrate command that drops it fails with "being accessed by other users".
10. **It makes something to compare.** Run at the base commit and at the head commit, it must make
    at least one table or enum type in the schemas the config lists, or one of those schemas
    itself, a migration tool's own table included when it is kept in one of them. A command that
    ends with exit code 0 and made none is not a pass, as there is nothing to compare: see
    [A migrate command that made no tables](#a-migrate-command-that-made-no-tables).

## What you see when it fails

The run stops, with exit code 4. The error names the command (`install` or `migrate`), the
commit it ran at, how it ended, and the last 20 lines of its output (standard output and standard
error together), then what to do:

```text
✗ bfloo review could not be made: the migrate command failed at the base commit

  command   bun run scripts/nope.ts
  commit    5c7c1ac (main)
  ended     exit code 1

  The end of its output
  │ error: Module not found "scripts/nope.ts"

  Next: run the command in a clean checkout of main to see why.
```

`bfloo gate` calls the first commit "the deployed commit" in these messages, as in `the migrate
command failed at the deployed commit`.

In a project's first pull request with migrations, the base has none to run, and a command that
fails there for that reason does not stop the run: the Bfloo CLI takes the base as an empty
database. See [When the base has no migrations yet](#when-the-base-has-no-migrations-yet).

A command that runs too long ends `past its time limit of 1 minute`, and one that a signal ended
ends `a signal (SIGKILL)`; for the time limit, the step says how to raise `--time-limit`. A command
that printed nothing has the line `printed   nothing` and no output block.
The Bfloo CLI keeps the last 64 KB of the output. The throwaway database's address and password
are replaced by `***` wherever they appear in it.

### A tool that asks for TLS, or rejects `sslmode`

The PostgreSQL the Bfloo CLI starts does no TLS: it listens on `127.0.0.1` only, so nothing
crosses a network. A migrate tool whose driver asks for TLS when the address says nothing could
not connect to it, so the address the Bfloo CLI gives a command for a database it started always
ends with `?sslmode=disable`, and has no other query. So does the one the GitHub Action gives for a
database it started from its `engine-image` input:

```text
postgresql://postgres:<password>@127.0.0.1:<port>/postgres?sslmode=disable
```

This form is kept: a change to it is announced in the changelog. Your command needs no `sslmode`
of its own. If you named another variable with `--url-variable`, use its name in place of
`DATABASE_URL` below.

- **Tools that ask for TLS by default**, such as dbmate and golang-migrate, connect with this
  address as it is ([their commands](#dbmate-and-golang-migrate)).
- **A database you gave** in `BFLOO_REPLAY_DATABASE_URL` is passed to your command exactly as you
  wrote it, with nothing added. If it does no TLS and your tool asks for TLS by default, add
  `?sslmode=disable` to it yourself.
- **A command that adds its own parameters** to the address must join them with `&`, because the
  address already has a `?`: `"$DATABASE_URL&x-migrations-table=my_migrations"`.
- **A command that already adds `?sslmode=disable`** must stop doing so. The address would have it
  twice, and dbmate, for example, then fails with
  `wrong value for "sslmode": "disable?sslmode=disable" is not supported`.
- **A tool that rejects `sslmode`** in an address needs it cut off. This does so in `sh` and in
  `bash`, and leaves an address without it, such as one you gave, as it is:

  ```bash
  --migrate 'DATABASE_URL="${DATABASE_URL%\?sslmode=disable}" your-tool up'
  ```

  Keep the backslash wherever you write the command: it makes `?` a plain character in the pattern.

For a tool not named here, its own documentation says whether its address takes `sslmode`.

### When the address is a transaction pooler

Many migrate tools need a direct address to the database, not a transaction pooler's. A
transaction pooler lends a server connection for one transaction at a time and keeps no session,
and many migrate tools take session-level advisory locks, so that two migrations never run at
once. A session lock is gone when the pooler lends the connection to another transaction, so such
a tool's protection against two migrations at once does not work through the pooler. Neon's and
Supabase's own documentation tell to use a direct connection (Supabase also names its session
pooler) for schema migrations; the Bfloo CLI read them on 2026-11-28 and did not run either
service.

When your migrate command fails (not the install command), and `BFLOO_REPLAY_DATABASE_URL` holds
an address the Bfloo CLI recognises as a transaction pooler, the error's `Next:` line says so and
asks for the database's direct address:

```text
  Next: run the command in a clean checkout of main to see why. The address in BFLOO_REPLAY_DATABASE_URL is Neon's pooled host, a transaction pooler, which keeps no session, and many migrate tools take session-level advisory locks, which need one. Give the database's direct address there.
```

It shows for Neon's pooled host (a host ending in `.neon.tech` whose first label ends with
`-pooler`, named `Neon's pooled host`) and for Supabase's shared transaction pooler (a host ending
in `.pooler.supabase.com` on port `6543`, named `Supabase's pooler on port 6543`, whose sentence
asks for the direct address or the session pooler, the same host on port `5432`, as Supabase's
direct address is IPv6 only, which GitHub's hosted runners lack). It is not shown for Supabase's
session pooler (port `5432`), which keeps a session, for Supabase's dedicated pooler (the host
`db.<project>.supabase.co` on port `6543`), nor for any other pooler, such as a PgBouncer of your
own: none is recognised. It is a pointer, not a finding: the hint shows whatever way the command
failed, a time limit and a signal included, and a command that only was interrupted gets none.
With `--json` it is in the same `Next:` words of the problem's `message`, and there is no field
for it. The recognition reads the host and the port alone, as the address is written; the Bfloo
CLI's tests did not run Neon's pooler or Supabase's.

## A migrate command that made no tables

A command that ends with exit code 0 but makes nothing the Bfloo CLI reads in the schemas compared
(the ones the config lists), at the base commit and at the head commit alike, stops the run with
exit code 4. What counts as made there is a table, an enum type, or the schema itself when the
command created it. A migration tool's own table, such as `schema_migrations` or
`_prisma_migrations`, counts as a table when it is kept in one of those schemas. A schema the
database already had before the command ran never counts, `public` included, as every new
PostgreSQL database has it. Nor does an enum type it already held. For `bfloo gate`, the base commit
is the deployed commit.

```text
✗ bfloo review could not be made: the migrate command made no tables

  command   true
  commits   main bd31f06 and change cd1e642
  ended     exit code 0 at both

  Next: check that the command runs your migrations on the database in DATABASE_URL.
  See what a migrate command must do: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/migrate-command.md
```

`bfloo gate` says the same, as `bfloo gate could not be made`, after it reads your target. The
variable in the step is the one the run gave the address in: `DATABASE_URL`, or the name
`--url-variable` gave. With `--json` the problem has the kind `replay_failed`.

When the command made a schema that the config does not list, and nothing in the schemas compared,
the error says so in a `made` line and its next step is about the config, as the command ran. Here
the config lists `public`, and the migrations make the schema `drizzle`, where Drizzle keeps its own
table:

```text
✗ bfloo review could not be made: the migrate command made no tables

  command   npx drizzle-kit migrate
  commits   main bd31f06 and change cd1e642
  ended     exit code 0 at both
  made      schema drizzle, which the config does not list

  Next: the command ran, but made nothing in the schemas the config lists (public). Check that it found your migrations. If they make things in drizzle, list it under schemas in bfloo/config.yaml.
  See what a migrate command must do: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/migrate-command.md
```

Several such schemas are listed in the `made` line, and the next step names them all. If your
migrations make things in that schema, list it under `schemas` and run again. Listing a schema
makes the Bfloo CLI compare it: for `bfloo gate`, a table that production holds there and your
migrations never make is drift. If it is only where your tool keeps its own table, first check that
the command found your migrations (the usual causes are below). Listing it ends the error, but from
then on the tool's own table counts as made, so this check no longer tells a command that found no
migrations from one that did; do it only for a project whose migrations make nothing the Bfloo CLI
reads yet.

A run in which none of the schemas the config lists exists in the databases it read (a name
misspelt, or a command that made nothing while the config lists a schema nobody made) is refused
first, as a problem of the config (exit code 4, for `bfloo review` and `bfloo gate`), naming the
schemas listed. This error comes after it.

Without this, a command that does nothing would end the review as `passed`, and so would every
later one. The usual causes:

- **The command reads another variable.** Your tool takes its address from `POSTGRES_URL` or
  `DB_URL`, and the Bfloo CLI gave the address in `DATABASE_URL`: the tool migrated whatever that
  other variable named, or nothing. Give `--url-variable` the name your tool reads, or set the
  tool's own variable from `DATABASE_URL` in the command:
  `--migrate 'POSTGRES_URL="$DATABASE_URL" npm run migrate'`.
- **The command only generates files.** `prisma migrate dev`, `drizzle-kit generate` and
  `rails generate migration` write migration files and apply none. Use the command that applies
  them (`prisma migrate deploy`, `drizzle-kit migrate`, `rails db:migrate`).
- **The command runs where there are no migrations.** A monorepo project in a subfolder needs a
  `cd` first (rule 1), and a command that reads a folder that is not committed finds it empty.
- **A guard that skips the tool at both commits.** Its path is misspelt, or git failed inside it:
  see [When the base has no migrations yet](#when-the-base-has-no-migrations-yet).
- **The tables are in a schema the config does not list.** The Bfloo CLI reads the schemas in
  `schemas` and no others: add the schema the migrations make their tables in. A tool that keeps
  its own table in a schema of its own (Drizzle's `drizzle`) does not make a table in the schemas
  compared by that alone: the error names that schema in its `made` line. List it only if your
  migrations make things in it: listing it for the tool's table alone ends the error, but this
  check then no longer tells a command that found no migrations from one that did.
- **The migrations make nothing the Bfloo CLI reads.** It reads tables, columns, constraints,
  indexes and enum types. A project whose migrations only create views, functions, domains or
  roles has nothing for it to read, and this error says so. A migration that makes an enum type or
  a schema is not this: see below.

A first migration is not this error: nothing at the base commit and a table, an enum type or a
schema at the head commit passes. A migration that makes only an enum type is reviewed like any
change, with the type listed as added (`enum-added`). A migration that makes only a schema passes
with no change listed, as the comparison does not look at schemas themselves; the record's
`schemas.compared` names the schema, so the run is not empty. Neither is tables at the base and
none at the head this error, which is a change like any other, with its findings
(`table-dropped`). For `bfloo gate`, read the deployed commit for the base commit.

## When the base has no migrations yet

In a project's first pull request with migrations, the base commit has none. `bfloo review` runs your
`--install` and `--migrate` commands there first (`bfloo gate` runs them at the deployed commit), and
many tools end with an error when their migrations folder or their lock file is not there.

**The Bfloo CLI takes that base as an empty database, and you write nothing.** The run goes on, and
passes or fails on what it finds. The report says it under its first lines:

```text
  • main has no migrations yet: compared with an empty database
```

A gate names its deployed commit in that line, as its other lines do. The pull request comment has
a note box with the same words, and the JSON record has `run.base_taken_as_empty`, `true`. A run
whose base command ends well with nothing, such as a guard that skips the tool, or Prisma, which
exits with code 0 when it finds no migrations, has no such line: nothing failed.

It does this when all of these are true:

- The install or the migrate command ended with an exit code at the base commit. A command that ran
  past its time limit, or that a signal ended, stops the run.
- The base commit has no migration file, and the head has at least one. A migration file is a
  `.sql` file anywhere, or a file in a folder whose name has `migrat`, `drizzle`, `alembic` or
  `changelog` in it. A file whose name starts with a dot, such as `.gitkeep`, and `__init__.py` are
  not counted.
- The failed command made no table in the schemas compared, no enum type, and none of the schemas
  the config lists. A migration tool's own table, such as `schema_migrations`, is not counted.

If the head's command fails too, the run stops with the head's own error. Its next step has one more
sentence, which names the step that failed at the base (`The install command` when that was the
install command) and the exit code it ended with. Here the head is the branch `add-users`:

```text
  Next: run the command in a clean checkout of add-users to see why. The migrate command failed at main too (exit code 3), which has no migrations yet: anything it made there is still in the throwaway database.
```

### When the Bfloo CLI cannot tell

When one of those is not true, the failure stops the run with exit code 4, as any failed command
does. Two cases are common:

- **A file that looks like a migration is already in the base.** In a repository with several
  projects, another project's `.sql` file is in the base, so the base does not look like one with no
  migrations. The error is the one above, whose next step is only
  `Next: run the command in a clean checkout of main to see why.`
- **The failed command made something first.** A script that creates a table and then ends with an
  error is one, and so is a script that makes an enum type, or a schema the config lists, first.
  Its error says that the base may have no migrations:

```text
✗ bfloo review could not be made: the migrate command failed at the base commit

  command   bun run scripts/setup.ts
  commit    258d270 (main)
  ended     exit code 1

  The end of its output
  │ setup failed: no migrations folder

  Next: run the command in a clean checkout of main to see why. If these are your first migrations, main has none to run yet.
  See what to do when the base has no migrations yet: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/migrate-command.md#when-the-base-has-no-migrations-yet
```

For both, use the guard below.

### The guard

Run the migrate tool only when the project has had a migration, and the install command only when
its lock file is there. Write the path of your migrations in place of `drizzle/*.sql`
([the path for each tool](#the-path-to-write)):

```bash
bfloo review --base main \
  --install 'if [ -f package-lock.json ]; then npm ci; fi' \
  --migrate 'if [ -n "$(git log -1 --format=%h -- "drizzle/*.sql")" ]; then npx drizzle-kit migrate; fi'
```

In the GitHub Action, the same two commands go in `install` and `migrate`. A block (`|-`) needs no
escaping:

```yaml
- uses: bfloo-crew/bfloo@v0.2.0
  with:
    install: |-
      if [ -f package-lock.json ]; then npm ci; fi
    migrate: |-
      if [ -n "$(git log -1 --format=%h -- "drizzle/*.sql")" ]; then npx drizzle-kit migrate; fi
```

The guard asks git whether any commit, up to the one that is checked out, changed a file with that
path. At a base before the first migration the answer is empty, and the tool is skipped. From the
commit that adds the first migration on, the tool runs. So once the base branch has a migration, the
guard changes nothing, and it can stay.

For another install command, test for the file it reads, such as `Gemfile` for `bundle install` or
`requirements.txt` for `pip install -r requirements.txt`.

**Do not test for the folder** (`[ -d drizzle ]`). When a later pull request moves the folder, that
test skips the tool at the head, and the review passes with no changes, whatever the moved
migrations do. The guard on git's history still runs the tool there, as if there were no guard:
dbmate and Drizzle then end with an error that shows the mistake. Prisma does not: `prisma migrate
deploy` ends with exit code 0 when it finds no migrations, with a guard or without one. If you move
Prisma's folder, check that the command still finds it.

### The path to write

In a git path, `*` also matches across folders, so one path covers the folders below it.

| Tool            | Where its migrations usually are         | The path to write         |
| --------------- | ---------------------------------------- | ------------------------- |
| Drizzle         | `drizzle/0000_name.sql`                  | `drizzle/*.sql`           |
| Prisma          | `prisma/migrations/<name>/migration.sql` | `prisma/migrations/*.sql` |
| Rails           | `db/migrate/<timestamp>_name.rb`         | `db/migrate/*.rb`         |
| dbmate          | `db/migrations/<timestamp>_name.sql`     | `db/migrations/*.sql`     |
| golang-migrate  | the folder you give to `-path`           | `db/migrations/*.sql`     |
| Django          | `<app>/migrations/0001_initial.py`       | `*/migrations/0*.py`      |
| Plain SQL files | the folder your script reads             | `migrations/*.sql`        |

For another tool or another folder, write the path of the files your tool runs. It must not match a
file that is there before the first migration, such as `.gitkeep` or `__init__.py`.

The path is read from the folder the command is in. In a monorepo, put the `cd` inside the guard and
write the path from the root of the checkout. A base where the project's folder is not there yet
then skips the tool, instead of failing on the `cd`:

```bash
--migrate 'if [ -n "$(git log -1 --format=%h -- "packages/api/db/migrations/*.sql")" ]; then cd packages/api && dbmate up; fi'
```

If the path is misspelt, or git itself fails, the tool is skipped at both commits, and the run ends
with [`the migrate command made no tables`](#a-migrate-command-that-made-no-tables). A shallow clone
does not cause this.

### What to know before you rely on it

- **Moving the folder and changing the command in one pull request.** The base has no migration at
  the new path, so the tool is skipped there, and every table reads as added.
- **What was tried.** Reviews with dbmate 2.38.2, Drizzle (drizzle-kit 0.31.11) and Prisma 7.10.1,
  on 2026-12-04: the tool and its migrations both new, the tool there without the folder, and a
  folder with only `.gitkeep`. With the guard, all of them passed. The other tools in the table were
  not run this way.

## One command for each tool

Each of these shows the command, and what the tool's own documentation says it does. Check them
against the version of the tool you use.

### Drizzle

```bash
bfloo review --base main --install 'npm ci' --migrate 'npx drizzle-kit migrate'
```

`drizzle-kit migrate` runs the SQL files of your migrations folder that the database's migration
log does not list yet. It takes the connection from `drizzle.config.ts` and has no option for it
on its command line, so the config must read the variable
([Quick start with Drizzle](quick-start-drizzle.md) goes from here to a gate in the deploy job):

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! }
});
```

The migration log is a table, `__drizzle_migrations`, which Drizzle keeps in its own schema,
`drizzle`. The config does not list that schema, so the Bfloo CLI never reads it. A first
migration that makes nothing in the schemas you list ends with
[the error that names the schema](#a-migrate-command-that-made-no-tables). Listing `drizzle` ends
it: the log is a table of a migration tool, which every comparison leaves out, so it adds nothing
to compare, but it does count as made, so from then on this check no longer tells a command that
found no migrations from one that did. List it only for a project whose migrations make nothing
else the Bfloo CLI reads yet.

drizzle-kit skips a migration whose time in the journal (`drizzle/meta/_journal.json`) is older
than the newest one the database already holds, with no error. The review then shows no change for
it, and a deploy that runs the same command would skip it too. The review was run this way with
drizzle-kit 0.31.11.

### Prisma

```bash
bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate deploy'
```

`prisma migrate deploy` applies the migrations that are pending, and no others, and does not
generate the client or use a shadow database. It was run this way with Prisma 7.10.1 and 6.19.3.
Prisma 5 has the same command and was not run. It is for Prisma 7 and 6: Prisma 8 has no
`prisma migrate deploy`, `prisma db migrate` replaces it, and the Bfloo CLI has not been run with
Prisma 8. `npm install prisma` has installed Prisma 8 since 22 December 2026, so keep `prisma@7` in
a project that follows this page ([Quick start with Prisma](quick-start-prisma.md) goes from here to
a gate in the deploy job).

The tool must read the variable. In Prisma 5 and 6, the `datasource` block of `schema.prisma`
reads `url = env("DATABASE_URL")`. In Prisma 7 the address is set in `prisma.config.ts`, which
`prisma init` of 7.10.1 names `prisma7.config.ts`:

```ts
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  datasource: {
    url: env('DATABASE_URL')
  }
});
```

Prisma 7 does not load `.env` files by itself, which suits the replay: the address comes from the
variable. The migration table, `_prisma_migrations`, is left out of the comparison.

### Rails

```bash
bfloo review --base main --install 'bundle install' --migrate 'bin/rails db:migrate'
```

`bin/rails db:migrate` runs the migrations that have not been run yet, and then updates
`db/schema.rb`; that file is changed in the temporary checkout, which is removed. Rails merges
`config/database.yml` with `DATABASE_URL`, and where both say something, `DATABASE_URL` wins,
unless `database.yml` sets a `url` key: with one, Rails ignores `DATABASE_URL`, and the replay
would not reach the throwaway database. The tables `schema_migrations` and
`ar_internal_metadata` are left out of the comparison.

### dbmate and golang-migrate

Both are one program, which must be on the `PATH` of the machine that runs the review: they need no
`--install`. With dbmate, whose migrations are in `db/migrations` unless you say otherwise:

```bash
bfloo review --base main --migrate 'dbmate up'
```

[Quick start with dbmate](quick-start-dbmate.md) goes from here to a gate in the deploy job.

`dbmate up` also writes `db/schema.sql` with `pg_dump` when it finds one. A missing `pg_dump` does
not stop a review or a gate, so `--no-dump-schema` is not needed.

With golang-migrate, which is told the folder and the address:

```bash
bfloo review --base main --migrate 'migrate -path db/migrations -database "$DATABASE_URL" up'
```

Both were run this way with dbmate 2.38.2 and golang-migrate 4.20.1. The table each keeps its
record in, `schema_migrations`, is left out of the comparison. For what the address holds, see
[A tool that asks for TLS, or rejects `sslmode`](#a-tool-that-asks-for-tls-or-rejects-sslmode).

### Django

```bash
bfloo review --base main --install 'pip install -r requirements.txt' --migrate 'python manage.py migrate'
```

`python manage.py migrate` runs every migration that is not applied yet and records each. Django
does not read a database address from an environment variable by itself: your `settings.py` must
do it, with `os.environ` or a package such as `dj-database-url`, so that `DATABASES` points at
`DATABASE_URL`. Commit that change before you run a review: the settings are read from the commits,
and the base needs it too, so it goes in on a pull request of its own first. The table
`django_migrations` is left out of the comparison.

`pip` and `python` are the ones on your `PATH`. On your own machine, activate the project's virtual
environment before you run the command. `pip` then installs into that environment twice: the base's
packages first, then the head's on top of them.

### Plain SQL files and a script

If you apply SQL files with a script of your own, the script has to do what a tool does: keep a
record of the files applied, and apply only the others. This script, in a project that has `bun`,
applies the files of `migrations/` in name order and records each in `schema_migrations`, a name
that the comparison leaves out:

```ts
// scripts/migrate.ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const url = process.env.DATABASE_URL;
if (url === undefined || url === '') {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const sql = new Bun.SQL(url);
await sql.unsafe('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
const done = new Set((await sql`SELECT name FROM schema_migrations`).map((row) => row.name));

const folder = join(import.meta.dir, '..', 'migrations');
for (const file of readdirSync(folder).sort()) {
  if (done.has(file)) continue;
  await sql.unsafe(readFileSync(join(folder, file), 'utf8'));
  await sql`INSERT INTO schema_migrations (name) VALUES (${file})`;
  console.log(`applied ${file}`);
}
await sql.close();
```

```bash
bfloo review --base main --migrate 'bun run scripts/migrate.ts'
```

Any language does, as long as the script follows the rules above. A script that is not committed
is not in the checkout.

## See also

- [`bfloo review`](review.md) and [`bfloo gate`](gate.md): the commands that run it.
- [How it works](how-it-works.md): what the replay does with the database.
- [Getting started](getting-started.md): a first review from start to finish.
