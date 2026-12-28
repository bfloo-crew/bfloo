# How the Bfloo CLI works

This page explains what `bfloo review` and `bfloo gate` do between your command and their report,
and what they never do. Read it to know what a finding is based on, and what the Bfloo CLI cannot
see.

## The replay

The Bfloo CLI does not read your migration files. It runs your own migrate command (see
[the migrate command](migrate-command.md)) and looks at the database that results:

1. It finds the commit the replay starts from, which the two commands name differently. For
   `bfloo review`, it is the commit where the head branched off `--base` (`git merge-base`), so the
   review shows what the pull request adds, not what the base branch gained meanwhile. For
   `bfloo gate`, it is `--deployed`, the commit running on the target, used as given.
2. It checks that the throwaway database holds no tables in the schemas the config lists (the ones
   compared). It refuses to replay on a database that does, because your migrations would run on
   someone's data, and names every table it found. A table in another schema, such as one a
   platform keeps for itself, is not looked for: the guard covers the schemas compared only. It
   also reads the server's version, in full (`16.16`), before any of your commands runs, and
   refuses a major version other than the one the replay is meant for: the database's own for
   `bfloo gate`; for `bfloo review`, the one `--engine-version`, the config's `version` or the
   database given names, else 16
   ([which major a review replays on](review.md#which-postgresql-major-it-replays-on)), so a change
   is judged by the PostgreSQL it will meet. The version is shown in
   the report (`Replayed on PostgreSQL 16.16.`) and kept in the record as `engine_version`.
3. It checks out that commit and the head in two temporary git worktrees, so your working folder is
   not touched. The worktrees hold the repository's own files only: git submodules are not checked
   out, so a migration inside one is not run, and the report says so when a commit has any
   (`submodules` in the record). The worktrees that an earlier, interrupted run left are removed
   first, but never those of a run that may still be going in another container or on another
   machine ([what a run removes](review.md#what-it-reads-and-writes)).
4. In the first checkout it runs your `--install` command, if you gave one, then your `--migrate`
   command. It reads a snapshot of the database. When that commit holds no migration file yet and
   the head holds some, and a command fails there with an exit code having made no table in the
   schemas compared, no enum type and none of the schemas the config lists, the commit is taken as
   an empty database, and the report says so
   ([when the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet)).
5. In the head checkout it runs the same commands on the same database. Your migration tool sees
   what the base left, so it applies only the migrations the pull request added. It reads a second
   snapshot.
6. It compares the two snapshots, and judges the difference. If neither snapshot holds a table, an
   enum type or a migration tool's own table in the schemas compared, and your migrate command made
   none of those schemas itself (a schema or an enum type the database already had does not
   count), it made nothing to compare, and the run could not be made
   ([why](migrate-command.md#a-migrate-command-that-made-no-tables)).

The commands of `bfloo review` run with your shell's environment, less every variable that starts
with `PG` and a capital letter (`PGHOST`, `PGPASSWORD`, and the rest), so a tool that connects
through libpq cannot reach your own database by mistake. The commands of `bfloo gate` start from a
small environment instead (`PATH`, `HOME`, `LANG`, `CI` and a few more, and the variables you name
with `--pass-env`), because the environment a deploy is decided in may hold what deploys; it never
gives them the variables the target's connection reads either
([what your commands are given](gate.md#what-your-commands-are-given)). For both, the throwaway's
address is added in the variable named by `--url-variable` (`DATABASE_URL` when left out). Each
command may run as long as `--time-limit` allows, 10 minutes when left out.

The throwaway database is one of two:

- The one at the address in `BFLOO_REPLAY_DATABASE_URL`, if you set it. It must be empty in the
  schemas compared and separate from your target. The Bfloo CLI leaves it as the migrations made it.
- Otherwise a PostgreSQL the Bfloo CLI starts with Docker (`--engine-image`, else the config's
  `image`, else the pinned image of the major the replay needs: for a review the one it replays
  on, 16 unless told otherwise
  ([`review`](review.md#which-postgresql-major-it-replays-on)); your database's major for a gate).
  It listens on `127.0.0.1` only, with a password made for the run, does no TLS (the address it
  gives your command says so, with `?sslmode=disable`), and is removed when the run ends by itself
  (a run that is interrupted leaves it for a later run to remove).

A gate replays in the encoding its target is in, because a text constant is stored as the bytes of
its database's encoding and the gate compares what is stored. A review compares two replays on one
database, so it asks nothing of the encoding
([the gate's page](gate.md#what-it-reads-and-writes) has the rest).

### A merged migration removed or edited

A migration tool remembers which migrations a database has run, and skips them. So when a pull
request removes or edits a migration that is already merged, nothing happens to a database that ran
it, and the replay, which runs the base's migrations first, sees no change either. The Bfloo CLI
finds these files by comparing the two commits, and warns:

```text
  ⚠ 1 migration that main has is removed here
      db/migrations/20260105120000_drop_phone.sql
    A database that ran it keeps what it did. To undo it, add a new migration.
```

It is a warning only: the outcome and the exit code stay the same, because there are good reasons to
do it, such as rolling a deploy back, squashing old migrations into one, or removing a migration
that was never deployed.

A file counts when the base has it, the head has removed or edited it, and it is a migration with a
number:

- It is a `.sql` file, or a file in a folder whose name holds `migrat`, `drizzle`, `alembic` or
  `changelog`.
- Its name starts with a number, with or without a `v` before it: `0001_init.sql`, `V2__add.sql`,
  `20260105_add.rb`. For a file named `migration.sql`, as Prisma's are, the name of its folder does.
- It does not end in `.json` or `.down.sql`.

What to know about the rule:

- A migration moved or renamed with its content unchanged is not warned of, as long as the new place
  still makes it a migration file.
- An edit is any difference in the file, a comment or a space included.
- A numbered `.sql` file that is no migration, such as a numbered seed file, counts too.
- In a repository with several databases, each run lists the files of all of them: a file's name
  does not say which database it is for.
- Files with no number are not covered: most of Alembic's, and those of Liquibase and Sqitch.

## What a snapshot reads

A snapshot is the structure of a database, read from PostgreSQL's catalogs, in memory. The Bfloo
CLI checks what a snapshot reads and nothing else. Each report says so in two lists, `Checked` and
`Not checked`, and each name below is a word of one of them. The record writes a name with
underscores for spaces: `enum types` is `enum_types`.

Anything that is not under `Checked` is not checked, whether a name lists it or not.

### Checked

| Name        | What it covers                                                          |
| ----------- | ----------------------------------------------------------------------- |
| tables      | plain and partitioned tables, and their partitions                      |
| columns     | the type, default, NOT NULL, identity, generation and collation of each |
| constraints | primary key, unique, foreign key, check and exclusion constraints       |
| indexes     | the indexes of tables, not those of materialized views                  |
| enum types  | the labels and their order                                              |

A snapshot also reads a partition's parent and bound, and the key a partitioned table is split by
(its strategy, columns, operator classes, collations and expressions). For a column it reads
whether PostgreSQL has checked what is already there (a `NOT NULL` added `NOT VALID`, PostgreSQL 18
and later) and whether the column is stored or virtual (PostgreSQL 18 and later). For a constraint
it reads whether PostgreSQL enforces it (`NOT ENFORCED`, PostgreSQL 18 and later) and whether it
has checked what is already there (`NOT VALID`). A `NOT NULL` is a property of its column, not a
constraint of its own.

It reads these in the schemas the config lists for the database ([`schemas`](config.md#databases))
and in no others.

Each object is read with PostgreSQL's own ids (its `oid`). In one database, an id follows an object
through a rename, so a table or column renamed is told from one dropped and added again. The
review compares the base and the head on one database, so it can use them.

### Not checked

A kind that is not checked is one the Bfloo CLI does not read. A migration that changes only such a
kind makes no finding, so a pass says nothing of it: the migration may do something the report never
shows. The footer of every report in the terminal has a `Not checked` line, which names four of
these kinds, counts the others and links here. The table below lists all of them.

Some of these kinds matter for security: functions, triggers, row security, grants and roles. A
migration that drops a policy, revokes a grant or changes a trigger passes without a word, so read
those parts of a pull request yourself.

`rows` is in the list, for a gate too. A gate does count the rows that some findings are about, but
that is no reading of the data, and a pass speaks for the structure alone. The paragraph under the
table says more.

A snapshot reads a few of these in part, as a detail of something it checks, and the last column
says which detail. A detail is not the whole kind, so the name stays here.

| Name                           | What it covers                                                                                                                              | Read in part today                                                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| views                          | views and materialized views, and the indexes of a materialized view                                                                        | none                                                                                                                                                                        |
| functions                      | functions, procedures and aggregates                                                                                                        | named only where a default, a check, an index or a partition key calls one, and as the target of a reference into a schema not compared                                     |
| triggers                       | triggers and event triggers                                                                                                                 | none                                                                                                                                                                        |
| rules                          | rewrite rules (CREATE RULE)                                                                                                                 | none                                                                                                                                                                        |
| sequences                      | a sequence's definition, also of the one behind an identity column, and its current value                                                   | a column's identity kind; a `nextval` default is compared by the sequence's schema and name, not as text                                                                    |
| domains                        | a domain's base type, default, NOT NULL and checks                                                                                          | followed only to name what a column's type refers to                                                                                                                        |
| composite types                | the attributes of a composite type                                                                                                          | none                                                                                                                                                                        |
| range types                    | range types and multirange types                                                                                                            | none                                                                                                                                                                        |
| base types                     | types made in C with CREATE TYPE, and shell types                                                                                           | none                                                                                                                                                                        |
| casts and operators            | casts, operators, operator classes and operator families                                                                                    | operators and operator classes, named where a check, a constraint, an index or a partition key uses one; operator families as a reference target into a schema not compared |
| collations and conversions     | collations themselves, and encoding conversions                                                                                             | the name of a collation a column, a constraint, an index or a partition key uses                                                                                            |
| text search                    | configurations, dictionaries, parsers and templates                                                                                         | none                                                                                                                                                                        |
| languages and access methods   | procedural languages, transforms, and access methods themselves                                                                             | an index's access method, as the index's method                                                                                                                             |
| statistics objects             | extended statistics (CREATE STATISTICS)                                                                                                     | none                                                                                                                                                                        |
| foreign data                   | foreign-data wrappers, foreign servers, user mappings and foreign tables                                                                    | none                                                                                                                                                                        |
| publications and subscriptions | what logical replication publishes and subscribes to                                                                                        | none                                                                                                                                                                        |
| extensions                     | the extension itself, its version and its schema                                                                                            | found only to leave out the tables and enum types an extension made                                                                                                         |
| schemas                        | a schema itself: that it is made, renamed or dropped, its owner and its privileges                                                          | the names, to say which schemas were compared                                                                                                                               |
| table options                  | a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index | the storage parameters and access method of an index, and the storage parameters of the index behind a key, compared across two databases                                   |
| column options                 | storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint                        | the options of an index key's operator class (`siglen=64`), compared across two databases                                                                                   |
| inheritance                    | INHERITS parents and typed tables                                                                                                           | a partition's parent and bound, a partitioned table's key; an INHERITS parent or a table's type, only as a reference into a schema not compared                             |
| comments and security labels   | COMMENT ON and SECURITY LABEL                                                                                                               | none                                                                                                                                                                        |
| row security                   | a table's two row-level security flags (enabled and forced) and its policies                                                                | none                                                                                                                                                                        |
| owners                         | who owns a table, a type or another object                                                                                                  | none                                                                                                                                                                        |
| grants                         | privileges given by GRANT and taken by REVOKE                                                                                               | none                                                                                                                                                                        |
| default privileges             | ALTER DEFAULT PRIVILEGES                                                                                                                    | none                                                                                                                                                                        |
| roles                          | roles and their memberships                                                                                                                 | none                                                                                                                                                                        |
| cluster objects                | tablespaces, databases, the settings of the server, a role or a database, replication origins                                               | none                                                                                                                                                                        |
| rows                           | the data in tables, large objects and planner statistics                                                                                    | none: a snapshot holds no row, but a gate counts the rows some findings are about, apart from it (below)                                                                    |

`rows` stays in `Not checked` for a gate too. A snapshot reads no row, so a review cannot tell how
large a table is, or whether a column holds nulls, and a pass of either speaks for structure alone.
What `bfloo gate` adds is a count, on the target, of the rows that some of its findings turn on (the
NULLs a new `NOT NULL` would fail on, the values a new unique key or primary key would fail on, the
rows a new check or foreign key would refuse, those that hold an enum label the change removes or a
value a narrower type cannot hold, and the data a dropped column or table would lose), shown beside
those findings and held in the record's `findings[].rows` ([JSON output](json.md#a-findings-rows)).
It is not part of the snapshot, it is no reading of the whole kind, and it never changes a verdict:
what it counts is in [the gate's page](gate.md#rows-it-counts-in-the-target), and what it costs
the target in [the rows the gate counts](gate-rows.md).

A snapshot also leaves out:

- Schemas the config does not list, and all that is in them, so a platform's own schemas never
  show as a change or as drift. The snapshot knows their names, which the report's `Schemas` block
  lists as not compared and the record as `not_compared`
  ([JSON output](json.md#the-schemas-a-run-compared)); what the objects it reads refer to in them
  is [listed as references not checked](#references-into-schemas-not-compared).
- Objects that an extension created: the tables and enum types an extension made are left out of
  what is compared. Only the tables are listed, in each report and as `left_out` in the record; the
  enum types are listed nowhere.

### What a report says of it

A migration that changes only what a snapshot does not read produces no finding, so a pass says
nothing of it. A review that finds nothing says so only for what was checked
(`no destructive or risky steps found in what was checked`), and every report of `bfloo review` and
`bfloo gate`, whatever its outcome, states both lists. The text's footer holds, in groups a blank
line apart and in this order: the line that names the PostgreSQL the migrations were replayed on,
the references not checked (when there are any), a line for each table left out (when there are
any), and the two dim lines `Checked:` and `Not checked:`. The second names four kinds, counts the
others and ends with the link to [the list of what is not checked](#not-checked). The pull request
comment has the two lists whole, as the parts `Checked` and `Not checked` of its last dropdown,
`What was checked`, one kind a line with what it covers, and the version in that dropdown's closed
line and in `How it was run`.
The record holds them as `checked` and `not_checked`, each a list of names
([JSON output](json.md)), with the version as `engine_version`. A name keeps its meaning, and moves
from `not_checked` to `checked` when the Bfloo CLI starts to read the whole kind. A program that
wants to know what a pass speaks for reads `checked`. A report that has no references and leaves no
table out ends:

```text
Replayed on PostgreSQL 16.16.

Checked: tables, columns, constraints, indexes and enum types.
Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked
```

### References into schemas not compared

A snapshot also notes what the tables it reads refer to in a schema that is not compared: a foreign
key to `auth.users`, a column whose type is `citext` made in `extensions`, a default that calls a
function in `util`. It reads them from PostgreSQL's dependency records, never from the text of a
definition, so a type that prints without its schema (`extensions` is on Supabase's search path) is
still found in the schema it lives in. A reference names what refers (a table, with the columns
when it is a column's or a foreign key's, and the name of the constraint or index when it is one's),
what is referred to (its schema, and its name in parts: a table and its column, a type, a function
with its argument types) and how it refers, in one of eleven kinds:

| The words              | What refers, and how                                                                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `foreign key <name>`   | A foreign key points at a table there, and at its columns                                                                                                 |
| `column type`          | A column's type is made there; for an array, its element's type, and for a domain made in a compared schema, its base type                                |
| `default`              | A column's default uses something there: a function, a type or a sequence                                                                                 |
| `generated expression` | A generated column's expression uses something there                                                                                                      |
| `collation`            | A column's collation is made there                                                                                                                        |
| `check <name>`         | A check constraint's expression uses something there                                                                                                      |
| `index <name>`         | An index uses something there: an operator class, a collation, an expression or a predicate                                                               |
| `partition`            | The table is a partition of a table there                                                                                                                 |
| `inherits`             | The table inherits from a table there (`INHERITS`)                                                                                                        |
| `table type`           | The table is a typed table (`CREATE TABLE ... OF`), its type made there                                                                                   |
| `depends on it`        | Any other dependency PostgreSQL records, such as an exclusion constraint's operator or a partition key's expression, so that no reference is ever dropped |

What an identity or serial column makes for itself, and anything on a table an extension created,
are not references. A reference is not a finding and changes no verdict: it says what a pass leaves
to the schemas the run did not compare. The record lists every reference of the head as
`references` ([JSON output](json.md#the-references-into-schemas-not-compared)).

### Tables it leaves out

A snapshot reads these tables, and then leaves them out of every comparison. It lists them in the
review record, as `left_out`:

- Tables in the `bfloo` schema, whatever they are called.
- Tables an extension created, and the partitions of such a table. A table of yours that only
  inherits (`INHERITS`) from one is yours, and is compared. The enum types an extension created
  are left out of every comparison too, but they are not listed anywhere.
- The bookkeeping tables of migration tools, matched by exact name in any schema, so a table of
  yours with a similar name stays:

| Table                                        | Tool                                   |
| -------------------------------------------- | -------------------------------------- |
| `_prisma_migrations`                         | Prisma                                 |
| `__drizzle_migrations`                       | Drizzle                                |
| `schema_migrations`                          | Rails, golang-migrate, dbmate and Ecto |
| `ar_internal_metadata`                       | Rails                                  |
| `django_migrations`                          | Django                                 |
| `flyway_schema_history`                      | Flyway                                 |
| `databasechangelog`, `databasechangeloglock` | Liquibase                              |
| `knex_migrations`, `knex_migrations_lock`    | Knex                                   |
| `kysely_migration`, `kysely_migration_lock`  | Kysely                                 |
| `goose_db_version`                           | goose                                  |
| `alembic_version`                            | Alembic                                |
| `SequelizeMeta`                              | Sequelize                              |

The snapshot also pins the settings that change how PostgreSQL prints a definition, such as the
time zone and the date style, so the same definition reads the same on every server.

## How findings are judged

The comparison turns the two snapshots into a list of changes: a table added, a column removed, a
type changed, a constraint added, an index replaced. Rules then judge each change, one at a time,
and give it a finding with a code and a severity: `danger`, `warning` or `note`. The rules read
the structure that changed, not the SQL you wrote. [Findings](findings.md) lists every finding,
what it means and the safe way to write the step, and
[what the Bfloo CLI sees and does not](findings.md#what-the-bfloo-cli-sees-and-what-it-does-not)
explains why it cannot tell `CREATE INDEX` from `CREATE INDEX CONCURRENTLY`.

No constraint, index or partition change is a danger. `bfloo review` fails on a danger, and
`bfloo gate` blocks on one, unless the project's
[`bfloo/accepted-dangers.yaml`](accepted-dangers.md) accepts it, or, for
the gate, you accept it with `--accept-danger`.

## How the gate reads a target

`bfloo gate` takes one database from your config, the one environment `--env` names, and reads
its snapshot after the replay. It opens a transaction that is `READ ONLY` and `REPEATABLE READ`,
sets a time limit for each statement, reads, and rolls back. PostgreSQL itself refuses a write in
that transaction, and `REPEATABLE READ` gives every query in the read one moment of the database.
The read takes no lock on your tables beyond the shared lock any query takes. The target must run
PostgreSQL 15 to 18. It reads the schemas the config lists for the target's database, as the
replay does, so what a platform keeps in other schemas is never drift, and a listed schema the
target has that your migrations never make is.

Drift is a difference between the target and what your deployed commit (`--deployed`) makes. The
gate compares the snapshot of the throwaway after the deployed commit's migrations with the
snapshot of the target.
Across two databases the ids mean nothing, so objects are matched by name, and a table renamed on
the target shows as one table missing and one table that exists only on the target. Drift always
blocks the deploy: `--accept-danger` does not let it through.

A column's type, default and generation expression, a partition's bound, the key a partitioned
table is split by, and a table's constraints (checks, primary keys, unique and exclusion
constraints, foreign keys) and indexes, are compared by what they refer to, not by how PostgreSQL
prints them: Bfloo reads each from the definition PostgreSQL stores, and a type, a function, a
collation, a sequence, an operator, an operator class, a table, a column or an enum label in it
counts as what it is (its schema and name, or the extension that made it), never as the number each
database gave it. Two columns are the same when their definitions refer to the same things, and
differ when a name stands for another thing: a default that calls the sequence `a_seq` is not one
that calls `b_seq`, and `nextval('public.s')` is not `nextval('app.s')`. A serial column made the
same way on both is the same, whatever the numbers of its sequences. A column's collation is
compared by name where a column names one of its own (`COLLATE "C"`) or both are of one type (a
domain over `text COLLATE "C"` against one over `text`, told as `collation "C" (its type's) on
production, default (its type's) expected`); two columns of two types that follow their types'
collations differ by their types alone. A constraint or an index is
matched by its name, and is the same when its kind, its columns, its actions and flags, whether it
is over a period (PostgreSQL 18), what it refers to (the table and columns a foreign key points at,
the objects a check calls), and, for a key, an exclusion constraint or an index, its access method,
storage options (`fillfactor=70`), operator classes, collations, sort options, operator class
options (`siglen=64`), `NULLS NOT DISTINCT`, `INCLUDE` columns, expressions and condition, all say
the same. A partitioned table's key is the same when its strategy (`RANGE`, `LIST` or `HASH`), its
number of parts, each part's column (or that it is an expression, at the same place), operator
class and collation, and each expression say the same; a table split by another key is one change,
and no change of its partitions' bounds is told then, as the key already says it (a partition
attached to it or detached from it still is). A platform may install an extension in a schema of its
own (Supabase's `extensions`), where your migration's `CREATE EXTENSION IF NOT EXISTS citext` then
does nothing on the target but installs it in `public` in the replay: `extensions.citext` on the
target and `public.citext` in the replay are one type, as the extension `citext` made both,
`extensions.uuid_generate_v4()` and `public.uuid_generate_v4()` are one default, a check on a citext
column is one check whichever schema its operator is printed with, and a trigram index is one index
whichever schema its operator class, an expression or its condition is printed with, but
`siglen=64` is not `siglen=32`. A function, a type, a collation, an operator or an operator class
you made keeps its schema, and is never the same as an extension's of the same name: one of yours
moved to another schema is drift, in a column, in a constraint or in an index that uses it.

When a definition differs, the gate says what differs, one difference for each thing that does. A
constraint's or an index's parts are checked in order, and the first part that differs is told;
within that part every difference is listed. Each difference is one of a few kinds (`calls`,
`uses`, `operator`, `type`, `collation`, `operator_class`, `relation`, `column`, `constant` and
`shape`) of a part of the table (`type`, `collation`, `default`, `generated`, `check`,
`constraint`, `index`, `key` or `bound`), with what the target has and what the deployed commit
makes, written by name: an object of yours with its schema (`public.norm(text)`), an extension's
with the extension (`similarity(text, text) of pg_trgm`), a constant as its value. Where the gate
cannot say it with one of those, the difference is a `shape`, and shows both definitions as
PostgreSQL prints them under a `search_path` of `pg_catalog`, the schemas that hold extensions, the
schemas compared and `pg_temp`, so an extension's objects and your own are written alike on both
sides. That print is only shown, never compared: when the two prints are equal, the line says so
once (`definition CHECK (a) on both, stored differently`): the stored forms differ in what they
refer to. A definition PostgreSQL prints on several lines (a `CASE`) is shown on one, each run of
spaces and line breaks outside a quoted string or name as one space; a line break inside a string
is part of its value and stays, shown as `\u000a`. The parts and the kinds are listed in
[what differs in a change](json.md#what-differs-in-a-change).

Bfloo never guesses about a definition it cannot read. If a column's type, default or generation
expression, a partition's bound, a partitioned table's key, or a check, a constraint or an index
both databases hold, holds something Bfloo cannot read in either database (a kind of expression it
does not know, a constant of a type it cannot decode), or the two servers store numbers in a
different order (a big-endian server against a little-endian one; ARM and x86 are both
little-endian), or Bfloo cannot tell the order a server stores them in, the gate stops with exit
code `4` and says which definition, in which database and why, with a next step to report it. It is
never shown as drift, and never as no drift.

One kind of definition is refused on purpose, not for a gap: one that holds a value of a type that
holds ids, such as `oid` or `xid`. Those ids mean nothing in another database, so the value cannot
be compared. The gate stops the same way, and says which definition holds the value, of which type
and what that holds; the next step is not to report it but to write the definition without it, an
object named through an OID alias type such as `regclass` being compared by its name, or, for ids no
name replaces, to keep the value out ([the gate's exit codes](gate.md#exit-codes)).

Findings and drift are separate. The findings judge what the head's migrations do to the deployed
commit's structure. Drift compares the target with the deployed commit's structure, not with the
head. Because both lean on `--deployed`, it must be the commit the target is at: a wrong one reads
as drift ([which commit is deployed](gate.md#knowing-which-commit-is-deployed)).

Last, the gate counts rows. Some findings turn on what a table holds: a `NOT NULL` added to a column
fails if one row holds NULL, a unique key fails if two rows share a value, as the key compares them
(over columns, over an expression such as `lower(email)`, or over the rows a condition takes), a
check fails if one row's expression is false, a foreign key fails if a row's key matches no row of
the table it points at, an enum label that is removed fails if a row still holds it, a change to a
narrower type fails if a row holds a value the type cannot hold, or if the sequence of an identity
column is past it, and a column or table that is dropped takes its data with it, which it counts as
the rows that hold a value in the column, or every row of the table (a partitioned table over its
partitions). A snapshot cannot say, so the gate asks the target, in read-only transactions that give
way to any session that waits on them, and shows the numbers beside the findings. It counts nothing
on a target that has drifted, as the findings name the deployed commit's tables and columns, and
nothing at all with `--no-rows`. A count is a fact next to a finding, never a finding: it changes no
severity, no verdict and no exit code. The record holds it as the finding's `rows` ([JSON
output](json.md#a-findings-rows)), and [the gate's page](gate.md#rows-it-counts-in-the-target) says
what is counted. [The rows the gate counts](gate-rows.md) says how, what the role needs and what it
costs the target.

## What the Bfloo CLI never does

- It never writes to your database. `bfloo ping` and `bfloo gate` read your databases in a
  read-only transaction. `bfloo review` never connects to them. Your migrations run on the
  throwaway only.
- It removes the throwaway it started. A database you gave in `BFLOO_REPLAY_DATABASE_URL` is not
  cleaned afterwards: use a database made for the run.
- It never prints a password. A password cannot be written in `bfloo/config.yaml`: it is read from
  a variable. The throwaway's address and its password are replaced by `***` in the output of your
  commands that the Bfloo CLI shows, and in the command line it shows beside them (the error, the
  comment). A password of four characters or more is blanked wherever it appears, a shorter one
  only where it stands alone; the address always is, and so is the password of any address written
  as `scheme://user:password@host`. A secret you write into the text of your `install` or `migrate`
  command is shown in that line, so let the command read it from a variable instead.
- The binary does not load the `.env` or `bunfig.toml` of the folder it runs in. A variable
  reaches the Bfloo CLI only from your shell, or from the `.env` files your config names in
  `env_files`.
- It runs no script that a variable of Bun's names. `bfloo` is built on Bun, which reads variables
  such as `BUN_OPTIONS`. When one of them names a script to load, or `BUN_INSPECT` asks for a
  debugger, `bfloo` stops before it does anything, with Bun's own message and exit code `1`.

  With `BUN_BE_BUN=1`, which makes other programs built on Bun act as Bun, every command of `bfloo`
  ends with an error and exit code `70`: Bun's own command line is not inside. Only `bfloo --version`
  still answers, with Bun's version. In a `bfloo` you built on a Bun that Bun didn't publish, such as
  Homebrew's, that command line is inside, and `BUN_BE_BUN=1` makes it act as Bun.

  One case it cannot stop, as Bun answers before `bfloo` starts: a `BUN_OPTIONS` that asks for Bun's
  version prints that and ends with `0`, so a gate that never ran would look passed. The GitHub Action
  fails then, as no record was written. In a pipeline of your own whose variables others can set,
  start it as `env -u BUN_OPTIONS -u BUN_BE_BUN bfloo gate …`.

  In a terminal of VS Code with Bun's extension, a line that starts with
  `warn: BUN_INSPECT_CONNECT_TO is ignored` may stand above the output, on stderr: the run is not
  affected.

- It ignores your `PG*` variables (`PGHOST`, `PGPASSWORD`, `PGOPTIONS` and the rest), and does not
  pass them on to your commands.

## See also

- [`bfloo review`](review.md) and [`bfloo gate`](gate.md)
- [Findings](findings.md)
- [The migrate command](migrate-command.md)
