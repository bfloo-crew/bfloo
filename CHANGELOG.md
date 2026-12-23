# Changelog

What changed in each release of the Bfloo CLI. There is one section for each version, newest first,
headed `## <version> - <YYYY-MM-DD>` once released. A section says what the release adds, changes
and removes, in words a user can read. The next version's section is written as the pull requests
that change what a user sees are merged, and its heading has no date until the release gives it
one. A name that [the manual says a `0.x` release keeps](manual/cli/versioning.md) (an exit code,
an input or output of the GitHub Action, a field of the JSON record) is never removed or renamed
without a line here saying so. A release candidate has no section of its own: it uses the section
of the version it is a candidate for. The heading gets the release's date before the tag: with the
last candidate where there is one, as the release is tagged on that candidate's commit.

## 0.2.0

`bfloo gate` compares production with the replay by what each definition refers to, says what
differs, and counts the rows its findings are about.

- `bfloo gate` compares a column, a constraint, an index and a partition's bounds with production
  by what they refer to, not by how PostgreSQL prints them. An extension installed in another
  schema on production than on the replay is no drift, and a function, type or operator of your
  own that prints like an extension's is told apart from it.
- The gate now reports a sequence default that names another sequence (`nextval('public.s')`
  against `nextval('app.s')`), where it passed before. That includes a sequence still named after a
  table's old name, which a project with squashed migrations sees until production matches.
- The gate now reports a domain over another base type or another collation, and an enum and a
  domain of one name, where it passed before.
- The gate now reports a partitioned table split by another key, a new kind of change in the JSON,
  `partition-key-changed`, with a `partition_key` field.
- `bfloo review` and `bfloo gate` no longer report a default or a check whose only change is how a
  cast was written (`x::bigint` against `int8(x)`) or where in the SQL it stood.
- The drift line says what differs, as in
  `check constraint differs: the constant 0.4 on production, 0.3 expected`. In the JSON, each such
  change of the gate has `differences`, a list of `{ part, kind, before, after }`. A `0.x` release
  keeps `differences` and those four fields, though parts and kinds may be added, and the words of
  `before` and `after` are not kept. The JSON page of the manual says what each one holds.
- A definition the gate cannot read, or two servers that store numbers in a different byte order
  (a big-endian one against a little-endian one), stop it with exit code `4`, naming what and
  where and asking you to report it. A definition that holds a value of a type that holds ids
  (`oid`, `xid`) stops it the same way, says what the type holds, and says what to do instead.
- `bfloo gate` counts the rows its findings are about. For a `NOT NULL` added to a column, or
  validated, it counts on the target the rows that hold NULL (or, for a column the change adds, every
  row of the table); for a unique index, a unique key or a primary key it adds, the values that more
  than one row holds (a key over an expression such as `lower(email)` and a partial key included),
  how many values and rows, and a query that lists them; for a column it drops (or drops and adds
  again) the rows that hold a value in it, and for a table it drops every row, a partitioned table
  summed over its partitions (`"counted": "value"` for the column, `"all"` for the table, and a
  virtual generated column, which stores nothing, is not counted); it shows the numbers under the
  findings in a block headed `Rows in <environment>`, and gives each finding a `rows` in the JSON
  record (a finding it does not count has `rows` `null`).
  A count never changes a verdict or an exit code; one that cannot be made says why
  (`not_counted`). A pass with counts that say the migration fails (NULLs, duplicates, rows that
  break a check, point at no row, or hold a removed label or a value a narrower type cannot hold)
  no longer reads `nothing blocks this deploy` over them: the
  sentence names them (`the migration fails on rows in production (2 counts)`, after any accepted
  dangers), the label is yellow and a next step says to change those rows; the outcome, the exit
  code and the JSON record are as they were. `--no-rows` turns it off, and
  `--rows-time-limit <seconds>` (60 when left out, 1 to 3600) bounds the time all the counts may
  take. The counts are exact and read-only, and give way to any other session that waits on them
  ([what the gate counts](manual/cli/gate.md#rows-it-counts-in-the-target)). A count never reads a
  foreign table (a partition or an inheritance child on another server): a table with one is
  counted over its local tables, and a unique key on a partitioned table with a foreign partition,
  which PostgreSQL cannot make, is not counted (`foreign_partition`); a key on a table with
  inheritance children counts that table's own rows. A partitioned table's drop is summed over its
  partitions, less those the change detaches first, and each partition has a line of its own too;
  a partition in a schema the gate does not compare makes the count `not counted`
  (`partition_not_compared`). For a check the change adds, validates or enforces, it counts the
  rows whose expression is false (`"counted": "failing_check"`), as PostgreSQL would check them
  (through a table's partitions and children, `NO INHERIT` over the table alone, a table with a
  foreign partition or child over its local tables, with how many it summed), with a query that
  lists them. A check that calls a function the target lacks, or reads a column the change adds or
  renames, or one whose type or generation expression the change gives another, is not counted
  (`not_same`, `new_column`, `renamed`); the words for a key over such a column are now
  `orders.number's type changes in this change`, where they said `is rewritten in this change`.
  For a foreign key the change adds, validates or enforces, it counts the rows whose key is set and
  points at no row of the table it names (`"counted": "orphan"`), by the equality the key uses, as
  PostgreSQL checks them (`MATCH SIMPLE` and `MATCH FULL`, a plain table's own rows and a
  partitioned table through its partitions, on either side), with a query that lists them and the
  table it points at named in the line. A key to a table the change adds counts the rows that have
  a key, and says the table is new; a key to a table the gate does not compare, such as
  `auth.users`, is counted against the table the target has, unless a key column of it has another
  type there than the replay's equality takes (`not_same`). A key that reads a column the change
  adds, or gives another type or generation expression, on either table, is not counted
  (`new_column`, `not_same`), nor is a `MATCH PARTIAL` key or one over a period
  (`not_same`, `operator_class`), and one on a partitioned table with a foreign partition is
  `foreign_partition`. A check, a foreign key, a unique key or a primary key whose rule the change
  replaces (`constraint-replaced`) is counted as one added, when its new rule is validated and
  enforced, and its line is marked `(changed rule)` after its name.
  For an enum label the change removes (`enum-label-removed`), it counts the rows that still hold
  the label in every column the migration converts, plain, array and domain columns alike, each
  row once, with each column's own count and a query that lists them (`"counted": "label"`). When
  a column holds the type inside a range or a composite type, or a column in a schema the gate does
  not compare uses it, the label is not counted (`nested_type`, `column_not_compared`).
  For a column made a narrower type (`type-changed`), it counts the rows that hold a value the new
  type cannot hold, which the migration fails on, and, in a new field `changed`, those it changes
  without an error: a `numeric` it rounds, a text whose trailing spaces it cuts
  (`"counted": "not_fitting"`). It covers an integer type made a smaller one, a `numeric` made an
  integer type or a `numeric` of fewer digits, a text made a shorter `varchar(n)`, and a `text` made
  an `integer`, which PostgreSQL 15 has no safe test of (`no_safe_test`). When values are changed,
  the line names the keys and checks PostgreSQL then checks again, which can still fail, and `⚠`
  marks a check or an index that then computes in the narrower type. For an identity column it reads
  the sequence too, which fails the migration when it is past the new type, and gives its value in a
  new field `sequence_value`; the gate's role needs `SELECT` on the sequence for it
  ([how values are counted](manual/cli/gate.md#rows-it-counts-in-the-target)).
- `bfloo gate` replays a target that is not in UTF-8, such as one in `LATIN1`, in its own encoding.
  A text default or check holding a character such as `é` was reported as drift with the same text
  on both sides. A throwaway database you give in another encoding than the target's is refused
  ([the encoding of the replay](manual/cli/gate.md#what-it-reads-and-writes)).
- A definition PostgreSQL prints on several lines, such as a generated column's `CASE`, is shown on
  one line in the rows of `bfloo review` and `bfloo gate`, where it showed `\u000a` for each line
  break.
- The JSON record names the columns a constraint and an index use, and no longer carries
  PostgreSQL's ids or the forms it stores. A constraint's, a foreign key's and an index's
  `columns`, a foreign key's `on_delete_columns` and an index's `includes` are lists of names
  (a key that is an expression, as PostgreSQL prints it, and a check's reference to the whole row
  as the table's name and `.*`), not column numbers. Removed from a
  column: `attnum`, `type_oid`, `type_modifier`, `collation_oid`, `default_stored` and
  `generated_stored`; from a constraint: `oid`, `check_stored` and `backing_index_oid`, and
  `table_oid` from a foreign key's `references`; from an index: `oid`, `expressions_stored` and
  `predicate_stored`; `oid` from a `constraint-renamed`, `index-renamed` and `enum-label-renamed`
  change, and `attnum` from a `column-renamed` change. The JSON page of the manual lists the
  fields of each.
- A change to a partitioned table, which PostgreSQL makes on every partition too, is now told once:
  one finding on the table, not one for each partition, with a new field of each finding in the
  JSON, `partitions`, listing the partitions it holds for (`[]` for most). A table dropped says
  `dropped with its 6 partitions`, and the gate counts its rows on one line. One entry in
  `bfloo/accepted-dangers.yaml` for the partitioned table accepts it; a file with an entry for
  each partition as well still passes, those entries matching nothing.
- `bfloo review` and `bfloo gate` no longer report `type-changed-unknown` on a column whose domain
  a migration drops and makes again under the same name, over the same types, as it must to
  remove a label from the enum type under the domain. The danger said the type changed from the
  domain to itself. A domain made again over another type, another modifier, or a composite or
  range type is still reported, and now names both sides,
  `type changes from public.d (over integer) to public.d (over bigint)`, where it said the same
  name twice; the JSON record's `column-changed` has `type_over` for it.
- `bfloo gate` says `no drift in what was checked` where it said `no drift`: it compares tables,
  columns, constraints, indexes and enum types, and not functions, triggers or views, so one made
  by hand on production is not looked for.
- `bfloo review` and `bfloo gate` no longer remove the throwaway PostgreSQL or the checkouts of a
  run in another container or on another machine that shares the same Docker or the same
  repository, which made that run fail. They remove what such a run left only once it can no longer
  be going, after about a day
  ([what a run removes](manual/cli/review.md#what-it-reads-and-writes)). What an interrupted run of
  `0.1.x` left is not removed any more: remove its container once by hand, as the manual shows.
- `bfloo review`, `bfloo gate` and the pull request comment warn of a merged migration that is
  removed or edited, which they passed over without a word: a database that ran it skips it from
  then on, so the change its author means never happens. It is a warning, and changes no outcome
  and no exit code. The JSON record's `run` lists the files in two new fields, `migrations_removed`
  and `migrations_edited`
  ([which files count](manual/cli/how-it-works.md#a-merged-migration-removed-or-edited)).

## 0.1.1 - 2026-12-09

The Homebrew formula, which `0.1.0` was meant to have and never reached the tap.

- `brew install bfloo-crew/tap/bfloo` installs Bfloo, from this release on. `0.1.0`'s formula was
  refused by Homebrew's own check before it was written to the tap: it stated the version, which
  Homebrew already reads from the download's address. Nothing else changes: the CLI, the GitHub
  Action and the install script work as in `0.1.0`.

## 0.1.0 - 2026-12-09

The first release of the Bfloo CLI, which reviews the database migrations of a pull request.

- Five commands: `init` writes a project's `bfloo/config.yaml`, `env` shows where its variables
  come from, `ping` checks that its databases can be reached, `review` replays a pull request's
  migrations on a throwaway PostgreSQL and says which steps destroy data or make a busy table wait,
  and `gate` blocks a deploy whose target has drifted from the commit deployed to it, or a danger
  nothing accepts. Each prints text, or with `--json` a JSON document, also when the call itself is
  wrong.
- A GitHub Action, `bfloo-crew/bfloo`, that runs `bfloo review` on every pull request and comments
  the result when there is something to say (a migration file changed, or a finding, a change or a
  warning to show; an earlier comment is always updated): the verdict, the changes grouped by kind
  with the SQL that makes each, and what was and was not checked. A repository with more than one
  database or project has a comment for each.
- PostgreSQL 15, 16, 17 and 18.
- Binaries for macOS (Apple silicon and Intel) and Linux (x86-64 and 64-bit ARM), and for Windows
  inside WSL 2.
- An install script, `install.sh`, that checks a download against the release's `SHA256SUMS` and
  installs a given release with `--version`.
- A Homebrew formula, for macOS and Linux: `brew install bfloo-crew/tap/bfloo`.
- `bfloo review` and `bfloo gate` stop the migrate command they were running when they are
  interrupted, with `--json` too.
- What the `0.x` releases keep, on
  [one page of the manual](https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/versioning.md):
  the exit codes, the Action's inputs and outputs and the fields of the JSON record.
- A session that PostgreSQL ends with a limit of its own (`transaction_timeout`,
  `idle_in_transaction_session_timeout` or `idle_session_timeout`) is said as that setting, with
  what to change, where it was said to be a server that didn't answer in time or a connection
  closed partway.
- A release's links open the manual of that release, at its tag: every link the CLI gives, in the
  terminal, the pull request comment and the JSON record's `docs`, and the header of the config
  `bfloo init` writes. A build from source links the manual on `main`.
- The Action used at the full hash of a release's commit builds that release, as its tag does: the
  comment and the record name the release, and its images and links are read at its tag. The Action
  used from a fork, at a tag or a hash, is a development build.

For anyone who tried `v0.1.0-rc.1`, six things in what scripts read are different:

- `bfloo review` ends with exit code `4`, as `bfloo gate` does, where it ended with `2`: when there
  is no `bfloo/config.yaml`, when it has problems or can't be read, and when none of the schemas it
  lists is in the databases. `2` is a wrong call alone.
- In the JSON of `review` and `gate`, the `column` of a `column-changed` is an object with its
  `name`, where it was a text: `.column.name` reads a column added, removed or changed.
- In the JSON of `init`, `next` holds `bfloo env` and `bfloo ping` when no address was found because
  a `.env` file could not be read, as the text lists them, where it held `bfloo ping` alone.
- With `--json`, a wrong call (an unknown command or option, an option given twice or without its
  value) is answered by a problems document on stdout, an `unknown_command` or an `invalid_option`,
  and still ends with `2`, where it was text on stderr alone.
- In the JSON of `review` and `gate`, the `not_checked` name `policies` was renamed `row_security`,
  which also covers a table's two row-level security flags, and `not_checked` holds more names than
  it did.
- In the JSON of `review` and `gate`, `run` has a new field, `migration_files_changed`: `true` when
  a migration file was added, changed, removed or moved between the two commits, or when git cannot
  say.
