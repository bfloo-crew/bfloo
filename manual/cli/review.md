# `bfloo review`

`bfloo review` tells you what a pull request's migrations do to your database before they are
merged. It runs your own migrate command on a throwaway PostgreSQL database, compares the
database's structure before and after the pull request's migrations, and lists each destructive or
risky step as a finding. Use it in CI on every pull request, or by hand on a branch.

It needs no `bfloo/config.yaml`, and it never connects to your own database: it works on the
throwaway one alone.

## Usage

```bash
bfloo review --base <ref> --migrate <command> [options]
```

## Options

| Option             | Value       | Default                                  | What it does                                                                                                                            |
| ------------------ | ----------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `--base`           | `<ref>`     | required                                 | The pull request's base, a branch or a commit. The review starts where the head branched off it.                                        |
| `--head`           | `<ref>`     | `HEAD`                                   | The pull request's head.                                                                                                                |
| `--migrate`        | `<command>` | required                                 | The command that runs your migrations, run in a shell in each checkout.                                                                 |
| `--install`        | `<command>` |                                          | A command to run first in each checkout, such as `npm ci`.                                                                              |
| `--url-variable`   | `<name>`    | `DATABASE_URL`                           | The variable your tool reads the database address from.                                                                                 |
| `--time-limit`     | `<minutes>` | `10`                                     | Minutes each command may run, 1 to 35791.                                                                                               |
| `--postgres-image` | `<image>`   | `postgres:16-alpine`, pinned by a digest | The Docker image of the throwaway PostgreSQL, used when the Bfloo CLI starts the database itself (`BFLOO_REPLAY_DATABASE_URL` not set). |
| `--comment`        | `<file>`    |                                          | Writes the pull request comment's Markdown to this file.                                                                                |
| `--record`         | `<file>`    |                                          | Writes the review record's JSON to this file.                                                                                           |
| `--json`           |             |                                          | Prints the review record as JSON, for scripts and agents.                                                                               |
| `-h`, `--help`     |             |                                          | Shows the help.                                                                                                                         |

`--comment` and `--record` must name two different files. An empty text counts as left out for
every option except `--time-limit`, which refuses it.

## What it reads and writes

**The base is the merge base.** The merge base is the commit where the head's history branched off
the base's, the one `git merge-base` finds. A base branch that has gained migrations since the pull
request started is not judged against what the pull request never changed.

**It reads committed files only.** It makes a temporary checkout of the merge base and another of
the head (git worktrees in a temporary folder, removed when the run ends, however it ends). Files
you have not committed are not there, and neither are `.env` files or `node_modules` that git does
not track.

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
  hold no tables, or the run stops: it will not run your migrations on someone's data. The Bfloo
  CLI leaves the tables your migrations made in it, so the next run needs it emptied or replaced.
- Otherwise, a PostgreSQL the Bfloo CLI starts with Docker, from `--postgres-image`. The default is
  PostgreSQL 16 on Alpine, pinned by a digest, the image the [GitHub Action](github-action.md) uses
  too. The container listens on `127.0.0.1` only, with a password made for the run, and is removed
  when the run ends, however it ends. A container left by an earlier run that was interrupted is
  removed first. The first run pulls the image, which can take a while.

Only PostgreSQL 16 is supported. A team whose migrations need extensions names an image that has
them with `--postgres-image`.

**What it compares.** Tables, columns, constraints, indexes and enum types. It leaves out the
tables it cannot judge as your schema, and lists them at the end of its report:

- the tables of the `bfloo` schema,
- the tables an extension created,
- the bookkeeping tables of migration tools, such as `schema_migrations`, `_prisma_migrations`,
  `__drizzle_migrations` or `django_migrations`, matched by exact name.

**What it writes.** Only the files you ask for, and only after the review is made:

- `--comment` writes the pull request comment as Markdown. The first line is a marker the Bfloo CLI
  uses to find its comment again. The Bfloo CLI does not post the comment: your CI does, or the
  [GitHub Action](github-action.md) does for you.
- `--record` writes the review record as JSON, the same document `--json` prints, formatted with
  two spaces.

### What the text shows

The text names the outcome (`passed` or `failed`), the two commits compared, and the counts. Each
finding is one line, `severity: sentence (code)`. The first 20 findings are listed and the rest are
counted (`And 3 more findings.`); the record holds all of them. When there are findings, a line
points to [Findings](findings.md), which tells what each code means and the safe way to write the
step. The tables left out follow, the first 20 listed and the rest counted. The text ends with the
files written.

The check fails (`failed`, exit code 1) when there is a `danger` finding. A `warning` or a `note`
is shown and never fails it.

## Environment variables

| Variable                    | What it does                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `BFLOO_REPLAY_DATABASE_URL` | The address of the empty throwaway database. When it is not set, Docker starts one. |

Your own migrate command runs in your shell's environment, with these changes:

- the variable named by `--url-variable` (`DATABASE_URL` by default) holds the throwaway
  database's address, whatever it held in your shell;
- the variables libpq reads (`PGHOST`, `PGDATABASE`, `PGPASSWORD` and every other name that starts
  with `PG` and a capital letter) are removed, so a tool cannot reach your own database through
  them.

Everything else in your environment is passed on. The address and its password are replaced by
`***` in every line of your command's output that the Bfloo CLI shows (a password shorter than
four characters is not replaced on its own; the address always is).

`BFLOO_REPLAY_DATABASE_URL` is a variable and never an option, because an option, with its
password, shows in the list of a machine's processes. Its TLS rules are those of a `url`
connection in [the config file](config.md): an address on another machine that asks for TLS without
checking the server is refused. Use `sslmode=verify-full`, or a database on `localhost`.

## Exit codes

| Code | When                                                                                                                                                                  |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The review was made and the check passes.                                                                                                                             |
| `1`  | The review was made and the check fails: a `danger` finding. This code is for that alone.                                                                             |
| `2`  | The call is wrong: `--base` or `--migrate` is left out, `--time-limit` is not a whole number of minutes from 1 to 35791, or `--comment` and `--record` name one file. |
| `3`  | The Bfloo CLI crashed: a bug, said on stderr with its stack.                                                                                                          |
| `4`  | The review could not be made. The reason is said on stderr.                                                                                                           |

The review could not be made (`4`) when:

- the folder is in no git repository, or git is not installed;
- `BFLOO_REPLAY_DATABASE_URL` is set but is not an address the Bfloo CLI can read;
- it is not set, and Docker is not installed, is not running, or cannot start the image;
- `--base` or `--head` names no commit (in CI, a shallow clone lacks the history: fetch all of
  it), or the two share no commit;
- the throwaway database is not empty or cannot be reached;
- your install or migrate command exits with any code but 0, runs past `--time-limit`, or is ended
  by a signal. The message names the command, the commit and the last 20 lines of its output;
- a file asked for with `--comment` or `--record` cannot be written. The review is still printed,
  and the other file is still written.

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
  "bfloo_version": "0.0.0-dev",
  "base": {
    "ref": "main",
    "commit": "ea37cc308ed94e0327ca3f1ee3bb5c275ab24aea"
  },
  "head": {
    "ref": "HEAD",
    "commit": "4d2eab1c432569f25b9ecbe5a1ba53cfc2006434"
  },
  "changes": [
    {
      "type": "column-removed",
      "table": { "namespace": "public", "name": "users" },
      "column": {
        "attnum": 3,
        "name": "nickname",
        "type": "text",
        "not_null": false,
        "default": null,
        "identity": null,
        "generated": null,
        "collation": null,
        "type_oid": 25,
        "type_modifier": -1,
        "collation_oid": 100,
        "default_stored": null,
        "generated_stored": null
      }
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
            "attnum": 3,
            "name": "nickname",
            "type": "text",
            "not_null": false,
            "default": null,
            "identity": null,
            "generated": null,
            "collation": null,
            "type_oid": 25,
            "type_modifier": -1,
            "collation_oid": 100,
            "default_stored": null,
            "generated_stored": null
          }
        }
      ],
      "facts": { "type": "text" },
      "sentence": "`users.nickname` is dropped: its data is lost.",
      "docs": "https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md#column-dropped"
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
  "counts": { "danger": 1, "warning": 0, "note": 0 },
  "outcome": "failed"
}
```

| Field            | What it holds                                                                                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format_version` | The version of the record's format, `1`.                                                                                                                                                                                |
| `bfloo_version`  | The version of the Bfloo CLI that wrote it.                                                                                                                                                                             |
| `base`           | `ref`, the base as you typed it, and `commit`, the full hash of the merge base.                                                                                                                                         |
| `head`           | `ref`, the head as you typed it, and `commit`, its full hash.                                                                                                                                                           |
| `changes`        | Every change between the two structures, each with a `type` and what it is about.                                                                                                                                       |
| `findings`       | The destructive and risky steps among the changes, each with its `code`, `severity`, the `changes` it is made of, its `facts`, its `sentence` (the line the text shows) and its `docs` link to [Findings](findings.md). |
| `left_out`       | The tables left out, with `why`: `bfloo`, `extension` or `bookkeeping`.                                                                                                                                                 |
| `counts`         | How many findings each severity has: `danger`, `warning` and `note`.                                                                                                                                                    |
| `outcome`        | `passed`, or `failed` when there is a `danger` finding.                                                                                                                                                                 |

The record holds no time. [JSON output](json.md) lists the kinds of change and what the record
promises.

## Examples

### Review a branch from your terminal

```bash
bfloo review --base main --migrate 'bun run scripts/migrate.ts' --comment comment.md --record record.json
```

```text
bfloo review: failed
The check fails until the danger findings are fixed.
Compared ea37cc3 (merge base of main) with HEAD (f03ddc1).
Changes: 2. Findings: danger 1, warning 0, note 1.

danger: `users.nickname` is dropped: its data is lost. (column-dropped)
note: Index `users_email_idx` on `users` is added: unless it is built CONCURRENTLY, writes to `users` wait while it is built. (index-added)
What each finding means: https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md

bfloo did not compare these tables.
  `schema_migrations`: named as a migration tool's own table (`Rails, golang-migrate, dbmate and Ecto`).

Wrote the comment to comment.md.
Wrote the record to record.json.
```

The exit code is `1`. While it runs, a spinner is shown on stderr (not with `--json`, in a pipe or
in CI, where `CI` is set to anything but nothing, `0` or `false`).

### A review with nothing to report

```bash
bfloo review --base HEAD --migrate 'bun run scripts/migrate.ts'
```

```text
bfloo review: passed
Compared f03ddc1 (merge base of HEAD) with HEAD (f03ddc1).
Changes: 0. Findings: danger 0, warning 0, note 0.

No schema changes.

bfloo did not compare these tables.
  `schema_migrations`: named as a migration tool's own table (`Rails, golang-migrate, dbmate and Ecto`).
```

The exit code is `0`. When there are changes but no findings, the line says that no destructive or
risky steps were found.

### Use a database you started yourself

```bash
BFLOO_REPLAY_DATABASE_URL=postgres://postgres:postgres@localhost:54712/replay \
  bfloo review --base main --migrate 'bun run scripts/migrate.ts'
```

On a database that holds tables, it stops with exit code `4` and this on stderr:

```text
The replay runs your migrations on its database, so the database must be empty: 'replay' on localhost:54712 holds 2 tables.
```

### A migrate command that fails

```bash
bfloo review --base main --migrate 'bun run scripts/nope.ts'
```

```text
The migrate command bun run scripts/nope.ts failed at the base commit 'ea37cc3': it exited with code 1.
The end of its output:
error: Module not found "scripts/nope.ts"
```

The exit code is `4`. With `--json`, the problem is printed on stdout as a document; this one is
from a migrate command that printed `oops` and exited with code 3:

```json
{
  "problems": [
    {
      "kind": "replay_failed",
      "message": "The migrate command echo oops >&2; exit 3 failed at the base commit 'ea37cc3': it exited with code 3.\nThe end of its output:\noops"
    }
  ]
}
```

### A command that runs too long

```bash
bfloo review --base main --migrate 'sleep 100' --time-limit 1
```

```text
The migrate command sleep 100 failed at the base commit 'ea37cc3': it ran past its time limit of 1 minute and was stopped. It printed nothing.
```

The exit code is `4`.

### A call that is wrong

```bash
bfloo review --base main --migrate x --time-limit 0 --comment a --record a
```

```text
--time-limit is a whole number of minutes from 1 to 35791.
--comment and --record name the same file: the second would replace the first.
```

The exit code is `2`.

## See also

- [Writing a migrate command](migrate-command.md): what `--migrate` must do.
- [Findings](findings.md): every finding, and the safe way to write the step.
- [How it works](how-it-works.md): the replay and the comparison.
- [`bfloo gate`](gate.md): the same replay in a deploy pipeline, checked against a real database.
- [The GitHub Action](github-action.md): `bfloo review` on every pull request.
- [JSON output](json.md) and [Exit codes](exit-codes.md).
