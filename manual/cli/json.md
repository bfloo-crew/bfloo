# JSON output

Every command but [`licenses`](licenses.md) takes `--json`: `init`, `env`, `ping`, `review` and
`gate`. It is for scripts and agents: the command prints one JSON document instead of its text. This
page says what that promises, and lists the fields of the documents that matter most: the problems
document, and the review and gate records.

## What `--json` promises

- **One line on stdout.** The document is compact JSON on one line, ended by a newline. A line
  break or a control character inside a string is written as an escape, so one line is one
  document, whatever a message holds.
- **Every outcome is a document,** a failure too. A command that succeeds prints its report. A
  command that can't do what was asked prints a problems document instead, described
  [below](#problems), and so does a call that is wrong.
- **The exit code is the one the text run would give** ([exit codes](exit-codes.md)). Read the
  code first, then the document.
- **Every key is snake_case,** at every depth: `format_version`, `left_out`, `not_null`.
- **Nothing else is on stdout.** On a terminal, stderr may show progress while a command works.

> **Note:** Check the exit code before you read stdout, as a few runs print no document:
>
> - A crash, which is a bug in the Bfloo CLI, is told as text on stderr and ends with `3`.
> - A run stopped by a signal ends with [the signal's code](exit-codes.md).
> - A `--json` that is itself misspelt (`--jsn`) or given a value (`--json=1`) asks for no JSON: the
>   error is text on stderr, with `2`.
> - `--help` prints the help as text, with `--json` too.

The documents of [`init`](init.md#json-output), [`env`](env.md#json-output) and
[`ping`](ping.md#json-output) are told on their pages. This page holds what the commands share.

## Problems

When a command could not do what was asked, it prints a problems document:

```json
{
  "problems": [
    {
      "kind": "config",
      "file": "bfloo/config.yaml",
      "line": 6,
      "column": 5,
      "path": "environments.local.env_file",
      "message": "Unknown key 'env_file': did you mean env_files?",
      "fix": ["env_files:", "  - .env"]
    }
  ]
}
```

This is `bfloo env --json` in a project whose config has a misspelled key. Every problem is in the
list, where the text shows the first 20.

Another, from `bfloo ping --env nope --json` (exit code `2`):

```json
{
  "problems": [
    {
      "kind": "unknown_environment",
      "message": "bfloo/config.yaml has no environment 'nope'. The environments are local."
    }
  ]
}
```

And a call with an option the command does not take, `bfloo review --nope --json` (exit code
`2`):

```json
{
  "problems": [
    {
      "kind": "invalid_option",
      "message": "bfloo review has no option --nope."
    }
  ]
}
```

(Each is written over several lines here. The command prints one.)

A problem has these fields:

| Field     | Type            | Holds                                                            |
| --------- | --------------- | ---------------------------------------------------------------- |
| `kind`    | string          | What kind of problem it is. A script branches on this            |
| `message` | string          | What is wrong and what to do, the words the text output uses     |
| `file`    | string          | The file it is in, relative to the folder you ran in. Optional   |
| `line`    | number          | The line, from 1. Optional                                       |
| `column`  | number          | The column, from 1. Optional                                     |
| `path`    | string          | The key path of the value, such as `environments.local.env_file` |
| `fix`     | list of strings | The text to write in the file to put it right, a line each       |

Only `kind` and `message` are always there. A `config` or `invalid_acceptances` problem has its
place (`file`, `line`, `column`, `path`) and, when there is one, its `fix`; for
`invalid_acceptances` the file is `bfloo/accepted-dangers.yaml`, shown from the folder you ran in,
and there is one problem for each fault in it. `project_exists` and `inside_project` carry
the config's `file`. The other kinds carry the message alone. Read `message` as text for a person;
do not parse it. For a `review` or `gate` that could not be made, the message is the whole error
of the text output in one string: what failed, each labelled line as `label: value.`, the end of a
failed command's output on lines of its own after `The end of its output:`, the text to write, when
there is one (a gate refused for TLS that checks nothing), after `Fix:` the same way, then the step
to take and, when the text ends with a link to a page that tells more, that line (a migrate command
that made no tables ends with `See what a migrate command must do:` and the link).

Every `kind`:

| `kind`                | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no_project`          | No `bfloo/config.yaml` in the folder or any folder above it                                                                                                                                                                                                                                                                                                                                                                                                          |
| `unreadable`          | The config, or a folder on the way to it, can't be read                                                                                                                                                                                                                                                                                                                                                                                                              |
| `config`              | The config breaks a rule, or none of the schemas it lists is in the databases a `review` or `gate` replayed and read (the migrations ran)                                                                                                                                                                                                                                                                                                                            |
| `invalid_acceptances` | `review` or `gate` found `bfloo/accepted-dangers.yaml` at the head commit breaking a rule                                                                                                                                                                                                                                                                                                                                                                            |
| `unknown_environment` | `--env` names an environment the config doesn't have                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `unknown_database`    | `--db` names a database no environment covered lists                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `unknown_command`     | `bfloo` has no command of that name                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `invalid_option`      | An option the command does not take, or one given twice or without its value; an argument no option takes; an option's value breaks its rule, as a name or a folder, or a required option is left out; a `review` whose databases name different PostgreSQL majors or different schemas to replay on one throwaway database                                                                                                                                          |
| `project_exists`      | `bfloo init` where a project is already                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `inside_project`      | `bfloo init` in a folder of another project, above                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `write_failed`        | `bfloo init` couldn't write the config; `review` or `gate` a file                                                                                                                                                                                                                                                                                                                                                                                                    |
| `no_repository`       | `review` or `gate` where no git repository is, or git can't say                                                                                                                                                                                                                                                                                                                                                                                                      |
| `no_database`         | `review` or `gate` where the throwaway database's address is unusable, in use by another run or can't be locked (`the throwaway database could not be locked`), or unset and Docker can't start one, or the throwaway runs another PostgreSQL major than the database's (`gate`) or the one a review replays on (`review`), or a throwaway given in another encoding than the database's, or one the Bfloo CLI started that would not make a database in it (`gate`) |
| `unknown_ref`         | `review` or `gate` where `--base`, `--deployed` or `--head` names no commit                                                                                                                                                                                                                                                                                                                                                                                          |
| `replay_failed`       | The replay stopped: a database that holds a table in the schemas compared, a command that failed (its next step may say a pooler needs a direct address), a migrate command that made no tables, a throwaway database that could not be read, or the throwaway database's lock lost during a run (`the throwaway database's lock was lost`, no verdict given)                                                                                                        |
| `compare_failed`      | `gate` could not compare the target with the replay: a definition it cannot read, or that holds a value of a type that holds ids (its `message` says what to do instead), or two servers that store numbers in a different order                                                                                                                                                                                                                                     |
| `target_failed`       | `gate` couldn't read its target: not set up here, unusable settings, unreachable, or a PostgreSQL other than 15 to 18                                                                                                                                                                                                                                                                                                                                                |

The exit code goes with the problem. A wrong call (`unknown_environment`, `unknown_database`,
`unknown_command`, `invalid_option`) ends with `2`: the call is what is wrong, and other options
would put it right. Any other problem of `review` or `gate`, `no_project`, `config`, `unreadable`
and `invalid_acceptances` included, ends with `4`, and of the other commands with `1`. A script
should treat a `kind` it doesn't know as a problem, not as a crash: more kinds may be added.

## The review record

[`bfloo review --json`](review.md#json-output) prints the review record. `--record <file>` writes
the same document to a file, indented by two spaces, a character that a terminal or an editor would
act on or show out of order written as its `\u` escape, as `--json` writes it. This is the record of a pull request that
drops a column, from a real run (written over several lines here):

```json
{
  "format_version": 1,
  "bfloo_version": "0.2.0",
  "base": {
    "ref": "HEAD~1",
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
      "table": {
        "namespace": "public",
        "name": "users"
      },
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
      "table": {
        "namespace": "public",
        "name": "users"
      },
      "column": "nickname",
      "changes": [
        {
          "type": "column-removed",
          "table": {
            "namespace": "public",
            "name": "users"
          },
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
      "facts": {
        "type": "text",
        "virtual": false
      },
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
  "counts": {
    "danger": 1,
    "warning": 0,
    "note": 0,
    "accepted": 0
  },
  "outcome": "failed"
}
```

The top-level fields:

| Field            | Type            | Holds                                                                                                                                |
| ---------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `format_version` | number          | The version of the record's format ([below](#format-version))                                                                        |
| `bfloo_version`  | string          | The version of the Bfloo CLI that wrote the record                                                                                   |
| `base`           | object          | `ref`, the base as you gave it, and `commit`, its full hash (a gate's record has `deployed` instead)                                 |
| `head`           | object          | `ref` and `commit` of the head                                                                                                       |
| `database`       | string or null  | The database the run checked: the name `--db` gave, `null` when it gave none                                                         |
| `engine_version` | string          | The PostgreSQL version the migrations were replayed on, in full as the server names it: `16.16`                                      |
| `submodules`     | boolean         | Whether the base or the head holds a `.gitmodules` file: the replay does not check submodules out                                    |
| `run`            | object          | How the run was made: where the major came from, the image, the database, the submodules that moved ([below](#how-the-run-was-made)) |
| `schemas`        | object          | The schemas the run compared and did not ([below](#the-schemas-a-run-compared))                                                      |
| `references`     | list of objects | The references into schemas not compared ([below](#the-references-into-schemas-not-compared))                                        |
| `changes`        | list of objects | Every change between the two structures, in the diff's order, each with the SQL that makes it ([below](#the-sql-of-a-change))        |
| `findings`       | list of objects | The risky steps among the changes, in the changes' order, each with the changes it takes in                                          |
| `left_out`       | list of objects | The tables not compared, ordered by schema and name                                                                                  |
| `checked`        | list of strings | What the run looked at, by name; [every name and what it covers](how-it-works.md#what-a-snapshot-reads)                              |
| `not_checked`    | list of strings | What it did not look at, by name; [every name and what it covers](how-it-works.md#what-a-snapshot-reads)                             |
| `counts`         | object          | How many findings have each severity: `danger`, `warning`, `note`, and how many were `accepted`; `0` for none                        |
| `outcome`        | string          | `failed` when a finding is a `danger` that is not accepted, else `passed`                                                            |

For a review, `base.commit` is the merge base: the point where the head branched off the base you
named, not that base's tip. `ref` is what you typed.

### How the run was made

`run` says how the run was made: the facts a reader needs to judge a result that depends on the
server it was replayed on. Every field is always there, in a review's record and in a gate's:

| Field                     | Type            | Holds                                                                                                                                                                                                         |
| ------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `major_from`              | string          | Where the PostgreSQL major came from: `default` (nothing named one, so 16), `config` (the `version` of the databases the run replays), `option` (`--engine-version`) or `database` (the database's own major) |
| `image`                   | object or null  | The image the throwaway database was started from ([below](#the-image-of-a-run)); `null` when the database was given                                                                                          |
| `database`                | string          | `started` when the Bfloo CLI started the throwaway database with Docker, `given` when `BFLOO_REPLAY_DATABASE_URL` gave it                                                                                     |
| `submodules_moved`        | list of strings | The paths of the git submodules whose commit differs between the base and the head, in byte order; empty when none                                                                                            |
| `migration_files_changed` | boolean         | `true` when a migration file was added, changed, removed or moved between the base and the head, and `true` when git cannot say; `false` only when git says that none was                                     |
| `migrations_removed`      | list of strings | The paths of the migrations the base has and the head removed, in byte order; empty when none                                                                                                                 |
| `migrations_edited`       | list of strings | The paths of the migrations the base has and the head edited, in byte order; empty when none                                                                                                                  |
| `base_taken_as_empty`     | boolean         | `true` when the base had no migrations yet, so the run compared with an empty database in its place ([below](#a-base-with-no-migrations-yet)); `false` otherwise. For a gate, the base is the deployed commit |

A database that was given has no `image`: nothing was started. Its `major_from` is `database` unless
the option or the config named a major, which the database must then run. A gate's major always
comes from the database it checks, so its `major_from` is `database`.

`submodules_moved` is read from the two commits' trees (a commit git cannot read lists none): each submodule is an entry of mode `160000`,
and one that is at another commit in the head than in the base, or that only one of the commits
holds, is listed. It is more than [`submodules`](#the-review-record), which only says that a
`.gitmodules` file is there: the replay does not check submodules out, so a migration that moved
inside one was not run. For a gate the two commits are the deployed commit and the head. A commit
git cannot read lists none.

`migration_files_changed` is read from the paths that differ between the same two commits. A file
counts as a migration file by its path alone: a `.sql` file, or a file in a folder whose name holds
`migrat`, `drizzle`, `alembic` or `changelog`, in capitals or not. A file that moved counts by both
its old and its new path, so moving a migration file out of such a folder, or into one, is a change.
It says that a migration file differs, never that the schema does: a migration that adds only a view
makes it `true` while `changes` stays empty. When git cannot say, it is `true`. The GitHub Action
reads it to decide [when it comments](github-action.md#when-it-comments).

`migrations_removed` and `migrations_edited` are read from the same two commits, and list every such
file, where a report shows the first 10. Only a migration whose name starts with a number is listed,
and one that moved with its content unchanged is not
([which files count](how-it-works.md#a-merged-migration-removed-or-edited)). A database that ran one
skips it from then on, so `changes` and `outcome` say nothing of it. When git cannot say, both are
empty.

#### A base with no migrations yet

`base_taken_as_empty` is `true` when the run took the base as an empty database, because the base
had no migrations yet. That is so when all of these hold:

- The base commit holds no migration file, and the head holds at least one.
- The install or migrate command failed at the base commit with an exit code. A time limit or a
  signal stops the run instead.
- The failed command made no table in the schemas compared, no enum type, and none of the schemas
  the config lists.

The run then goes on, with an empty database in the base's place. The text says so under the two
lines that name the commits (`main has no migrations yet: compared with an empty database`), and the
pull request comment of a review has a note. The verdict, the counts and the exit code are those
of any run. If the head's command fails too, the run stops with the head's own error. A command
that does not fail at the base, as one with [a guard](migrate-command.md#the-guard) does not, leaves
the field `false`. For a gate, the base is the deployed commit
([First deploy](gate.md#first-deploy)).

#### The image of a run

When the Bfloo CLI started the throwaway database, `image` says what from:

| Field    | Type           | Holds                                                                                                                                                 |
| -------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`   | string         | The image as it was given to Docker                                                                                                                   |
| `digest` | string or null | The image's repository digest, the `sha256:…` of a pinned image name; `null` for an image with none, such as one built locally                        |
| `from`   | string         | Who chose the image: `pinned` (the pinned image of the major), `config` (the `image` of the databases the run replays) or `option` (`--engine-image`) |

### The schemas a run compared

`schemas` says which schemas the run compared and which it did not, each as a list of names (never
an object keyed by a name, so a schema called anything is one more item):

| Field          | Type            | Holds                                                                                                                                                                                                                                                    |
| -------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compared`     | list of strings | The schemas [`bfloo/config.yaml`](config.md#databases) lists for the database the run checked that some database the run read has, in the file's order                                                                                                   |
| `not_compared` | list of strings | Every other schema the databases the run read have, empty ones included, in byte order. PostgreSQL's own schemas and `bfloo`'s are never listed                                                                                                          |
| `not_found`    | list of strings | The listed schemas that none of those databases has, in the file's order: a name misspelt, or a schema your migrations never make. Empty when each listed schema is in one                                                                               |
| `removed`      | list of strings | A review's only: the schemas the file at the merge base lists for the database the run checked that the file the review read no longer does, in the base's order. Empty when the pull request took none off, or when the merge base has no readable file |

The file's list is `compared` and `not_found` together. The databases the run read are, for a
review, the replay's database at the base and at the head, and for a gate, the one at the deployed
commit, the one at the head and the target. `not_compared` and
[`left_out`](#the-review-record) are two lists: `left_out` holds tables of the schemas compared
that are not compared (a migration tool's own table, say), `not_compared` holds whole schemas. A
run in which `compared` would be empty, because `not_found` holds every listed name, is refused, as
a problem of kind [`config`](#problems), and writes no record. Which schemas are compared is
[`schemas`](config.md#databases) in the config.

### The references into schemas not compared

`references` lists what the tables of the schemas compared refer to in schemas that are not
compared (a foreign key to `auth.users`, a column of type `citext` made in `extensions`): the head's
references, in the order the snapshot reads them (by the target's schema and name, then the
referrer's), as a list, never an object keyed by a name. A reference is no finding: it changes no
count and no outcome. It is what a pass leaves to the schemas the run did not compare
([how it is read](how-it-works.md#references-into-schemas-not-compared)):

```json
{
  "target": { "schema": "auth", "name": ["users", "id"] },
  "from": {
    "schema": "public",
    "table": "profiles",
    "columns": ["id"],
    "name": "profiles_id_fkey"
  },
  "kind": "foreign_key",
  "added": true
}
```

| Field    | Type            | Holds                                                                                                                                                          |
| -------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `target` | object          | What is referred to: its `schema` and its `name`, a list of parts                                                                                              |
| `from`   | object          | What refers: its `schema`, its `table`, its `columns` (of a column or a foreign key; else empty) and its `name` (of the constraint or index; `null` otherwise) |
| `kind`   | string          | How it refers, one of the values below                                                                                                                         |
| `added`  | boolean or null | In a review, whether the change adds the reference; in a gate, `null`                                                                                          |

A target's `name` is one part for a table alone, a type (`["citext"]`), a function with its argument
types (`["is_slug(text)"]`) or a collation, and two for the column of a table (`["users", "id"]`);
the columns of a key of several are one part (`["users", "(id, tenant_id)"]`).

A review's `added` is `true` when the base has no reference with the same names: the referrer's
schema, table, columns and constraint or index name, the kind, and the target's schema and name.
A table, column, constraint or index that was renamed is a new referrer, so what it refers to is
`added`; a key dropped and made again under its name is not. A gate lists the references of the
replayed head, which is what the deploy makes, so there is nothing to compare with and `added` is
`null` in every one.

The `kind` values, each with the words the text says it in
([what each means](how-it-works.md#references-into-schemas-not-compared)):

| `kind`                 | The words              |
| ---------------------- | ---------------------- |
| `foreign_key`          | `foreign key <name>`   |
| `column_type`          | `column type`          |
| `default`              | `default`              |
| `generated_expression` | `generated expression` |
| `collation`            | `collation`            |
| `check`                | `check <name>`         |
| `index`                | `index <name>`         |
| `partition`            | `partition`            |
| `inherits`             | `inherits`             |
| `table_type`           | `table type`           |
| `depends_on`           | `depends on it`        |

A new kind is a field added: it does not raise the [format version](#format-version), so a script
should treat a `kind` it does not know as `depends_on`.

### Accepted dangers

Every finding has an `accepted` field: `null` when it was not let through, else an object with:

| Field   | Type   | Holds                                                                                                                                  |
| ------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `by`    | string | `file` when the project's `bfloo/accepted-dangers.yaml` accepted it, `flag` for `--accept-danger`                                      |
| `match` | string | How the entry matched; for `by` `file` only: `exact`, or `final_type`, see below                                                       |
| `entry` | object | The entry of the file that accepted it; for `by` `file` only: `path`, `line`, `reason`, `new` and, for `final_type`, `from`, see below |

`entry.path` is the file's path from the repository's root, with `/`; `entry.line` the line the
entry starts on, from 1; `entry.reason` the reason the entry gives, as written; `entry.new` is
`true` when the file at the base holds no entry with the same code, database and keys, and `false`
for an entry from before (the merge base for a review, the commit deployed for a gate). `match` is
`exact` when every key the entry's code takes equals the finding's, which is every review's
acceptance, and `final_type` when a gate accepted a type change (`type-changed` or
`type-changed-unknown`) by its final type alone, whatever the entry says it went from: then
`entry.from` is the entry's own `from`, as written, beside its other fields, and an `exact`
acceptance has no `entry.from`
([how the gate matches](gate.md#a-deploy-that-spans-several-pull-requests)):

```json
{
  "by": "file",
  "match": "final_type",
  "entry": {
    "path": "bfloo/accepted-dangers.yaml",
    "line": 2,
    "reason": "Every amount fits two decimals.",
    "new": true,
    "from": "bigint"
  }
}
```

A danger the file accepts is `by` `file` even when `--accept-danger` was given. There is no
separate list of accepted findings: the findings are the same as before, accepted or not, `counts`
counts them all, and `counts.accepted` says how many were let through. A review is `passed` when
every `danger` has an `accepted` that is not `null`. These fields were added without a new
`format_version`, and so were `match` and `entry.from`. The file that makes an entry is told in
[Accepted dangers](accepted-dangers.md).

Each finding has these fields:

| Field        | Type            | Holds                                                                                                                |
| ------------ | --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `code`       | string          | The finding's code, such as `column-dropped`                                                                         |
| `severity`   | string          | `danger`, `warning` or `note`                                                                                        |
| `table`      | object          | `namespace` and `name`. Every finding but an enum type's                                                             |
| `column`     | string or null  | The column. A finding about a table or a partition has `null`                                                        |
| `constraint` | string          | The constraint's name. A constraint finding only                                                                     |
| `index`      | string          | The index's name. An index finding only                                                                              |
| `enum_type`  | object          | `namespace` and `name`. An enum type finding only                                                                    |
| `changes`    | list of objects | Every change it takes in, in the diff's order ([below](#a-findings-changes))                                         |
| `partitions` | array           | The partitions the finding also holds for: `[]`, or `{ "namespace", "name" }` each ([below](#a-findings-partitions)) |
| `facts`      | object          | Details behind it, such as the type before and after                                                                 |
| `sentence`   | string          | One sentence in Markdown, each name in a code span; its words are not kept between releases                          |
| `docs`       | string          | The link to its section of the [findings page](findings.md), at the release's tag                                    |
| `accepted`   | object or null  | How it was let through, or `null` ([above](#accepted-dangers))                                                       |

`docs` opens the page of the release that wrote the record, at that release's tag, so it keeps
leading to the section that release meant. A build from source links the page on the `main` branch.

A finding has `column` (a table or column finding), `constraint` (a constraint finding), `index` (an
index finding) or `enum_type` (an enum finding); read `code` first. `facts` is a flat object of
strings, numbers, booleans and nulls. Its keys differ by code, and the findings page does not list
them yet, so read `sentence` for the words and `code` and `severity` for the logic.

#### A finding's changes

A finding's `changes` holds every change it takes in, each the same as the entry of the record's
`changes` (its `sql` included), in the diff's order. Most findings take in one change, and a column
replaced two (the column removed and the one added). A table dropped (`table-dropped`) and a column dropped
(`column-dropped`) also take in the constraint and index removals PostgreSQL makes with the drop:
an index on the dropped column, a check over it, a foreign key of the table or of another table
that points at the dropped table or column. Those removals tell no finding of their own, and are in
the finding of the drop, so a program can see what a drop took with it.

#### A finding's partitions

A change made on a partitioned table, which PostgreSQL makes on every partition too, is one finding
on the table ([A change to a partitioned table](findings.md#a-change-to-a-partitioned-table)), and
its `partitions` lists the partitions it was folded from: `{ "namespace", "name" }` each, at any
depth, ordered by schema then name. It is `[]` for a finding that covers none, and every finding has
the field. A `table-dropped` lists every partition the drop takes, and its `sentence` says how many,
as in "`events` is dropped with its 6 partitions: its data is lost."; any other finding's `sentence`
ends with them, as in "`orders.payload` is dropped: its data is lost. Also in its 3 partitions:
`orders_asia`, `orders_eu` and `orders_us`." The `changes` of the finding is its own, followed by
the changes of its partitions, each as in the record's `changes`, which still lists every
partition's change. The counts count findings, so a partition folded in is not counted again.

Each `left_out` entry has `namespace`, `name` and `why`: `bfloo` (a table of the Bfloo CLI's own),
`extension` (a table an extension made, with its `extension` name) or `bookkeeping` (a migration
tool's own table, with its `tool`).

`engine_version` is the full version of the throwaway server the migrations were replayed on, as
the server names it (`16.16`, a string), read before the team's commands ran, so a record says
which server judged the change. It is a PostgreSQL version, as PostgreSQL is the only engine the
Bfloo CLI works with today. The throwaway runs the major the replay is meant for: the
database's own for `gate`; for `review`, the option, the config's `version` or the database's own,
else 16. A throwaway of another major is refused (a run that could not be made, `no_database`), so
the major of `engine_version` is that one.

`submodules` is `true` when the base commit or the head commit holds a `.gitmodules` file at the
repository's root, read as the commit holds it. The replay checks the two commits out as git
worktrees, which leave a submodule's folder empty, so a migration inside a submodule was not run;
the text and the comment say so once, and this field says it to a program. It changes no exit code.

`checked` and `not_checked` are the same two lists in every record, a review's and a gate's, each
item a name: what a snapshot reads and what it does not. [How it
works](how-it-works.md#what-a-snapshot-reads) has every name of both lists and what each covers. A
name keeps its meaning, and moves from `not_checked` to `checked` when the Bfloo CLI starts to read
the whole kind. A `passed` outcome speaks only for what is in `checked`: a migration that changes
only what is not in `checked` produces no finding, whether a name in `not_checked` lists it or not.
A program that wants to know what a pass speaks for reads `checked`.

### The change kinds

Every entry of `changes` has a `type`. The kinds, one line each:

| `type`                    | Means                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `table-added`             | A table the head has and the base lacks; a partition has its `parent`                  |
| `table-removed`           | A table the base has and the head lacks; a partition has its `parent`                  |
| `table-renamed`           | A table kept under another name in the same schema                                     |
| `table-moved`             | A table kept in another schema, maybe renamed too                                      |
| `table-kind-changed`      | A table plain on one side and partitioned on the other                                 |
| `partition-key-changed`   | A partitioned table split by another key; in a gate's `drift` only                     |
| `partition-attached`      | A table that became a partition of another                                             |
| `partition-bound-changed` | A partition kept, with another bound                                                   |
| `partition-detached`      | A partition that is a table of its own now                                             |
| `column-added`            | A column the head has and the base lacks                                               |
| `column-removed`          | A column the base has and the head lacks                                               |
| `column-renamed`          | A column kept under another name                                                       |
| `column-changed`          | A kept column whose type, NOT NULL, default, identity, generation or collation changed |
| `constraint-added`        | A constraint the head's table has and the base's lacks                                 |
| `constraint-removed`      | A constraint the base's table has and the head's lacks                                 |
| `constraint-renamed`      | A constraint kept under another name                                                   |
| `constraint-made-again`   | A constraint dropped and made again with the same rule                                 |
| `constraint-changed`      | A kept constraint whose rule or settings changed; lists the changed `fields`           |
| `index-added`             | An index the head's table has and the base's lacks                                     |
| `index-removed`           | An index the base's table has and the head's lacks                                     |
| `index-renamed`           | An index kept under another name                                                       |
| `index-changed`           | A kept index whose definition changed; lists the changed `fields`                      |
| `enum-added`              | An enum type the head has and the base lacks                                           |
| `enum-removed`            | An enum type the base has and the head lacks                                           |
| `enum-renamed`            | An enum type kept under another name                                                   |
| `enum-moved`              | An enum type kept in another schema                                                    |
| `enum-label-added`        | A label added to an enum type                                                          |
| `enum-label-removed`      | A label taken out of an enum type                                                      |
| `enum-label-renamed`      | A label kept under another name                                                        |
| `enum-labels-reordered`   | An enum type whose labels are the same in another order                                |

A `table-added` or `table-removed` that is a partition has a `parent`, the partitioned table it
belongs to, as `{ "namespace": "public", "name": "ticks" }`: by its name in the head for a table
added and in the base for a table removed. A table that is no partition has no `parent` field. The
comment names such a change a partition (``Partition **`ticks_2026_11`** of `ticks` added.``).

A `partition-key-changed` has the `table` and `partition_key`, an object of `before` and `after`:
the key as PostgreSQL prints it, `before` as the deployed commit's migrations make it and `after`
as the target has it, such as `{ "before": "RANGE (created_at)", "after": "LIST (region)" }`. The
printed keys are shown and are not what the gate compared (it compares what each part of the key
refers to). A table whose key is told has no `partition-bound-changed` for its partitions, as the
key says it; a partition attached to it or detached from it still has its change. Only a gate's
`drift` has a `partition-key-changed`: a review compares one database, where a migration that
changes a partitioned table's key drops the table and makes it again, as a `table-removed` and a
`table-added`.

> **Note:** The kinds are named in the record, but the full shape of each change is not a promise
> yet, except a gate's [`differences`](#what-differs-in-a-change). A change's fields (the column
> object above, a constraint's or an index's `before` and `after`) may be added to, renamed or
> removed. Read `type` and the names (`table`, `column`), and treat the rest as detail.
> Fields that name a record field, such as the `fields` of a changed constraint, are written in
> snake_case too (`on_delete`).

### What differs in a change

A gate's `drift` entry of the type `column-changed`, `constraint-changed`, `index-changed`,
`partition-bound-changed` or `partition-key-changed` also has `differences`, a list with one item
for each thing that differs in the definition: `{ "part", "kind", "before", "after" }`, where
`part` is the part of the table it is in, `kind` what differs, `before` what the deployed commit's
migrations make and `after` what the target has, both in words. A side that is `none` has nothing
there: no collation, no such part. The list is never empty and holds only what the gate found; a
change may name a field in `fields` whose difference is told by another field (a constraint's state
is told by `validated` and `enforced`). A review's changes have no `differences`: it compares one
database, where a change is the migration's own.

| `part`       | The difference is in                                                |
| ------------ | ------------------------------------------------------------------- |
| `type`       | A column's type                                                     |
| `collation`  | A column's collation                                                |
| `default`    | A column's default                                                  |
| `generated`  | A column's generation expression                                    |
| `check`      | A check constraint                                                  |
| `constraint` | Another constraint: a primary key, unique, exclusion or foreign key |
| `index`      | An index                                                            |
| `key`        | The key a partitioned table is split by                             |
| `bound`      | The bounds of a partition                                           |

| `kind`           | Means                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `calls`          | Another function is called: `public.norm(text)` against `extensions.norm(text)`                                                              |
| `uses`           | Two functions that print alike are not the same: `similarity(text, text) of pg_trgm` against `similarity(text, text) of your own (public)`   |
| `operator`       | Another operator                                                                                                                             |
| `type`           | Another type                                                                                                                                 |
| `collation`      | Another collation                                                                                                                            |
| `operator_class` | Another operator class, as `gin_trgm_ops (gin)`                                                                                              |
| `relation`       | Another table, sequence, index or other relation that a `regclass` constant or a foreign key points at: `public.owners` against `app.owners` |
| `column`         | Another column of the table                                                                                                                  |
| `constant`       | Another constant, as the value it holds: `0.3` against `0.4`                                                                                 |
| `shape`          | Something else differs; both sides are the definition as PostgreSQL prints it                                                                |

An object of yours is written with its schema, `public.norm(text)`, and an extension's with the
extension, `similarity(text, text) of pg_trgm`. A constant of a type the gate has no words for is a
`shape`, never its bytes. A constraint's or an index's parts are checked in order, and the first
part that differs is told; within that part every difference is listed. This is the `drift` of a
check on `users` whose limit is 4 on the target and 3 in the deployed commit's migrations (the other
fields of the change are left out):

```json
{
  "type": "constraint-changed",
  "table": { "namespace": "public", "name": "users" },
  "fields": ["definition"],
  "differences": [{ "part": "check", "kind": "constant", "before": "3", "after": "4" }]
}
```

The kinds, and the `differences` of a change, are named by the [versioning page](versioning.md)
as kept within `0.x`.

### The SQL of a change

Every entry of a review's `changes`, and every change a finding takes in, has `sql`: the statements
that make that change, as text, each ending with `;`, one to a line. The Bfloo CLI compares two
structures and never sees the statements your migrations ran, so it writes this SQL itself, from
the two structures: it is not what your migrations ran, and it is not a migration to run as it is.
It shows a reader what the change comes to in plain SQL, whichever tool wrote the migrations.

```json
{
  "type": "table-renamed",
  "before": { "namespace": "public", "name": "candles" },
  "after": { "namespace": "public", "name": "ohlc" },
  "sql": "ALTER TABLE public.candles RENAME TO ohlc;"
}
```

- Every name is written as PostgreSQL's own `quote_ident` writes it (in double quotes when it needs
  them), and every table, index and type with its schema.
- A definition PostgreSQL printed (a constraint's, an index's, a default, a generated expression, a
  partition's bounds) is written as it printed it.
- A change can take more than one statement: a label taken out of an enum type has no statement of
  its own in PostgreSQL, so it is the type renamed out of the way, made again with the labels it
  has now, every column that used it moved to the new type, and the old type dropped; a table added
  is its `CREATE TABLE`, then its keys and its indexes.
- A line that begins with `--` is a comment. A change the Bfloo CLI cannot write exactly is one
  comment, `-- the Bfloo CLI cannot write this change as SQL: <why>`, and never a statement that
  would be wrong: a table that is plain on one side and partitioned on the other (PostgreSQL has no
  statement for it), a column whose default draws from a sequence the structure does not hold, an
  index that is not valid, tables dropped together that point at each other with foreign keys, an
  enum type made again (a label taken out, or the labels put in another order) that has a generated
  column of the type or whose old copy would wait under a name, `<name>_old`, that a type has
  already, a rename to a name that another object of the same kind holds in the earlier structure
  (a table, column, constraint, index or enum type, as when two swap names, a rename chain, or a
  name a dropped object had: the renames run first, so the name is still taken), and a primary key
  or unique constraint that must be dropped and added again while a foreign key points at it
  (PostgreSQL does not let go of a key a foreign key points at). A column PostgreSQL cannot change
  in place (it becomes generated, stops being a virtual column, or changes between stored and
  virtual) is dropped and added again, after a comment that says it loses what it holds, moves
  after the table's other columns, and drops the indexes and constraints over it, which the changes
  do not list.
- A column of a partition that stays attached to its parent with the same bounds has no statement
  of its own: its parent's change of the column makes it there too, which a comment line says. A
  check the partition has only because its parent has it, added, dropped, renamed or changed, is the
  same: its parent's change makes it on the partition, and a comment line says so.
- A label added to an enum type is `ALTER TYPE ... ADD VALUE`, and PostgreSQL does not let its
  transaction use the new label before it commits: a script that adds a label and uses it runs in
  more than one transaction.
- The statements of a change name tables, columns, constraints and indexes as they are named after
  the renames the pull request makes, so they run after those.
- `changes` is in the diff's order, which keeps a table's changes together. That order does not
  always run as it is: a foreign key has to be dropped before the table it points at, and an enum
  type made before the column that uses it. To run the statements of several changes, put them in
  this order: enum types renamed or moved; tables renamed or moved; columns, constraints and
  indexes renamed; partitions detached; constraints and indexes dropped, foreign keys first; tables
  dropped, a table that others depend on after them; enum types made, and labels added or renamed;
  enum types made again; tables made, a partitioned table before its partitions; columns added,
  dropped and changed; partitions attached; constraints and indexes added, but foreign keys;
  foreign keys added; enum types dropped, the old type of one made again included. Within one step
  keep the order of `changes`, and write the rebuild of an enum type once, though several of its
  labels were dropped.

A gate's record has `sql` on its `changes`, which are the changes from the deployed commit's
migrations to the head's, and not on its `drift`.

### Columns, constraints and indexes in a change

A change holds a column, a constraint or an index as an object of its own, wherever the change is
(the record's `changes`, a finding's `changes` and a gate's `drift`). A column is the `column` of a
`column-added` and a `column-removed`; a constraint is the `constraint` of a `constraint-added` and
a `constraint-removed`, and the `before` and `after` of a `constraint-made-again` and a
`constraint-changed`; an index is the `index` of an `index-added` and an `index-removed`, and the
`before` and `after` of an `index-changed`. The record names the columns a constraint and an index
use, in the key's order, and holds none of PostgreSQL's own numbers for them: no object id, no
column number, and none of the forms PostgreSQL stores for an expression. An expression, such as
the key of an index on `lower(email)`, is written as PostgreSQL prints it.

The `before` and `after` of a change each name the columns as their own side has them. In a gate's
`drift`, `before` names them as the deployed commit's migrations make them and `after` as the target
has them; in a review, `before` as the base makes them and `after` as the head does. A column
renamed in the same change shows under its new name in `after.columns` and its old one in
`before.columns`, and `columns` is not in `fields`: a renamed column is the same column.

A `constraint-changed` or an `index-changed` can list in `fields` a part whose difference is only
in how PostgreSQL stores it, which the record does not carry, so its `before` and `after` can read
the same there: a check whose column changed type, for one, lists `check` though its `definition`
can read the same. In a gate, [`differences`](#what-differs-in-a-change) says what differs in words.

A column has these fields:

| Field                | Type           | Holds                                                                                                                                                           |
| -------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`               | string         | The column's name                                                                                                                                               |
| `type`               | string         | The type as PostgreSQL prints it, with its length or precision: `text`, `numeric(10,2)`                                                                         |
| `not_null`           | boolean        | Whether the column refuses null; `true` for a `NOT NULL` added `NOT VALID` too                                                                                  |
| `not_null_validated` | boolean        | Whether PostgreSQL has checked what the table already held against the column's `NOT NULL`; `false` only for one added `NOT VALID`, `true` before PostgreSQL 18 |
| `default`            | string or null | The default as PostgreSQL prints it; `null` for none, and for a generated column                                                                                |
| `identity`           | string or null | How the column is an identity column, `always` or `by default`; `null` for any other                                                                            |
| `generated`          | string or null | The expression of a generated column, stored or virtual, as PostgreSQL prints it; `null` for a column that is not generated                                     |
| `generated_kind`     | string or null | `stored` or `virtual` (PostgreSQL 18 and later) for a generated column; `null` for any other                                                                    |
| `collation`          | string or null | The collation, where it differs from the type's own; `null` otherwise                                                                                           |

A constraint has these fields:

| Field        | Type           | Holds                                                                                                                                                                                                                         |
| ------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | string         | The constraint's name                                                                                                                                                                                                         |
| `kind`       | string         | `primary-key`, `unique`, `foreign-key`, `check` or `exclusion`                                                                                                                                                                |
| `definition` | string         | The constraint as PostgreSQL prints it, `NOT VALID` or `NOT ENFORCED` included                                                                                                                                                |
| `columns`    | list           | The names of the columns it covers, in the key's order; empty for a check over no column; an expression of an exclusion constraint as printed; a check's reference to the whole row as the table's name and `.*` (`orders.*`) |
| `deferrable` | boolean        | Whether it may be deferred to the end of a transaction                                                                                                                                                                        |
| `deferred`   | boolean        | Whether it is deferred until then by default                                                                                                                                                                                  |
| `validated`  | boolean        | Whether PostgreSQL has checked what the table already held; `false` for `NOT VALID`, and for `NOT ENFORCED`                                                                                                                   |
| `enforced`   | boolean        | Whether PostgreSQL checks data against it; `false` for `NOT ENFORCED` (PostgreSQL 18 and later), `true` before                                                                                                                |
| `references` | object or null | The table a foreign key points at; `null` for any other kind                                                                                                                                                                  |
| `no_inherit` | boolean        | Whether a check is `NO INHERIT`; `false` for any other kind                                                                                                                                                                   |

The `references` of a foreign key has these fields:

| Field               | Type   | Holds                                                                                                           |
| ------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| `namespace`         | string | The schema of the table it points at, in a schema the run compares or not                                       |
| `name`              | string | The table it points at                                                                                          |
| `columns`           | list   | The names of the columns it points at, in the key's order                                                       |
| `on_update`         | string | What happens to the rows when a key is updated: `no action`, `restrict`, `cascade`, `set null` or `set default` |
| `on_delete`         | string | What happens to the rows when a row is deleted, one of the same five                                            |
| `on_delete_columns` | list   | The names of the columns of `ON DELETE SET NULL (...)` or `SET DEFAULT (...)`; empty when the action names none |
| `match`             | string | How a null in a composite key is matched: `simple`, `full` or `partial`                                         |

An index has these fields:

| Field                | Type         | Holds                                                                                                         |
| -------------------- | ------------ | ------------------------------------------------------------------------------------------------------------- |
| `name`               | string       | The index's name                                                                                              |
| `definition`         | string       | The `CREATE INDEX` statement that makes it, as PostgreSQL prints it                                           |
| `method`             | string       | The access method: `btree`, `hash`, `gin`, `gist`, `brin`, `spgist`, or one an extension adds                 |
| `unique`             | boolean      | Whether it refuses duplicates                                                                                 |
| `columns`            | list         | The key's names, in key order; a key that is an expression is written as PostgreSQL prints it, `lower(email)` |
| `includes`           | list         | The names of the `INCLUDE` columns, in order; empty for none                                                  |
| `nulls_not_distinct` | boolean      | Whether a unique index counts nulls as equal                                                                  |
| `valid`              | boolean      | Whether the index is usable: `false` for one a failed `CREATE INDEX CONCURRENTLY` left behind                 |
| `options`            | list or null | The storage options (`fillfactor=50`), in byte order; `null` for none                                         |

A `constraint-renamed`, an `index-renamed` and an `enum-label-renamed` have the `before` and
`after` names, and no id. A `column-renamed` has the `before` and `after` names too, and no column
number.

The `column` of a `column-changed` is an object too, with only `name`, so `column.name` reads the
name in all three changes. What changed is in its `fields`.

A `column-changed` that adds `NOT NULL` as `NOT VALID` also has `not_null_not_valid`, `true`; it is
left out in every other case. A `column-changed` whose type changes to one that prints the same, as
when a domain is dropped and made again over another type, also has `type_over`, `{before, after}`:
the types under each side's domain, such as `{ "before": "integer", "after": "bigint" }`, a chain
named as `public.d1 over integer` for a domain over a domain, and `null` for a side with no domain;
it is left out whenever the two type names differ or neither side has a domain. A `column-changed` whose column is generated
after the change also has `generation`, an object of `kind` (`stored` or `virtual`), `expression`
and `not_null`, as the later snapshot has them, whether or not those changed; it is left out for a
column that is not generated.
A `NOT NULL` is a property of its column: it is never an entry of a table's constraints.

The `fields` of a `column-changed` can hold `not_null_validated` and `generated_kind` (each as
`{before, after}`), and the `fields` of a `constraint-changed`, a list of names, can hold `enforced`.
`not_null_validated` changes only while the column is `NOT NULL` before and after; a `NOT NULL`
added or dropped carries its validity in `not_null_not_valid`, not as a second field.

A constraint's state is told once. Its `definition` is as PostgreSQL prints it, and PostgreSQL ends
it with `NOT VALID` or `NOT ENFORCED` when the constraint is in that state; between two databases
that state is told by `validated` and `enforced`, and `definition` is listed in `fields` only when
the rule itself differs (another column, another check), beside the state if that differs too. On
the gate, the printed `definition` is shown and is not what the gate compares: it compares what the
rule refers to, so two databases that print one rule differently are the same, and two that print
it alike are not when what it refers to is another. `definition` in `fields` says that the rule
differs, whatever the two printed texts say.

## The gate record

[`bfloo gate --json`](gate.md#json-output) prints the gate record, and `--record <file>` writes it.
It has every field of the review record, and five differences: `deployed` in place of `base`,
`environment`, `drift` and `outcome`, and a `rows` in each finding
([below](#a-findings-rows)). This is the tail of a real record, from a gate that found a
column on the target that the deployed commit's migrations do not make (the fields
before `counts` are left out):

```json
{
  ...
  "environment": "production",
  "drift": [
    {
      "type": "column-added",
      "table": {
        "namespace": "public",
        "name": "users"
      },
      "column": {
        "name": "phone",
        "type": "text",
        "not_null": false,
        "not_null_validated": true,
        "default": null,
        "identity": null,
        "generated": null,
        "generated_kind": null,
        "collation": null
      }
    }
  ],
  "outcome": "blocked"
}
```

| Field         | Type            | Holds                                                                                                        |
| ------------- | --------------- | ------------------------------------------------------------------------------------------------------------ |
| `environment` | string          | The config's environment whose database was the target; never its address                                    |
| `deployed`    | object          | `ref`, the commit deployed to the target now as you gave it, and `commit`, its full hash; in place of `base` |
| `drift`       | list of objects | What differs between the deployed commit's migrations and the target; empty when none                        |
| `outcome`     | string          | `blocked` when there is drift or a danger not accepted, else `passed`                                        |

A gate's record has `deployed` where a review's has `base`, and no `base` at all. `deployed` is the
commit given to `--deployed`, as you gave it, not a merge base. `changes` and `findings` are those
of the deployed commit's migrations to the head's. `drift` is written in the same change kinds,
from the deployed commit's structure to the target's: a `column-added` in it is a column that
exists only on the target. In a gate `database` is the name of the target's database in the
config, which an entry's `database` in the project's file is matched to. A finding's `accepted`
says whether the file accepted it (`by` `file`) or `--accept-danger` let it through (`by` `flag`),
as [described above](#accepted-dangers), and `counts.accepted` counts both. Its `references` are
those of the replayed head, each with `added` `null`
([above](#the-references-into-schemas-not-compared)). The target's left-out tables are in
`left_out` with the others, and `run.major_from` is always `database`, as the target decides the
major.

The `run` of a gate has the fields of [a review's](#how-the-run-was-made). This is the `run` of a
first deploy, where the deployed commit had no migrations yet and the gate took it as an empty
database ([First deploy](gate.md#first-deploy)):

```json
{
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
  "migrations_edited": [],
  "base_taken_as_empty": true
}
```

A gate whose counts say the migration fails still has `outcome` `passed` and exit code `0`: the
gate counts before the migration runs, and cannot see whether the migration changes those rows
first. To stop a deploy on the rows a gate counted, run the `jq` command of
[Rows it counts in the target](gate.md#rows-it-counts-in-the-target) on the record. It reads each
finding's `rows` ([below](#a-findings-rows)).

### A finding's rows

Every finding of a gate's record has `rows`: what the gate counted for it on the target, or `null`
when it counted nothing for it. It is `null` for a finding of a kind the gate does not count, for
every finding when `--no-rows` is given, and for a finding about a table or column the deployed
commit's database lacks. A review record's findings have no `rows` at all, as a review never
connects to a database. [What the gate counts](gate.md#rows-it-counts-in-the-target) is on its page,
and [how each count is made](gate-rows.md) on the page of the rows. The fields of a `rows` that is
not `null`:

| Field            | Type           | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `counted`        | string         | What the count is of, `"null"`, `"all"`, `"duplicate"`, `"failing_check"`, `"label"`, `"not_fitting"`, `"orphan"` or `"value"` ([below](#the-values-of-counted)). Set even when no count was made, as it says what the count would have been of                                                                                                                                                                                                                 |
| `count`          | number or null | The rows counted, exactly, never a sample or a cap; for a partitioned table the change drops, or drops a column of, the sum over its partitions; `null` when `not_counted` is set                                                                                                                                                                                                                                                                               |
| `changed`        | number or null | For a count of `"not_fitting"`, the rows whose value the migration changes without failing on it: a `numeric` it rounds, a text whose trailing spaces it cuts; `0` when there are none, and no row is in both `count` and `changed`; `null` for any other count, and when `not_counted` is set                                                                                                                                                                  |
| `sequence_value` | string or null | For a count of `"not_fitting"` on an identity column, the last value of the column's sequence when the new type cannot hold it, which the migration fails on whatever the rows hold (`count` can be `0`); text, such as `"3000000000"`, as it can pass what a JSON number holds exactly; `null` when it fits, for any other count, and when `not_counted` is set                                                                                                |
| `table_rows`     | number or null | The rows the table held, from the same read as `count`, or of its local tables, when it has a foreign partition or child; for a partitioned table the change drops, or drops a column of, the sum over its partitions; `null` when `not_counted` is set                                                                                                                                                                                                         |
| `values`         | number or null | For a count of `"duplicate"`, the values held by more than one row, `count` being the rows that hold them; `null` for any other count, and when `not_counted` is set                                                                                                                                                                                                                                                                                            |
| `name_in_target` | string or null | The full name the target has for what was counted, `public.orders.shipped` for a column and `public.orders` for a table or a key's table, when the change renames or moves it; `null` when the name is the same on both sides                                                                                                                                                                                                                                   |
| `query`          | string or null | A read-only statement that lists the rows counted, to run on the target with your own access, such as `SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;`; for `"not_fitting"`, the rows the migration fails on or, when there are none, those it changes; `null` when there is no such row, and for a table counted over its local tables, as a query through the table would read its foreign table. The Bfloo CLI never runs it |
| `not_counted`    | string or null | Why there is no number, one of [the values below](#the-values-of-not_counted); `null` when there is one                                                                                                                                                                                                                                                                                                                                                         |

Exactly one of `count` and `not_counted` is `null`: a finding with a number has no reason, and one
with a reason has no number. A record holds numbers and one statement to copy, never the value of a
row.

#### The values of `counted`

| Value             | The count is of                                                                                                                                                                          | Used for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"null"`          | the rows of the finding's table that hold NULL in its column                                                                                                                             | [`not-null-added`](findings.md#not-null-added) on a column kept, and [`not-null-validated`](findings.md#not-null-validated)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `"all"`           | every row of the finding's table                                                                                                                                                         | `not-null-added` on a column the change adds: nothing fills it in the rows the table holds, so each would hold NULL; and [`table-dropped`](findings.md#table-dropped), whose rows the drop loses                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `"duplicate"`     | the rows of the finding's table that share a value of a new unique key with another row                                                                                                  | [`unique-index-added`](findings.md#unique-index-added), and [`constraint-added`](findings.md#constraint-added) for a unique key or a primary key, over columns or expressions, with or without a condition (a partial index), and [`constraint-replaced`](findings.md#constraint-replaced) by one that is validated and enforced                                                                                                                                                                                                                                                                                                       |
| `"failing_check"` | the rows of the finding's table whose check is false, which the statement fails on                                                                                                       | [`constraint-added`](findings.md#constraint-added), [`constraint-validated`](findings.md#constraint-validated) and [`constraint-enforced`](findings.md#constraint-enforced) for a check, and [`constraint-replaced`](findings.md#constraint-replaced) by a check that is validated and enforced; `values` is `null`, and `query` lists the rows that break it, such as `SELECT * FROM public.products AS products WHERE (price > 0) IS FALSE LIMIT 100;` inside the same read-only transaction as a key's                                                                                                                              |
| `"label"`         | the rows of the tables that hold the label the change removes in a column the migration converts, each row once, which the conversion fails on                                           | [`enum-label-removed`](findings.md#enum-label-removed); `values` is `null`, and `query` lists the rows of each table that holds the label, one statement for each, such as `SELECT * FROM ONLY public.orders WHERE status::pg_catalog.text = E'cancelled' LIMIT 100;`                                                                                                                                                                                                                                                                                                                                                                  |
| `"not_fitting"`   | the rows of the finding's table that hold a value the column's new type cannot hold, which the migration fails on; `changed` is the rows it changes instead                              | [`type-changed`](findings.md#type-changed) to a narrower type; `values` is `null`, and `query` lists the rows, such as `SELECT * FROM public.prices WHERE round(amount) NOT BETWEEN -2147483648 AND 2147483647 LIMIT 100;` inside the same read-only transaction as a key's                                                                                                                                                                                                                                                                                                                                                            |
| `"orphan"`        | the rows of the finding's table whose foreign key is set and points at no row of the table it names, which the statement fails on; for a table the change adds, the rows that have a key | [`constraint-added`](findings.md#constraint-added), [`constraint-validated`](findings.md#constraint-validated) and [`constraint-enforced`](findings.md#constraint-enforced) for a foreign key, and [`constraint-replaced`](findings.md#constraint-replaced) by a foreign key that is validated and enforced; `values` is `null`, and `query` lists the rows, such as `SELECT f.* FROM ONLY public.orders AS f WHERE f.customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ONLY public.customers AS r WHERE r.id::integer OPERATOR(pg_catalog.=) f.customer_id::integer) LIMIT 100;` inside the same read-only transaction as a key's |
| `"value"`         | the rows of the finding's table that hold a value in the column the change drops                                                                                                         | [`column-dropped`](findings.md#column-dropped) and [`column-replaced`](findings.md#column-replaced): the column's values, which the drop loses                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

For `"label"`, `count` and `table_rows` span every table with a column the migration converts, a
partitioned table through its partitions, `count` holding each row once, and `query` holds one
statement for each table where a row holds the label.

A partitioned table holds no row of its own, so for a finding about one that the change drops, or
drops a column of, `count` and `table_rows` are the sums over its local partitions, less those the
change detaches first (and, for a dropped column, those it drops as tables), and a foreign
partition is never in them. A partition listed in a finding's `partitions` has no
finding and no `rows` of its own: the table's finding holds the sum. A partition dropped alone, its
table kept, keeps a finding and a `rows` of its own. A finding's code
tells a dropped table from a column added `NOT NULL`, as both are `"all"`.

#### The values of `not_counted`

Each is a fact about the run, never a failure of it: the gate goes on, and `outcome` and the exit
code are as they would be without the count.

| Value                    | There is no number because                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `drift`                  | the target differs from what the deployed commit makes, so nothing was counted                                                                                                                                                                                                                                           |
| `no_read_right`          | the gate's role may not read the table, a column the count reads (a foreign key's other table too) or the sequence of an identity column made a narrower type, or run a function a key or a check calls                                                                                                                  |
| `row_security`           | row security shows the role only some of the table's rows, so no smaller number is given                                                                                                                                                                                                                                 |
| `time_limit`             | the time all the counts of the run may take (`--rows-time-limit`) was spent                                                                                                                                                                                                                                              |
| `gave_way`               | another session needed the table, so the count stopped                                                                                                                                                                                                                                                                   |
| `locked`                 | another session held a lock on the table, and the count does not wait for one                                                                                                                                                                                                                                            |
| `replica_conflict`       | the replica cancelled the read to apply changes                                                                                                                                                                                                                                                                          |
| `no_watch`               | no second connection could be opened to watch the counts, so none was made                                                                                                                                                                                                                                               |
| `new_column`             | a column the unique key, its expression or its condition, the check or the foreign key (of either table) reads is new in this change, so the target has no value of it                                                                                                                                                   |
| `renamed`                | a column the key's expression or condition, or the check's expression, reads is renamed in this change, so the print names it as the target does not                                                                                                                                                                     |
| `not_same`               | a key, check or foreign key column has another type or generation expression after this change (or, in a table the gate does not compare, another type on the target than the replay's), or a class, collation, function, operator or type it uses is unnamed, missing or other on the target, or is one a count refuses |
| `operator_class`         | the key's operator class has an equality of its own, which the count cannot follow, or a foreign key is over a period (PostgreSQL 18), which matches by covering ranges                                                                                                                                                  |
| `foreign_partition`      | the key's table is partitioned and has a foreign partition, at any depth, so PostgreSQL cannot make a unique key or a foreign key on it                                                                                                                                                                                  |
| `partition_not_compared` | a partition of the table the change drops is in a schema the gate does not compare, so its fate cannot be seen                                                                                                                                                                                                           |
| `column_not_compared`    | a column of the type the change removes a label of is in a schema the gate does not compare, so the migration's conversion of it cannot be seen                                                                                                                                                                          |
| `nested_type`            | a column the migration converts holds the type inside a range, a multirange or a composite type, which the count does not read                                                                                                                                                                                           |
| `no_safe_test`           | the column goes from `text` to `integer`, and the target is PostgreSQL 15, which has no test of a text that cannot fail itself (`pg_input_is_valid`)                                                                                                                                                                     |
| `failed`                 | another reason, such as a table the target lacks, or a key's expression or condition, or a check, that raises an error on a row; its words are in the report only                                                                                                                                                        |

A table with a foreign partition or child is never read through the table: its rows are counted
over its local tables, one at a time, and added up, so `count` and `table_rows` are of those rows (a
foreign table's rows are never counted), and `query` is `null`. When a count is not made, the
reason is that of the first of them not counted (`no_read_right`, `row_security`, `time_limit`,
`gave_way`, `locked`, `replica_conflict` or `failed`), and the report names that table before the
words, while the record holds the value alone. A partitioned table the change drops, or drops a
column of, is counted the same way over its local partitions, a foreign one left out, with one more
reason: `partition_not_compared`, when one of its partitions is in a schema the gate does not compare.

A script should take a value it does not know as "not counted, for another reason": a later version
may add values to both lists.

These are the `rows` of four findings. The first has `12` of `48310` rows holding NULL in a column
the change renames (`name_in_target` is the column's name on the target, and the `query` lists the
rows). The second is every row of a table that gets a new `NOT NULL` column, which holds none (so
there is no `query`). The third is a `numeric` column made an `integer`: the migration fails on `2`
rows and rounds `31` more. The fourth is a count that gave way to another session:

```json
{
  "counted": "null",
  "count": 12,
  "changed": null,
  "sequence_value": null,
  "table_rows": 48310,
  "values": null,
  "name_in_target": "public.orders.shipped",
  "query": "SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;",
  "not_counted": null
}
```

```json
{
  "counted": "all",
  "count": 0,
  "changed": null,
  "sequence_value": null,
  "table_rows": 0,
  "values": null,
  "name_in_target": null,
  "query": null,
  "not_counted": null
}
```

```json
{
  "counted": "not_fitting",
  "count": 2,
  "changed": 31,
  "sequence_value": null,
  "table_rows": 9120,
  "values": null,
  "name_in_target": null,
  "query": "BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM public.prices WHERE round(amount) NOT BETWEEN -2147483648 AND 2147483647 LIMIT 100;\nCOMMIT;",
  "not_counted": null
}
```

```json
{
  "counted": "null",
  "count": null,
  "changed": null,
  "sequence_value": null,
  "table_rows": null,
  "values": null,
  "name_in_target": null,
  "query": null,
  "not_counted": "gave_way"
}
```

## Format version

`format_version` is the version of the record's format. It is `1` now. A change that breaks what
this page promises (a field renamed or removed, a field's meaning changed) raises it; a field or a
kind added does not. A script should read `format_version` first and refuse a number it doesn't
know. Which fields the `0.x` releases keep is on [the versioning page](versioning.md).

## What is not promised yet

- The shape of each change beyond its `type`, the names of its table and column, and a gate's
  [`differences`](#what-differs-in-a-change).
- The words of `sql`: the statements are written to be right, and may be written another way later
  (a statement split, or joined).
- The keys of `facts`, which differ by finding code.
- That new fields, new change kinds, new finding codes and new problem kinds will not be added.
  Read the fields you need, and ignore the rest.
- The words of `message` and `sentence`.
- The documents of `init`, `env` and `ping`, apart from their problems.

## See also

- [Exit codes](exit-codes.md), to read before a document.
- [`review`](review.md#json-output) and [`gate`](gate.md#json-output), for their options.
- [Findings](findings.md), for the meaning of each `code`.
- [The GitHub Action](github-action.md), which writes the review record and returns its path.
- [What each version keeps](versioning.md): the fields the `0.x` releases keep.
