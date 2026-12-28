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

## 0.3.0

- `bfloo licenses` lists the licences of the Bfloo CLI and of everything inside the program, Bun and
  the npm packages it uses, and with `--full` prints every text
  ([the command](https://github.com/bfloo-crew/bfloo/blob/v0.3.0/manual/cli/licenses.md)).
- **The Bfloo CLI is built on Bun 1.5,** which has security fixes in TLS and network connections. What
  you may notice:
  - With `verify-full` and `verify-ca`, a database's certificate is refused when it comes from one of
    eMudhra's revoked G2 authorities, or from one of emSign's G1 authorities when it was issued after
    16 November 2026 or ends after 4 June 2027, with a CA file of your own too.
  - A server that closes an encrypted connection while it is being made is said to have done so, with
    the advice to try again, where the message named an error of the socket before.
- **A smaller download, and a faster start.** `bfloo` leaves out the command line of Bun, which it
  never used, and its code is parsed when it is built. So `BUN_BE_BUN=1` doesn't make it act as Bun
  any more: every command ends with an error then, exit code `70`.
- **`bfloo` runs no script that a variable of Bun's names.** When `BUN_OPTIONS` names one to load, or
  `BUN_INSPECT` asks for a debugger, `bfloo` stops before it does anything, with exit code `1`. In a
  terminal of VS Code with Bun's extension, one more line on stderr may say that
  `BUN_INSPECT_CONNECT_TO` is ignored
  ([what it covers and what not](https://github.com/bfloo-crew/bfloo/blob/v0.3.0/manual/cli/how-it-works.md#what-the-bfloo-cli-never-does)).
- The GitHub Action passes only when a record says that the review passed, not on an exit code of `0`
  alone.
- When `bfloo` crashes, the lines it asks you to report name its source files and their lines.

## 0.2.0 - 2026-12-25

`bfloo gate` counts, on the database a deploy is about to change, the rows the migration would fail
on or lose, and compares that database with your migrations by what each definition refers to, not
by how PostgreSQL prints it. `bfloo review` warns when a pull request removes or edits a merged
migration, and a project's first pull request with migrations is reviewed, not stopped, when its base
has none. The reports are shorter, and say more of what they leave out.

### When you update from 0.1

- **What stays as it is in your project:** `bfloo/config.yaml` and `bfloo/accepted-dangers.yaml` are
  read as before, the GitHub Action has the same inputs and outputs, and the install script works as
  before. The links in your config's comments may stay at the release that wrote them. A project
  that pins a release moves its `uses:` lines and its `--version` together
  ([pinning a version](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/versioning.md#pinning-a-version)).
- **The gate now reads the tables its findings are about,** to count their rows, for 60 seconds at
  most in all. Its role needs `SELECT` on them
  ([what the role needs](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate-rows.md#what-the-gates-role-needs)):
  without it the count is not made, and the gate goes on. `--no-rows` turns counting off.
- **A host written in the config by hand needs a variable, when the password is one of yours.** A
  value from your shell or from a file git ignores now goes only to a host from the same place, so
  a config a pull request changed cannot choose where your password goes. `localhost` is always
  fine, and so is a config that `bfloo init` wrote. For another machine's host, set a variable
  beside the password and write `host: { env: DB_HOST }`: `bfloo ping` and `bfloo gate` say so, with
  the names of yours
  ([where a variable's value may go](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md#where-a-variables-value-may-go)).
- **`verify-ca` without a CA file is refused,** like `require`: without the file, a certificate any
  public authority signed is taken. Give the file in `ca_file` or `sslrootcert`, use `verify-full`,
  or allow it with `allow_unverified_tls: true`.
- **Give the gate a job of its own.** The manual's deploy workflow has two jobs now: `gate`, which
  holds only the address of a role that can only read, and `deploy`, which starts after it on another
  machine and holds what deploys. A deploy run again without its gate, as GitHub's "Re-run failed
  jobs" does, stops at its first step. A workflow with one job still works. The gate warns when the
  checkout it runs in stores a git token
  ([the workflow](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate.md#a-gate-in-a-github-workflow)).
- **Add `edited` to the review workflow's `pull_request` types,** so the review runs again when a
  pull request is pointed at another base branch
  ([the workflow](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/github-action.md)).
- **The gate reports drift it passed over before:** a sequence default that names another sequence
  (`nextval('public.s')` against `nextval('app.s')`), a domain over another base type or another
  collation, an enum and a domain of one name, and a partitioned table split by another key. The
  first includes a sequence still named after a table's old name, which a project with squashed
  migrations sees until production matches.
- **The JSON record names columns, and no longer carries PostgreSQL's ids or the forms it stores.**
  A constraint's, a foreign key's and an index's `columns`, a foreign key's `on_delete_columns` and
  an index's `includes` are lists of names, not column numbers. A key that is an expression is
  written as PostgreSQL prints it, and a check's reference to the whole row as the table's name and
  `.*`. These fields are removed
  ([the fields of each](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/json.md#columns-constraints-and-indexes-in-a-change)):
  - from a column: `attnum`, `type_oid`, `type_modifier`, `collation_oid`, `default_stored` and
    `generated_stored`;
  - from a constraint: `oid`, `check_stored` and `backing_index_oid`, and `table_oid` from a foreign
    key's `references`;
  - from an index: `oid`, `expressions_stored` and `predicate_stored`;
  - `oid` from a `constraint-renamed`, `index-renamed` and `enum-label-renamed` change, and `attnum`
    from a `column-renamed` change.
- **What an interrupted run of `0.1.x` left is not removed any more.** Remove its container once by
  hand, as
  [the manual shows](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/review.md#what-it-reads-and-writes).

### The gate counts rows

- `bfloo gate` counts the rows its findings are about on the target itself, and shows the numbers
  under the findings, in a block headed `Rows in <environment>`
  ([what it counts, and how](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate.md#rows-it-counts-in-the-target)).
- It counts the rows the migration fails on: those that hold NULL for a new `NOT NULL`, share a
  value of a new unique index, unique key or primary key, break a new check, have a foreign key that
  points at no row, still hold an enum label that is removed, or hold a value a narrower type cannot
  hold.
- It counts what the migration loses or changes: the rows of a dropped table, the values of a dropped
  column, and the values a narrower type rounds or cuts.
- A count never changes a verdict or an exit code. It is made before the migration runs. When it
  finds rows the migration fails on, a pass says in its first line
  `the migration fails unless it changes rows in production first (2 counts)` (`rows and a sequence`
  when a sequence fails too), and a next step says to change those rows. A `jq` command on the
  record stops a deploy on them
  ([how](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate.md#rows-it-counts-in-the-target)).
- The counts are exact and read-only, and give way to any other session that waits on them. They read
  tables alone, never a view, which needs PostgreSQL 15.8, 16.4 or any later major. A count that
  cannot be made says why. `--rows-time-limit <seconds>` bounds the time all of them may take
  (60 when left out, 1 to 3600).
- In the JSON, each finding of the gate has `rows`, `null` when the gate does not count it: `counted`,
  `count`, `changed`, `sequence_value`, `table_rows`, `values`, `name_in_target`, `query`, the SQL
  that lists the rows, and `not_counted`, why there is no number
  ([the fields](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/json.md#a-findings-rows)).

### The gate compares by meaning

- `bfloo gate` compares a column, a constraint, an index and a partition's bounds with production
  by what they refer to, not by how PostgreSQL prints them. An extension installed in another
  schema on production than on the replay is no drift, and a function, type or operator of your
  own that prints like an extension's is told apart from it.
- The drift line says what differs, as in
  `check constraint differs: the constant 0.4 on production, 0.3 expected`. In the JSON, each such
  change of the gate has `differences`, a list of `{ part, kind, before, after }`. A `0.x` release
  keeps `differences` and those four fields, though parts and kinds may be added, and the words of
  `before` and `after` are not kept
  ([what each holds](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/json.md#what-differs-in-a-change)).
- A partitioned table split by another key is a new kind of change in the JSON,
  `partition-key-changed`, with a `partition_key` field.
- `bfloo gate` says `no drift in what was checked` where it said `no drift`: it compares tables,
  columns, constraints, indexes and enum types, and not functions, triggers or views, so one made
  by hand on production is not looked for.
- A definition the gate cannot read, or two servers that store numbers in a different byte order
  (a big-endian one against a little-endian one), stop it with exit code `4`, naming what and
  where and asking you to report it. A definition that holds a value of a type that holds ids
  (`oid`, `xid`) stops it the same way, and says what to do instead. With `--json`, both are a new
  kind of problem, `compare_failed`.
- `bfloo gate` replays a target that is not in UTF-8, such as one in `LATIN1`, in its own encoding.
  A text default or check holding a character such as `é` was reported as drift with the same text
  on both sides. A throwaway database you give in another encoding than the target's is refused
  ([the encoding of the replay](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate.md#what-it-reads-and-writes)).

### Review and gate

- A project's first pull request with migrations no longer ends with exit code `4`. When the base
  holds no migration yet and the install or migrate command fails there with an exit code, having
  made no table in the schemas compared, no enum type and none of the schemas the config lists, the
  base is taken as an empty database. The text says so
  (`main has no migrations yet: compared with an empty database`), the comment has a note box, and
  the JSON record's `run` has a new field, `base_taken_as_empty`, `false` when the base was run. A
  gate does the same for its deployed commit, and reports a target that is not empty as drift. The
  old error stays for a command that made one of those before it failed, and a head command that
  fails too says the base's failed as well
  ([when the base has no migrations yet](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/migrate-command.md#when-the-base-has-no-migrations-yet)).
- `bfloo review`, `bfloo gate` and the pull request comment warn of a merged migration that is
  removed or edited, which they passed over without a word: a database that ran it skips it from
  then on, so the change its author means never happens. It is a warning, and changes no outcome
  and no exit code. The JSON record's `run` lists the files in two new fields, `migrations_removed`
  and `migrations_edited`
  ([which files count](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#a-merged-migration-removed-or-edited)).
- A change to a partitioned table, which PostgreSQL makes on every partition too, is told once: one
  finding on the table, not one for each partition. A new field of each finding in the JSON,
  `partitions`, lists the partitions it holds for (`[]` for most). One entry in
  `bfloo/accepted-dangers.yaml` for the partitioned table accepts it; a file with an entry for
  each partition as well still passes
  ([a change to a partitioned table](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#a-change-to-a-partitioned-table)).
- A domain that a migration drops and makes again under the same name, over the same types, is no
  longer reported as `type-changed-unknown` on its columns. Removing a label from the enum type
  under a domain needs that. A domain made again over another type is still reported, and now names
  both sides, `type changes from public.d (over integer) to public.d (over bigint)`; the JSON
  record's `column-changed` has `type_over` for it.
- A default or a check whose only change is how a cast was written (`x::bigint` against `int8(x)`)
  or where in the SQL it stood is no longer reported.
- Changes that were passed over are told: an index or a constraint made again under the same text
  over another column (one renamed away, another given its name), the same of a column dropped and
  added again, a key or an index a partition had from its parent and that the migration drops,
  renames or alters after detaching it, and a table of yours that only inherits from an extension's.
  The first two say that a column it uses is another one of the same name.
- A column replaced by a `NOT NULL` one that nothing fills raises `not-null-added` beside the drop.
- `bfloo review` tells an accepted-danger entry that was there before the pull request by what it
  names, not by its line. An entry the base branch has removed since the pull request branched off
  accepts nothing, and its row says so
  ([accepted dangers](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md)).
- A pull request that takes a schema off the config's `schemas` list has a `taken off` row in its
  review and in the comment. The JSON record's `schemas` has a new field for it, `removed`. The
  outcome is as before.
- `bfloo init`, `--comment`, `--summary` and `--record` write nothing through a symbolic link: a link
  in the repository is refused with its next step. A device or a pipe is written as before.
- `--record /dev/stdout` keeps the whole record. On Linux, with the output sent to a file, the report
  was written over the record's start, and a program that reads the output through a socket, as one in
  Node does, got an error. A long record stopped early when its reader was slow.
- A `bfloo/config.yaml` found in a folder above the one you run in is used only when it belongs to
  you or to root. Otherwise the command stops and says whose it is.
- The gate runs git and Docker without the variables the target's address is in, and with the two
  programs it found before your commands ran.
- A run removes only leftovers it can show are its own: a container by its whole id, and a checkout
  that is a real folder of yours.
- A definition PostgreSQL prints on several lines, such as a generated column's `CASE`, is shown on
  one line, where it showed `\u000a` for each line break.
- A run no longer removes the throwaway PostgreSQL or the checkouts of a run in another container or
  on another machine that shares the same Docker or the same repository, which made that run fail.
  It removes what such a run left only once it can no longer be going, after about a day
  ([what a run removes](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/review.md#what-it-reads-and-writes)).

### Reports and errors

- The footer's `Not checked:` line names four kinds, counts the others and ends with a link to
  [the list of all of them](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked).
  `not_checked` in the JSON record and the list in the pull request comment are as they were.
- `Not compared:` says `a migration tool's own table` for a table that several tools use. The JSON
  record still names the tools.
- A list cut at 20 rows says how to see the rest:
  `and 4 more findings: --record <file> writes them all`, or `the record holds them all` when the
  run writes the record.
- The gate counts a unique key's duplicates against the table: `8 values are held by 16 of 48 rows`.
  When its counts say the migration fails, a pass says there is nothing to do if the migration
  changes those rows first, and a blocked gate adds a line before its next step: accepting lets the
  gate pass, but the migration still fails unless it changes those rows first. A blocked gate whose
  refused dangers were counted at 0 rows says that a danger blocks even then.
- A constraint made again under one name says why the finding is a condition: the two schemas
  cannot show whether the migration dropped and added it. A primary key's finding says its two
  waits one by one.
- `bfloo ping` with no variable set says `no database could be tried: its variables are not set`,
  and ends with a next step, `bfloo env`. A variable that holds no address at all gets a next step
  that shows what an address looks like; `--json` adds it to the problem's `message`.
- A read that did not finish in time, once connected, says that the server answered, and to look in
  `pg_stat_activity` and `pg_locks` for another session's lock or a busy server, or to check the
  network, where it blamed the host and the network.
- A `--time-limit` or `--rows-time-limit` that is a negative number is a bad value, with exit code
  `2`, as it is for any other number, where it was said to need a value. The error of `--time-limit`
  says the value it got, as the one of `--rows-time-limit` did.
- A throwaway database given in `BFLOO_REPLAY_DATABASE_URL` that cannot be reached or read gets the
  connection's own advice first (`start PostgreSQL there, or check the host and port`), then the
  choice to leave the variable unset.
- The password of an address in a message is blanked whole, also where it or the user name holds an
  `@` or a `/` that is not percent-encoded, and also in the command line an error shows.
- In GitHub Actions, no line the Bfloo CLI prints can be read as a workflow command, whatever a table
  or a column is called.
- An invisible or bidirectional character, or a line break, in a name is written as its code in the
  comment's SQL block, in the `--record` file and in the accepted-danger entry the report suggests.
  A statement or an entry you paste still names the same object.
- The SQL block reads the same whether a server has `standard_conforming_strings` on or off, and
  quotes every value of an index option (`fillfactor = '70'`).
- A server that never answers the end of a connection no longer holds a command up: the connection
  is dropped after 5 seconds.

### The GitHub Action

- It updates only a comment its own token's account wrote, and leaves one with the same first line
  from anyone else alone.
- It posts a comment when a pull request takes a schema off the config's `schemas` list, though
  nothing else changed.
- A run for an older commit that ends after a newer one's leaves the comment to the newer run.

### The manual

- The workflow that accepts a danger by hand asks for the commit whose blocked gate a person read,
  and stops when the branch has moved since
  ([without required reviewers](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate.md#without-required-reviewers)).
- It says how to build an index `CONCURRENTLY`
  [with dbmate, Prisma and Drizzle Kit](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#steps-that-cannot-run-inside-a-transaction),
  and how to make the review
  [a required check](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/github-action.md#making-it-a-required-check).
- Its first page lists what a project needs in the order of its life, from the install to the first
  deploy. A page of its own holds how each count of rows is made, what the gate's role needs and
  when a count is not made
  ([the rows the gate counts](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate-rows.md)).
- The tag step of a deploy job makes the tag with `--no-sign`, so a git that signs every tag does
  not fail after a deploy that worked. A page tells how to run the gate in another CI system.
- It shows how to
  [install a release into a folder of your project](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/install.md#into-a-folder-of-your-project),
  and how to
  [check a release with GitHub](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/install.md#check-a-release-with-github).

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
