# The GitHub Action

Bfloo's Action checks every pull request that changes your database. You keep your migration tool
(Prisma, Drizzle, Rails, Django, plain SQL); the Action replays your migrations on a throwaway
PostgreSQL, compares the database's structure before and after, and comments on the pull request
what they do. A migration that loses data or can fail a deploy fails the check.

## What it does

On each run, in your job:

1. It builds bfloo from the Action's own code (the version you name in `uses:`).
2. It starts an empty PostgreSQL 16 in Docker, reachable from the runner only, with a password
   made for the run. It is removed when the job ends. If your job already sets
   `BFLOO_REPLAY_DATABASE_URL` (to a service container, say), it uses that database instead.
3. It runs `bfloo review`: your `install` and `migrate` commands, in a checkout of the pull
   request's base commit and then of its head, on that one database. The structure of the database
   is read after each, in memory, and the two are compared. A column renamed is told from a column
   dropped and added again by PostgreSQL's own ids.
4. It writes the result as the pull request's comment (updated on each push, never repeated), as
   the job summary, and as a JSON record, and fails the job when a finding is a `danger`: a table
   or column dropped or replaced, a `NOT NULL` that can fail on existing rows, or a type change
   that can lose data or that the review can't judge. A constraint, index or partition change is
   listed as a warning (it can fail on the rows a table holds, make a busy table wait, or take away
   a rule the database enforced) or a note, and does not fail the job. bfloo sees only the
   database's structure at the base and at the head, so a migration done in two steps (an index
   built `CONCURRENTLY` and then adopted as a key, or a constraint added `NOT VALID` and then
   validated) is told as one constraint added, and its sentence's advice may be what you did. A
   foreign key, unique constraint or unique index over a column the same pull request adds is not
   told, on the assumption that the migration does not fill the column before adding the key,
   which bfloo cannot see (as of 2026-11-13). A key or index PostgreSQL drops with a dropped
   column or table is not told on its own: the drop is.

Only PostgreSQL 16 is supported.

## An example for a Prisma project

```yaml
name: Bfloo

on: pull_request

permissions:
  contents: read
  pull-requests: write # to post the comment

jobs:
  review:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@<commit hash> # the version you pin
        with:
          fetch-depth: 0 # the base commit's history is needed
          persist-credentials: false

      - uses: Bfloo-App/bfloo@<version or commit hash>
        with:
          migrate: npx prisma migrate deploy
          install: npm ci
```

Prisma reads `DATABASE_URL`, the Action's default `url-variable`. A tool that reads another
variable names it in `url-variable`. Pin the Action as you pin any other: by the full commit hash of
a release, with the version in a comment.

## Making it a required check

The check is meant to hold a pull request back. In the repository's settings, under Branches (or
Rules), protect `main` and require the status check named after your job (`review` above, or
`<workflow name> / review`). The pull request can't merge while it fails. Run the workflow once
before adding the rule: GitHub lists only checks it has seen.

A failed run is not always a dangerous migration. The comment and the job summary say which: a
finding, or a problem with the review itself (a migrate command that failed, a base that was not
fetched, a time limit passed, a database that could not be reached). The job ends with the exit
code of `bfloo review`, and the `outcome` output tells the two apart too: a dangerous migration
ends with code 1 and `failed`; a review that could not be made ends with code 4 and
`could-not-review`; a wrong call (a bad `time-limit`, say) ends with code 2. For a problem, the
comment reads "Bfloo could not review this pull request" and shows the last lines of what bfloo
said; it replaces the comment an earlier run left, so a stale "passed" never stays beside a red
check. The whole message is in the log of the "Review the migrations" step.

The Action can be used more than once in a job (two migration tools, two folders): each use starts
its own database and removes it, and empties `BFLOO_REPLAY_DATABASE_URL` afterwards. A database you
provide yourself through that variable is left alone.

## Pull requests from forks

A pull request from a fork gets a token that cannot write, so the Action posts no comment. It
still runs, writes the review in the job summary, and fails the job on a danger. Nothing else
changes, but note that the fork's migrations are code that runs in your job (see below).

## Inputs

| Input               | Default                             | What it is                                                                 |
| ------------------- | ----------------------------------- | -------------------------------------------------------------------------- |
| `migrate`           | (required)                          | The command that runs your migrations, run in a shell in each checkout     |
| `install`           | none                                | A command to run first in each checkout, such as `npm ci`                  |
| `url-variable`      | `DATABASE_URL`                      | The variable your tool reads the database address from                     |
| `time-limit`        | `10`                                | Minutes each command may run, 1 to 35791                                   |
| `base`              | the pull request's base commit      | The commit the pull request starts from; its history must be fetched       |
| `head`              | the pull request's head commit      | The commit the pull request ends at                                        |
| `working-directory` | the workspace                       | The folder holding your repository                                         |
| `comment`           | `true`                              | `true` posts or updates the pull request comment; anything else posts none |
| `postgres-image`    | `postgres:16-alpine`, by its digest | The image of the throwaway database; it must be PostgreSQL 16              |
| `github-token`      | the job's token                     | The token that posts the comment; it needs `pull-requests: write`          |

The default of `postgres-image` is also the image `bfloo review` and `bfloo gate` start when run by
hand with no `--postgres-image`, so a review on your machine and one in CI use the same database.

## Outputs

| Output    | What it is                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------- |
| `outcome` | `passed`, `failed` (a migration is dangerous) or `could-not-review` (no review was made, below) |
| `record`  | The path of the review record, a JSON file; empty when none was written                         |

The outcome is `could-not-review` when no record was written, when bfloo exited with code 4 (the
review could not be made, even if a file was written before the problem), or when a step before the
review failed (the build, the database). A review that fails and cannot write its comment or record
file still prints its findings, but ends with 4, so the outcome is `could-not-review`.

The comment and the job summary end each finding with its code as a link to its section of the
[findings page](../manual/cli/findings.md), which tells what the finding means and the safe way to
write the step.

The record is the review's data: the commits, every change, every finding with its code, severity,
`sentence` (the words a person reads, as the terminal prints them) and `docs` (the link to its
section of the findings page), and the outcome. Every key in it, at every depth, is snake_case
(`format_version`, `bfloo_version`, `left_out`, `not_null`). Upload it as an artifact if you want
to keep it:

```yaml
- uses: actions/upload-artifact@<commit hash>
  if: ${{ !cancelled() && steps.bfloo.outputs.record != '' }}
  with:
    path: ${{ steps.bfloo.outputs.record }}
```

(give the Action step `id: bfloo`).

## Your migrate command is your code

The `install` and `migrate` commands are yours, and bfloo runs them as written, in a shell, with
the permissions of the job, once for the base and once for the head. On a pull request that
is the pull request's own code: a branch can change what `npm ci` or the migration files do. So
treat the job as you treat the tests of a pull request. Give it no more than it needs
(`contents: read`, and `pull-requests: write` only for the comment), keep production secrets out
of it, and never run it for a fork's pull request with the `pull_request_target` event, whose
token can write.
