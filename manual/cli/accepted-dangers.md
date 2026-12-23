# Accepted dangers

`bfloo/accepted-dangers.yaml` is the file in which a project lets a danger through. A pull request
that drops a column, for a column nobody uses, would fail `bfloo review` and block `bfloo gate`
every time. With this file, the pull request accepts that one danger itself: it adds an entry that
names the danger exactly and says why it is safe, and the people who review the pull request
approve the entry with the rest of the change. [`bfloo review`](review.md) and
[`bfloo gate`](gate.md) then pass that danger and show that they did.

Only dangers are accepted. Warnings and notes never fail a check, so they have no entry. Drift,
which only `gate` finds, is never accepted: see [`gate`](gate.md#when-the-gate-blocks).

> **Note:** The Bfloo CLI does not check who approved an entry. It trusts the file as the commit it
> checks holds it. What makes the approval mean something is GitHub's: the rules of
> [Making the approval mean something](#making-the-approval-mean-something).

## Where the file is, and what is read

The file is `bfloo/accepted-dangers.yaml`, in the `bfloo/` folder of the project, next to
[`bfloo/config.yaml`](config.md). It is committed with the code.

- **It is read as the commit being checked holds it.** For `review` that is the head commit (`--head`,
  `HEAD` when left out); for `gate`, the commit being deployed. The Bfloo CLI asks git for the file
  at that commit and never reads the working folder, so a file you have edited and not committed
  accepts nothing, and the danger accepted is the one that was replayed. When the head is the
  commit checked out in your folder and the file there differs from the commit's (edited, staged,
  untracked or deleted), the text of `review` and `gate` says so above the next step:
  `• bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (drop-nickname 01ede3a)`.
  Commit the file, and run it again. The line is not in the comment, the record or `--json`.
- **`review` and `gate` read it from the folder that holds the config.** The `bfloo/config.yaml`
  they read says which project folder it is, wherever in the project you run them from.
- **A commit with no file accepts nothing, and the Bfloo CLI says nothing about it.**

## The file

```yaml
# Dangers this project accepts, each named exactly, with why it is safe.
# A pull request that adds an entry is approved in its review. Every option:
# https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: Unused since the March release; copied to the archive first.
  - code: type-changed
    schema: public
    table: orders
    column: total
    from: integer
    to: bigint
    database: analytics
    reason: Every value fits; the table is rebuilt in a quiet hour.
```

The file holds one key, `dangers`, a list. An empty file, a file of only comments, `dangers:` with
nothing under it and `dangers: []` accept nothing. Each entry is a mapping with:

- `code`: the danger's code, one of the seven in the table below.
- The keys its code takes, all required, in the table below.
- `database`: optional. [Which database the entry applies to](#which-database-an-entry-applies-to).
- `reason`: required. Why this danger is safe, in a sentence or two. At most 500 characters: the
  pull request comment shows every reason, and a very long one would push the findings out of a
  comment GitHub caps in size. Link to the rest. The text the Bfloo CLI prints for you to paste,
  `<why it is safe>`, left as it is, is refused.

### The keys of each danger

| Code                                                       | Keys                                      |
| ---------------------------------------------------------- | ----------------------------------------- |
| [`table-dropped`](findings.md#table-dropped)               | `schema`, `table`                         |
| [`column-dropped`](findings.md#column-dropped)             | `schema`, `table`, `column`               |
| [`column-replaced`](findings.md#column-replaced)           | `schema`, `table`, `column`               |
| [`not-null-added`](findings.md#not-null-added)             | `schema`, `table`, `column`               |
| [`type-changed`](findings.md#type-changed)                 | `schema`, `table`, `column`, `from`, `to` |
| [`type-changed-unknown`](findings.md#type-changed-unknown) | `schema`, `table`, `column`, `from`, `to` |
| [`enum-label-removed`](findings.md#enum-label-removed)     | `schema`, `enum`, `label`                 |

An entry may write only the keys its code takes (and `code`, `database` and `reason`), and must
write every one of them. `column-dropped` takes no `from`, and leaving out `schema` is a problem:
it is never taken to be `public`. Each code has at most one finding for an object, so these keys
tell one finding from another.

Only a finding whose severity is `danger` is accepted. A virtual generated column (PostgreSQL 18 and
later) stores no data, so one that is dropped or replaced is a warning or a note, not a danger, and
needs no entry. An entry for `column-dropped` or `column-replaced` that names such a column is no
error: like any entry that matches nothing, it is not mentioned (see [Old entries](#old-entries)).

### Partitioned tables

A change to a partitioned table is told once, on the table, however many partitions PostgreSQL
makes it on ([A change to a partitioned table](findings.md#a-change-to-a-partitioned-table)). One
entry for the partitioned table accepts its finding, a `table-dropped` with the table's `schema` and
`table` for a drop, and it accepts it for every partition the finding holds. An entry that names
only a partition accepts nothing of the table's finding. A file written before, with an entry for
each partition as well, still passes: the entries of the partitions match nothing, and nothing is
said of them.

### How a value is compared

A value must equal the finding's exactly:

- **As written, and as PostgreSQL names the object.** The comparison is of the text, with the case
  and the spaces it has. A name with a dot, a capital or a space needs no quoting beyond YAML's own
  (`table: "Order Items"`). A name YAML would read as a number or as `true` or `false`, such as a
  column named `2024`, is written in quotes, so that YAML reads it as text.
- **Types as PostgreSQL prints them.** `from` and `to` are the column's types before and after, as
  PostgreSQL prints them: `integer`, `character varying(20)`, `timestamp with time zone`. A pull
  request that later changes the target type no longer matches what was approved. A review
  compares both types, because a pull request is one change and its entry was approved for exactly
  it. **`bfloo gate` compares `to` alone** for the two type changes, `type-changed` and
  `type-changed-unknown`: it judges every pull request merged since the commit deployed as one net
  change, so a type changed twice goes from the first type to the last, and the entry of the
  second pull request, which says the type between, accepts it by its final type. The gate leaves
  out `from` and nothing else: the code, `schema`, `table`, `column`, `to` and `database` stay
  exact, and so does every other danger. An entry that matches exactly wins over one that matches
  by its final type, and among several of one kind the first in the file is the one named.
  [A deploy that spans several pull requests](gate.md#a-deploy-that-spans-several-pull-requests)
  tells it with the gate's output.
- **Nothing is matched by id, hash or file.** The entry names the danger, so it keeps matching if
  the migration file is renamed, and stops matching when the danger changes.

### Which database an entry applies to

An entry with no `database` applies to every run. An entry with one applies only to a run that
checks that database, by its name in [the config](config.md):

- `bfloo review --db analytics`, or the [GitHub Action](github-action.md)'s `database` input, for a
  review. A review run with no `--db` uses only the entries that have no `database`.
- The database of the target environment, for `gate`: the gate knows its name from the config.

A project with one database writes no `database` and passes nothing. Where a config without
problems is found (always, for `review` and `gate`), a `database` that is not one of its databases
is a problem, with the nearest name.

An entry that names a danger exactly but is for another database does not accept it, and it is easy
to forget: a review with no `--db` skips every entry that has a `database`. The danger stays
blocked, and a note under its row says which entry, which database it is for and what the run
named. Here the entry has `database: analytics` and the review was run with no `--db`:

```text
bfloo review · failed · 1 danger blocks this pull request

  main 8dacecd ──▶ drop-nickname d5ebdc3
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  3 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost  column-dropped
  │                      bfloo/accepted-dangers.yaml:5 accepts this for the database analytics; this run named no database (--db)
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.

  ──────────────────────────────
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

With `--db main` the note ends `this run checks main`; for `gate`, it names the target's database
the same way. The pull request comment has the note under the item. The record does not change:
the finding is not accepted.

## What the Bfloo CLI shows

The samples run on a pull request that drops `users.nickname`, adds an index and adds a table, as in
[`review`](review.md#examples). Your commit ids differ.

### A danger the file accepts

The check passes, in yellow, with exit code `0`. The first line says how many dangers were
accepted, the counts say it too, and the accepted row ends with the file and the line of the entry:

```text
bfloo review · passed · 1 danger accepted

  main 35e3b30 ──▶ drop-nickname d1c9b3b
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  3 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:5)  column-dropped
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

`bfloo gate` shows the same, with the target's line and the rows it counted there, when the commit
being deployed holds the entry:

```text
bfloo gate · passed · 1 danger accepted

  production matches main 35e3b30  ✓ no drift in what was checked
  main 35e3b30 ──▶ drop-nickname c32038f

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

In the pull request comment, the same danger reads like this, and the comment asks the reviewer to
approve only if each reason holds. The reason is shown as written, but made safe: Markdown, HTML,
links and mentions in it are shown as text. Only the sentence under the banner (the banner is the
amber one, an exclamation mark in place of the tick), the danger's item with the line under it,
and the closing line are shown here: the comment also holds the compared line, the other findings
and what was checked ([the comment's parts](review.md#the-pull-request-comment)).

```markdown
**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.

### 1 Danger, 1 accepted

1. Column **`users.nickname`** dropped: its data is lost. [`column-dropped`](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#column-dropped)
   - Accepted in `bfloo/accepted-dangers.yaml` line 5: “Unused since the March release; copied to the archive first.”

**This pull request accepts 1 danger.** Approve it only if each reason holds.
```

In the JSON record, each finding has an `accepted` field: `null` when nothing accepted it, and, for a
danger the file accepted, `by` set to `file`, `match` saying how the entry matched (`exact` in a
review, always) and the entry that accepted it, with `new` saying
whether the entry is new in this pull request (it is when the base's file holds no entry for the
same danger; see [Old entries](#old-entries)):

```json
{
  "by": "file",
  "match": "exact",
  "entry": {
    "path": "bfloo/accepted-dangers.yaml",
    "line": 5,
    "reason": "Unused since the March release; copied to the archive first.",
    "new": true
  }
}
```

[`review`](review.md#a-danger-the-project-accepts),
[`gate`](gate.md#a-danger-the-projects-file-accepts), [the GitHub Action](github-action.md) and
[JSON output](json.md#accepted-dangers) tell the rest.

### A danger nothing accepts

It fails as it did before the file, and the next step gives the entry to paste:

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

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The exit code is `1`. What is between the two rules is printed with no bar, as the file holds it, so
you copy the lines and paste them as they are. When the head commit has no
`bfloo/accepted-dangers.yaml`, as here, the next step says to create it with these lines, and the
lines are the whole new file: `dangers:` at the left edge, the entry two spaces in. With a file, the
next step says `add this entry to` it, and the lines are the entry alone, two spaces in, to paste
under `dangers:`. When the run names a database (`--db main`), the entry to paste has a
`database: main` line under `column`. `bfloo gate` ends its next step with `in a pull request` and
adds the way at deploy under the rules: `Or accept it at deploy, in a job a person approved: bfloo
gate --accept-danger`. A review never names `--accept-danger`. The pull request comment gives the
same lines in a block of YAML, folded away under its next step (which links to this page), each
entry under a `# Danger N` comment with the number its danger has in the comment's Dangers group.

### An entry that is one key off

An entry with the same code and object as a danger, but one key different, is not an acceptance. The
danger stays blocked, and a note under its row says which key to look at. Here `column` has a typo:

```text
bfloo review · failed · 1 danger blocks this pull request

  main 8dacecd ──▶ drop-nickname 7fba21c
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)   public   (bfloo/config.yaml)

  3 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note

  users
  ├─ ✗ nickname          dropped: its data is lost  column-dropped
  │                      bfloo/accepted-dangers.yaml:5 names 'nikname': did you mean nickname?
  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added

  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.

  ──────────────────────────────
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

An entry that matches nothing says nothing, except one that names the danger exactly for another
database, which [the section on databases](#which-database-an-entry-applies-to) shows.

At the gate, a key that differs is read as a name the commit deployed has under another, because
there the usual cause is a pull request before the deploy that renamed the object, and the note
says so: `bfloo/accepted-dangers.yaml:2 accepts it as nickname; the commit deployed, main 35e3b30,
has it as nick: accept it under that name for this deploy`. A type that differs in `to` keeps the
words above (`names 'numeric(10,2)': did you mean numeric(12,2)?`), and `from` is not compared at
the gate for a type change, so an entry that differs in `from` alone is a match there.
[The gate's page](gate.md#a-deploy-that-spans-several-pull-requests) has the output.

## How to get the entry

Nobody needs to type the keys. When a danger is not accepted, the next step prints the entry ready to
paste between two rules, with every key its code takes, each value as the finding has it, written so
that YAML reads it back as the same text. The lines have no bars and sit two spaces in, as an entry
does under `dangers:` in the file, so they paste as they are. Paste them under `dangers:` in
`bfloo/accepted-dangers.yaml`; if the project has no such file, the next step says to create it with
these lines, and they are the whole file, starting with `dangers:`. Replace `<why it is safe>` with
the reason. Commit the file in the pull request: the review reads the commit, and says when
the file in your folder has changes that are not committed.

## `--accept-danger`

[`bfloo gate --accept-danger`](gate.md#what---accept-danger-is-for) still exists, for a deploy a
person decides to let through without an entry. Both can be used together: the file accepts first,
and the switch lets through the dangers the file did not accept. Each row says which way it passed,
`(accepted, bfloo/accepted-dangers.yaml:5)` or `(accepted, --accept-danger)`, and the first line
counts both together (`2 dangers accepted`). `review` has no `--accept-danger`. Drift is never
accepted by either way.

## Old entries

An entry stays in the file until someone removes it, and accepts the same danger again if the same
one comes back. The Bfloo CLI does not remove entries: remove an entry in the pull request that no
longer needs it. An entry that matches nothing is never an error and is never mentioned.

An entry that still accepts a danger is told as **earlier** when it was there before the change
being checked, because the review that approved it was of another change. The Bfloo CLI reads
`bfloo/accepted-dangers.yaml` at the base commit too: for `review`, the merge base; for `gate`, the
commit deployed now (`--deployed`). An entry of the head's file is **new** when the base's file
holds no entry with the same `code`, the same `database` (or none) and the same keys. A changed
`reason` or a moved line does not make an entry new. A base with no file, a file git cannot show
or a file with
problems makes every entry new, and says nothing: only the head's file is checked and can stop the
run. What is accepted does not change at all: an earlier entry accepts as a new one does. The
difference is in what is told, so that a reviewer sees that nobody has approved this entry for this
change.

Here the base commit already holds the entry for `users.nickname`, and this pull request drops the
column:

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

  Not compared: schema_migrations (a migration tool's own table: Rails, golang-migrate, dbmate or Ecto)

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

The check still passes, in yellow. `gate` words the note for what it knows:
`the entry was already deployed: check that its reason still holds`. When new and earlier entries
both accept, the first line counts both: `2 dangers accepted, 1 of them earlier`. The gate counts a
danger the switch let through too, and only its row says which way it passed.

The pull request comment says `Accepted earlier, by an entry from before this pull request` under
the item and in the sentence under the banner, and closes with a line for each kind. The line about
what this pull request accepts counts only the new entries' dangers and is left out when there is
none:

```markdown
**Passed:** 1 danger accepted by an entry from before this pull request. Check that its reason still holds.

### 1 Danger, 1 accepted

1. Column **`users.nickname`** dropped: its data is lost. [`column-dropped`](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#column-dropped)
   - Accepted earlier, by an entry from before this pull request (`bfloo/accepted-dangers.yaml` line 5): “Unused since the March release; copied to the archive first.”

**1 danger is accepted by an entry from before this pull request.** Check that its reason still holds for this change.
```

In the JSON record, the entry of that finding has `"new": false`:

```json
{
  "by": "file",
  "match": "exact",
  "entry": {
    "path": "bfloo/accepted-dangers.yaml",
    "line": 5,
    "reason": "Unused since the March release; copied to the archive first.",
    "new": false
  }
}
```

## When the file has problems

The file is checked before a container starts or a migration runs, so a mistake costs seconds. A
file with problems stops `bfloo review` and `bfloo gate` with exit code `4` (`invalid_acceptances`
with `--json`), and every problem is listed at once, each with its place, its message and, where
there is one, the text that puts it right:

```text
✗ bfloo/accepted-dangers.yaml has 4 problems

  1  bfloo/accepted-dangers.yaml:2:5  dangers[0].reason
     Every danger says why it is safe, under reason.
     Fix:
     │ reason: <why it is safe>

  2  bfloo/accepted-dangers.yaml:6:11  dangers[1].code
     'index-added' is a note, not a danger: only dangers are accepted.

  3  bfloo/accepted-dangers.yaml:9:5  dangers[2].column
     column-dropped needs column: the column's name.
     Fix:
     │ column: <the column>

  4  bfloo/accepted-dangers.yaml:12:5  dangers[2].from
     column-dropped takes no 'from'.

  Next: put them right in bfloo/accepted-dangers.yaml.
  See every option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
```

The text lists the first 20 problems and then counts the rest on one line (`And 14 more
problems.`), while the heading still counts all of them (`has 34 problems`); `--json` carries every
problem.

The file is at most 1 MiB at the commit. A larger one is refused before it is read as YAML, as one
problem at the top of the file, and ends the run with the same exit code `4`:

```text
✗ bfloo/accepted-dangers.yaml has 1 problem

  1  bfloo/accepted-dangers.yaml:1:1
     bfloo/accepted-dangers.yaml is 3.2 MiB; the limit is 1 MiB.

  Next: put it right in bfloo/accepted-dangers.yaml.
  See every option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
```

The size is that of the file the commit holds, in MiB rounded up to a tenth. A file of accepted
dangers is a few lines for each danger, so a file this large is a mistake, not a project's
dangers.

Every message the file's own rules give is below, with the YAML reader's most common, each with an
example of what is written in it. A name in a message is the one in your file.

| When                                          | The message                                                                                                                                                                                         |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YAML cannot read the file                     | `A [ list must end with a ] and stay indented under its key: close it, or indent this line.`                                                                                                        |
| The file is not a mapping with `dangers`      | `The file holds the dangers the project accepts, under dangers.`                                                                                                                                    |
| The file has a key that is not `dangers`      | `Unknown key 'colour': the keys here are dangers.`                                                                                                                                                  |
| There is no `dangers` key                     | `The file lists the dangers it accepts under dangers.`                                                                                                                                              |
| `dangers` is not a list                       | `dangers is a list of the dangers the project accepts.`                                                                                                                                             |
| A key is written twice in an entry            | `The key table appears twice in this map: keep one.`                                                                                                                                                |
| There is more than one YAML document          | `The file holds more than one YAML document, split by '---': it must hold one.`                                                                                                                     |
| An item is not a mapping                      | `A danger is a mapping: its code, what it is about and its reason.`                                                                                                                                 |
| An entry has no `code`                        | `Every danger names the danger it accepts, under code.`                                                                                                                                             |
| A value is empty                              | `code is empty: the danger's code.`                                                                                                                                                                 |
| A value is a number                           | `code is text, and YAML reads this as a number: write it in quotes.`                                                                                                                                |
| A value is `true` or `false`                  | `table is text, and YAML reads this as true or false: write it in quotes.`                                                                                                                          |
| A value is a list or a mapping                | `schema is text: the object's schema.`                                                                                                                                                              |
| The code is close to a danger's               | `Unknown code 'colum-dropped': did you mean column-dropped?`                                                                                                                                        |
| The code is no danger's                       | `Unknown code 'remove-everything': the dangers that can be accepted are table-dropped, column-dropped, column-replaced, not-null-added, type-changed, type-changed-unknown and enum-label-removed.` |
| The code is a note                            | `'index-added' is a note, not a danger: only dangers are accepted.`                                                                                                                                 |
| The code is a warning                         | `'column-renamed' is a warning, not a danger: only dangers are accepted.`                                                                                                                           |
| The code is a warning or a note, by its facts | `'constraint-replaced' is a warning or a note, not a danger: only dangers are accepted.`                                                                                                            |
| A key the code does not take                  | `column-dropped takes no 'from'.`                                                                                                                                                                   |
| A key that is a typo of one                   | `Unknown key 'tabel': did you mean table?`                                                                                                                                                          |
| A key that is no key of a `table-dropped`     | `Unknown key 'owner': the keys here are code, schema, table, database and reason.`                                                                                                                  |
| A key the code needs is left out              | `type-changed needs to: the column's type after, as PostgreSQL prints it.`                                                                                                                          |
| A key the code needs is empty                 | `table is empty: the table's name.`                                                                                                                                                                 |
| The `database` breaks the rule for a name     | `'Analytics' isn't a database name. A name is lowercase letters, digits, '-' and '_', starting with a letter.`                                                                                      |
| The `database` is close to one in the config  | `'analitics' isn't one of the databases in bfloo/config.yaml: did you mean analytics?`                                                                                                              |
| The `database` is none of the config's        | `'staging' isn't one of the databases in bfloo/config.yaml, which are main and analytics.`                                                                                                          |
| There is no `reason`, or it is only spaces    | `Every danger says why it is safe, under reason.`                                                                                                                                                   |
| The `reason` is still the placeholder         | `reason still holds its placeholder: write why this danger is safe.`                                                                                                                                |
| The `reason` is longer than 500 characters    | `reason is at most 500 characters: say why in a sentence or two, and link to the rest.`                                                                                                             |
| The same danger is written twice              | `The same danger is accepted twice, on lines 2 and 6: keep one entry.`                                                                                                                              |

A key written with a typo is one problem, the unknown key with the key it likely meant, and not
also the key it was meant as reported left out. The list of keys in "Unknown key 'owner'" is the
keys that code takes, or every danger's keys when the code is unknown or missing. The reason's length
counts characters as code points, so a letter outside the basic plane is one, and a flag or an
emoji joined from several is more than one.

## Making the approval mean something

The Bfloo CLI does not check approvals. It trusts the file at the commit it checks, so the file is
only as trustworthy as the way a change to it reaches that commit. GitHub can make that way
require a person other than the author to approve it. This is the setup, with GitHub's own words
for each setting; check each against its page, as GitHub changes its settings.

1. **Name owners for the file, and for the file that names them.** GitHub asks the owners of the
   files a pull request changes for review. [A `CODEOWNERS` file](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
   lives in `.github/`, the root or `docs/` of the repository, and must be on the pull request's
   base branch, whose version GitHub uses; the last pattern that matches a file wins; and the
   owners need `write` access. GitHub uses the first `CODEOWNERS` file it finds, in the order
   `.github/`, the root, `docs/`. Own the file, and own `CODEOWNERS` itself, or a pull request can
   change who owns the file in the same change that adds an entry:

   ```text
   # The people who approve an accepted danger (here, a team).
   /bfloo/accepted-dangers.yaml @your-org/database-owners
   /.github/CODEOWNERS          @your-org/database-owners
   ```

2. **Require the owners' review before merging.** In a
   [ruleset](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets),
   turn on "Require a pull request before merging" and, under it, "Require review from Code
   Owners". With [branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches),
   the same two settings. GitHub: a pull request that affects code with a code owner "must be
   approved by that code owner".
3. **Require approval of the most recent reviewable push.** With it on, the latest push must be
   approved by someone other than the person who pushed it, so a person who adds the last commit
   cannot be the one who approves it. It is a setting of
   [branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
4. **Do not allow bypassing.** Turn on "Do not allow bypassing the above settings" (in
   [branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)).
   Without it, the rules do not apply to administrators and to roles that can bypass branch
   protections; in a ruleset, keep the bypass list empty or short.
5. **An author cannot approve their own pull request.** GitHub's rule: ["Pull request authors cannot approve their own pull requests"](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews).
   So an owner who opens a pull request needs another owner's approval, and a team of one cannot
   approve its own entries.
6. **Deploy only from the protected branch.** `gate` reads the file at the commit being deployed.
   If a pipeline can deploy any branch, a branch that was never reviewed carries its own file. In a
   GitHub [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments),
   use "Selected branches and tags" under deployment branches and name the protected branch; see
   [`gate`](gate.md) for a pipeline.

With these, an entry reaches `main` only after an owner other than its author approved the pull
request that added it, and a deploy from `main` accepts what that review approved.

## See also

- [`bfloo review`](review.md): the check on every pull request.
- [`bfloo gate`](gate.md): the check before a deploy.
- [The GitHub Action](github-action.md): the comment, and the `database` input.
- [Findings](findings.md): each danger, and the safe way to write the step.
- [JSON output](json.md#accepted-dangers): the `accepted` field of a finding.
- [Exit codes](exit-codes.md): `4`, for a file with problems.
