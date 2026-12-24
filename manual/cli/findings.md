# Findings

Here from a red comment on a pull request?

- Of the findings, only a `danger` fails the check. A `warning` and a `note` do not: read them, and
  leave them as they are if they are fine for your project.
- Fix the danger (its section below says what it means and, where there is one, the safe way), or
  accept it with an entry in `bfloo/accepted-dangers.yaml`, in the same pull request
  ([Accepted dangers](accepted-dangers.md)). An entry nothing needs any more is removed by hand
  ([old entries](accepted-dangers.md#old-entries)).
- Push. The check runs again and updates its comment.

## All findings

Each entry is the finding's code, its severity and what happened, in the order of the sections
below. Where an entry lists more than one severity, the step decides: its section says how.
[What a finding is](#what-a-finding-is) explains the three severities.

**Tables and columns**

- [`table-dropped`](#table-dropped) · danger · a table is removed, its rows are lost
- [`column-dropped`](#column-dropped) · danger or warning · a column is removed, its data is lost
- [`column-replaced`](#column-replaced) · danger, warning or note · a column is dropped and added again under the same name
- [`not-null-added`](#not-null-added) · danger · a column must now hold a value, and the migration fails on a NULL
- [`not-null-added-not-valid`](#not-null-added-not-valid) · note · a column gets NOT NULL NOT VALID, and old rows are not checked
- [`not-null-validated`](#not-null-validated) · warning · a column's NOT NULL is validated, and the migration fails on a NULL
- [`type-changed`](#type-changed) · danger, warning or note · a column gets another type
- [`type-changed-unknown`](#type-changed-unknown) · danger · a column gets another type, and the Bfloo CLI does not know what PostgreSQL does
- [`table-renamed`](#table-renamed) · warning · a table has a new name, and code that uses the old one fails
- [`table-moved`](#table-moved) · warning · a table moves to another schema, and code that uses the old one fails
- [`column-renamed`](#column-renamed) · warning · a column has a new name, and code that uses the old one fails
- [`identity-added`](#identity-added) · note · a column becomes an identity column
- [`identity-removed`](#identity-removed) · note · a column is no longer an identity column
- [`generated-added`](#generated-added) · note · a column becomes computed from an expression
- [`generated-removed`](#generated-removed) · note · a column is no longer computed
- [`generated-changed`](#generated-changed) · warning or note · a generated column is computed from another expression
- [`default-removed`](#default-removed) · note · a column loses its default value

**Partitions**

- [`partition-detached`](#partition-detached) · warning · a table is no longer a partition, and its rows no longer show in the parent
- [`partition-attached`](#partition-attached) · warning · a table becomes a partition, and the migration fails if a row is out of bound
- [`partition-bound-changed`](#partition-bound-changed) · warning · a partition has other bounds

**Enum types**

- [`enum-renamed`](#enum-renamed) · warning · an enum type has a new name, and code that uses the old one fails
- [`enum-moved`](#enum-moved) · warning · an enum type moves to another schema
- [`enum-label-removed`](#enum-label-removed) · danger · an enum label is removed, and the migration fails if a row holds it
- [`enum-label-renamed`](#enum-label-renamed) · warning · an enum label has a new name, and code that writes the old one fails
- [`enum-labels-reordered`](#enum-labels-reordered) · note · the order of an enum's labels changes

**Constraints**

- [`constraint-added`](#constraint-added) · warning · a constraint is added, and the migration fails if a row breaks it
- [`constraint-added-on-new-columns`](#constraint-added-on-new-columns) · note · a constraint is added over columns this pull request adds
- [`constraint-added-not-valid`](#constraint-added-not-valid) · note · a constraint is added NOT VALID, and old rows are not checked
- [`constraint-added-not-enforced`](#constraint-added-not-enforced) · note · a constraint is added NOT ENFORCED, and no row is checked
- [`constraint-validated`](#constraint-validated) · warning · a NOT VALID constraint is validated, and the migration fails if a row breaks it
- [`constraint-enforced`](#constraint-enforced) · warning · a NOT ENFORCED constraint is enforced again
- [`constraint-not-valid`](#constraint-not-valid) · note · a constraint becomes NOT VALID, and old rows are no longer known to hold it
- [`constraint-not-enforced`](#constraint-not-enforced) · note · a constraint becomes NOT ENFORCED, and no row is checked
- [`constraint-replaced`](#constraint-replaced) · warning or note · a constraint's rule changes
- [`constraint-retyped`](#constraint-retyped) · note · a check is stored in another form because a column changed type
- [`constraint-deferral-changed`](#constraint-deferral-changed) · note · a constraint is checked at another time
- [`constraint-made-again`](#constraint-made-again) · warning or note · the same rule is dropped and added again
- [`constraint-removed`](#constraint-removed) · warning · a constraint is removed, and rows that break its rule can come in

**Indexes**

- [`unique-index-added`](#unique-index-added) · warning · a unique index is added, and the migration fails if two rows share a value
- [`index-added`](#index-added) · note · an index is added, and writes may wait while it is built
- [`index-invalid`](#index-invalid) · warning · an index is INVALID, and queries do not use it
- [`unique-index-removed`](#unique-index-removed) · warning · a unique index is removed, and rows may share a value
- [`index-removed`](#index-removed) · note · an index is removed, and queries may get slower
- [`index-replaced`](#index-replaced) · warning or note · an index is another one: its columns, method or predicate changed

## What a finding is

A finding is one step of a pull request's migrations that destroys data, can fail on the rows a
table holds, makes a busy table wait, or breaks code that is still running. `bfloo review` and
`bfloo gate` replay the team's migrations on a throwaway PostgreSQL database, compare the
structure before and after, and report each risky step as one short sentence. This page says what
each sentence means and the safe way to write the step. The Bfloo CLI ends each finding's line in
the terminal with its code, and links the finding to its section here in the PR comment and in the
review record. A passed review speaks only for what was checked, the tables, columns, constraints,
indexes and enum types: [what a snapshot reads and does not read](how-it-works.md#what-a-snapshot-reads)
lists what it leaves unsaid.

Every finding has a code, a stable kebab-case name, and one of three severities:

- `danger`: data is lost, or the deploy can fail. A danger fails the check of `bfloo review`, and
  blocks `bfloo gate`, unless the project's `bfloo/accepted-dangers.yaml` accepts it (it names the
  danger exactly and says why it is safe) or, for the gate, it is accepted with `--accept-danger`.
- `warning`: the step can fail on the rows a table holds, make a busy table wait, or take away a
  rule the database enforced, or it breaks code that still uses the old name.
- `note`: read it and move on; it may still make a table wait or slow queries, so check the
  table's size and traffic.

No constraint, index or partition finding is a danger.

## A change to a partitioned table

PostgreSQL makes a change to a partitioned table on every partition too: `DROP TABLE` takes the
partitions with it, and a column, a check or an index added, dropped or changed on the table is
added, dropped or changed on each of them. Such a change is told once, as one finding on the
partitioned table, never one for each partition:

- **A table dropped** is told in the `table-dropped` of the partitioned table, which says how many
  partitions it takes (`dropped with its 6 partitions: its data is lost`) and names the first
  three, then `and 3 more`. A partition of a partition is one of them.
- **Any other finding** (a column, a check, a NOT NULL, an index) is told on the partitioned table,
  and a line below it says `also in its 3 partitions`, with their names. A partition is folded
  into it when it stays a partition of that table with the same bounds, and the table has the same
  finding, saying exactly the same. It goes up through partitions of partitions.
- **What a partition says on its own stays its own finding:** its own NOT NULL or check, its own
  default lost when the table's is removed, a type change where its own NOT NULL differs, a
  partition dropped alone while its table stays, a partition attached, detached or given other
  bounds in the same change. A partition detached before its table is dropped survives the drop,
  and keeps its [`partition-detached`](#partition-detached). A table that inherits (`INHERITS`) is
  no partition and is never folded, and an enum type's finding never is.

The record lists the partitions a finding holds for in its `partitions`
([JSON output](json.md#a-findings-partitions)), and still lists each partition's change in
`changes`, after the table's own. One entry in
[`bfloo/accepted-dangers.yaml`](accepted-dangers.md#partitioned-tables) for the partitioned table
accepts its one finding. `bfloo gate` counts the rows once as well, on the line of the partitioned
table ([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)).

## What the Bfloo CLI sees, and what it does not

The Bfloo CLI sees the structure of the database after the migrations ran, not the statements that
ran. It cannot tell `CREATE INDEX` from `CREATE INDEX CONCURRENTLY`, or `ADD CONSTRAINT` from
`ADD CONSTRAINT ... NOT VALID` followed by `VALIDATE CONSTRAINT`: the outcome is the same. It cannot
tell a new NOT NULL column that the migration fills from one it does not (see
[`not-null-added`](#not-null-added)). So a sentence says what waits or fails if the step was not
written the safe way, and this page tells that way.

It reads the structure of a throwaway database, not the rows of yours. It cannot tell whether a
row would break a new rule, only that one could. `bfloo gate` reads your target too, and counts the
rows that a new `NOT NULL` would fail on, and the values a new unique key would fail on
([what it counts](gate.md#rows-it-counts-in-the-target)).

### What the Bfloo CLI does not tell

A constraint or an index that is only renamed appears in the review's list of changes and has no
finding. A rename changes no row, but code that names the old name breaks:
`INSERT ... ON CONFLICT ON CONSTRAINT old_name`, a later migration's `DROP CONSTRAINT old_name`,
and error handlers that match on the constraint's name. Check those by hand.

> **Note:** A constraint dropped and added again under another name, with the same rule, is not
> told as one removed and one added: it is `constraint-made-again`. An index dropped and created
> again under a new name is told as `index-removed` and `index-added`. An index made again under
> its own name with the same definition, over the same columns, has no finding. When the same text
> now covers other columns (a column renamed away and another given its name), a constraint is told
> as `constraint-replaced` and an index as `index-replaced`, each saying that a column it uses is
> another one of the same name.

A constraint or an index that PostgreSQL drops together with a column or table dropped in the same
pull request has no finding of its own, and neither has a foreign key that points at a dropped
table or column: the drop is reported. Three cases are still reported: an index over an
expression, a partial index whose predicate alone names the dropped column, and a foreign key to a
table renamed in the same diff when a column of it is dropped.

## Steps that cannot run inside a transaction

Most migration tools open a transaction around a migration. These statements are refused inside
one, so the migration that holds them must run outside it:

- `CREATE INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY`.
- `ALTER TABLE ... DETACH PARTITION ... CONCURRENTLY`.

So a recipe that builds an index CONCURRENTLY needs that build in a migration outside a
transaction. The `ADD CONSTRAINT ... USING INDEX` that follows may run inside one.

How to run a migration outside a transaction, by tool:

- **dbmate:** write `-- migrate:up transaction:false` as the first line of the migration, and keep
  the statement alone in it.
- **Prisma:** put the statement alone in a migration of its own. Add the index to your schema as
  its only change, run `prisma migrate dev --create-only`, and write CONCURRENTLY after
  `CREATE INDEX` in the new `migration.sql`. Beside another statement it fails in Prisma 6.
- **Drizzle:** Drizzle Kit runs every waiting migration in one transaction, with no way to turn
  that off. So `drizzle-kit migrate` ends with exit code `1` and prints no reason. Build the index
  [in the deploy job](#building-the-index-in-the-deploy-job).
- **Rails:** `disable_ddl_transaction!` in the migration, and `algorithm: :concurrently` on
  `add_index`.
- **Django:** `atomic = False` on the migration class, and `AddIndexConcurrently` from
  `django.contrib.postgres.operations`.
- **Plain SQL:** it depends on the runner. Many open a transaction around each file. Look for a
  setting or a comment that turns it off, or build the index
  [in the deploy job](#building-the-index-in-the-deploy-job).

The NOT VALID step and the VALIDATE step may go in separate migrations, or separate deploys: the
NOT VALID step skips the scan of the table, and the VALIDATE step takes a lock that lets reads and
writes go on. For check constraints, Django's documentation asks for two separate migrations
(`AddConstraintNotValid`, then `ValidateConstraint`).

### Building the index in the deploy job

This is the way for a tool that always opens a transaction:

1. In the migration, write the index with `IF NOT EXISTS`, and without CONCURRENTLY:

   ```sql
   CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);
   ```

2. In the deploy job, build the same index **after the gate and before your migrations**:

   ```bash
   psql "$PRODUCTION_DATABASE_URL" -c 'CREATE INDEX CONCURRENTLY IF NOT EXISTS users_email_idx ON users (email)'
   ```

The migration then finds the index there and does nothing. Remove the step once it is deployed.

- **Do not build it before the gate runs.** The gate would find an index that the deployed commit
  does not make, and block the deploy as drift.
- **If the build fails,** it leaves an INVALID index, which `IF NOT EXISTS` takes for a finished
  one. Drop it, then run the job again ([`index-invalid`](#index-invalid)).
- **The table and its columns must be on production already.** For a column that the same deploy
  adds, add the index in the next deploy.
- **An index is dropped the same way:** `DROP INDEX IF EXISTS` in the migration, and
  `DROP INDEX CONCURRENTLY IF EXISTS` in the deploy job, after the gate.

## Locks and limits, as measured on PostgreSQL 16

These are the locks and limits the recipes below rely on. They were measured on PostgreSQL 16
only: the Bfloo CLI has not measured them on 15, 17 or 18, so check the lock of a statement in
your own version's documentation when it matters. ACCESS EXCLUSIVE blocks every read and
write. SHARE blocks writes. SHARE UPDATE EXCLUSIVE blocks neither reads nor writes.

- `ADD PRIMARY KEY`, `ADD UNIQUE`, `ADD CHECK` and `ADD EXCLUDE` take ACCESS EXCLUSIVE, so reads
  wait too.
- `ADD FOREIGN KEY` takes SHARE ROW EXCLUSIVE on both tables: writes wait, reads do not.
- `VALIDATE CONSTRAINT` takes SHARE UPDATE EXCLUSIVE (and ROW SHARE on the referenced table of a
  foreign key), so reads and writes go on.
- `DROP CONSTRAINT` takes ACCESS EXCLUSIVE.
- `CREATE INDEX` takes SHARE, so writes wait. `CREATE INDEX CONCURRENTLY` takes SHARE UPDATE
  EXCLUSIVE and does not block writes.
- `DROP INDEX` takes ACCESS EXCLUSIVE. `DROP INDEX CONCURRENTLY` does not block reads or writes.
- `ADD CONSTRAINT ... USING INDEX` takes a unique index that is a b-tree with default sort order,
  not partial and with no expression columns. It is not supported on a partitioned table.
- In PostgreSQL 16 (as measured), NOT VALID is refused for a foreign key on a partitioned table,
  and a NOT VALID constraint is only allowed for a foreign key or a check.
- `CREATE INDEX CONCURRENTLY` is refused on a partitioned parent. The way is
  `CREATE INDEX ... ON ONLY parent` (the parent's index stays INVALID), then
  `CREATE INDEX CONCURRENTLY` on each partition, then `ALTER INDEX ... ATTACH PARTITION` for each;
  the parent's index becomes valid when every partition has one attached. The CONCURRENTLY builds
  cannot run in a transaction.

## Tables and columns

### `table-dropped`

- Severity: danger

The table and its rows are gone. Safe way: stop every reader and writer first, deploy that, and
drop the table in a later deploy, after taking a backup if the data may be needed.

`bfloo gate` counts the rows the drop loses, on the target, beside this finding: every row of the
table, and for a partitioned table the sum over its partitions
([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)).

### `column-dropped`

- Severity: danger or warning

The column's data is gone, and code that still reads or writes it fails. Safe way: deploy code
that no longer uses the column, then drop it in a later deploy.

A virtual generated column (PostgreSQL 18 and later) stores nothing, its value being computed each
time it is read, so dropping it loses no data: that is a warning, not a danger, and needs no entry
in `bfloo/accepted-dangers.yaml`. Code that still reads it fails all the same, so the safe way is
the same: stop reading it first, then drop it in a later deploy.

`bfloo gate` counts the rows that hold a value in the column, on the target, beside this finding:
the data the drop loses ([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)). A
virtual generated column is not counted.

### `column-replaced`

- Severity: danger, warning or note

The column was dropped and added again under the same name (a changed type often does this to a
tool's migration): the values it held are gone, and the new column starts empty or at its default.
Safe way: add the new column under another name, copy the values over in batches, switch the code
to it, and drop the old column in a later deploy.

When the column dropped was a virtual generated column (PostgreSQL 18 and later), it held no
values, so none is lost. It is a note when the new column is a virtual generated column of the
same type and the same expression, as a read gives what it gave before. It is a warning when the
new column differs: another type, another expression, a stored generated column or a plain column,
as what a read of it gives changes and code that reads it may break. Safe way for a warning: add
the new column under another name, move the code over, and drop the old column in a later deploy.
A stored generated column that is dropped and added again holds data, so it is a danger.

When the new column is NOT NULL and nothing fills it (no default, no identity), the migration
also fails on any table that has rows, whatever the old column was. The review then raises
[`not-null-added`](#not-null-added) for the column as well, beside this finding, so a virtual
column's replacement is a danger too and each step is accepted on its own.

`bfloo gate` counts the rows that hold a value in the old column, on the target, beside this
finding: the values the drop loses
([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)). A virtual generated column
that is dropped is not counted.

### `not-null-added`

- Severity: danger

**A new required column.** This is the most common case. The migration adds a column that did not
exist, with NOT NULL and no default:

```sql
ALTER TABLE orders ADD COLUMN channel text NOT NULL;
```

The migration fails as soon as the table has one row, because the new column is empty in every row
already there. The quickest fix is to give the column a default in the same step:

```sql
ALTER TABLE orders ADD COLUMN channel text NOT NULL DEFAULT 'web';
```

The default fills the rows already there, so the review raises no finding. For a constant default,
PostgreSQL does not rewrite the table. If the column must have no default after the migration, do
it in separate deploys:

1. Add the column as nullable, and deploy code that writes it.
2. Fill the rows already there, in batches.
3. Set NOT NULL, with the steps below.

The Bfloo CLI sees only the structure of the database before and after the migrations, not the
statements. So a migration that fills the column itself gets the same finding: an `UPDATE` before
`SET NOT NULL`, or a default that is dropped again, as Django writes it. So does a column whose type
is a domain with a default, which PostgreSQL fills from the domain: the Bfloo CLI does not read a
domain's default. If the column is filled, accept the finding with an entry in
`bfloo/accepted-dangers.yaml` (see [Accepted dangers](accepted-dangers.md)). The gate then counts,
before the migration runs, the rows of the target that still hold NULL
([rows it counts in the target](gate.md#rows-it-counts-in-the-target)), so an accepted entry is
looked at against real rows at the deploy.

**A column that already exists.** The migration fails if any row holds NULL in the column, and
`SET NOT NULL` scans the table under ACCESS EXCLUSIVE, so reads and writes wait. Safe way: fill the
NULLs first. To skip the long scan, on PostgreSQL 15 to 17 add `CHECK (col IS NOT NULL) NOT VALID`,
`VALIDATE CONSTRAINT` it, then `SET NOT NULL` (PostgreSQL sees the valid check and skips the scan),
then drop the check in a later command:

```sql
ALTER TABLE t ADD CONSTRAINT t_c_nn CHECK (c IS NOT NULL) NOT VALID;
ALTER TABLE t VALIDATE CONSTRAINT t_c_nn;
ALTER TABLE t ALTER COLUMN c SET NOT NULL;
-- in a later command:
ALTER TABLE t DROP CONSTRAINT t_c_nn;
```

On PostgreSQL 18 only, the NOT NULL itself can be added NOT VALID, so no check constraint is
needed: new rows may not hold NULL from then on, and the rows already there are checked later, by a
step that may go in a later migration or deploy:

```sql
ALTER TABLE t ADD CONSTRAINT t_c_nn NOT NULL c NOT VALID;
-- fill the NULLs, then, in a later migration or deploy:
ALTER TABLE t VALIDATE CONSTRAINT t_c_nn;
```

The first step shows up as [`not-null-added-not-valid`](#not-null-added-not-valid), and the second
as [`not-null-validated`](#not-null-validated).

A generated column, stored or virtual, added NOT NULL or given NOT NULL later, is raised too, on
every supported version of PostgreSQL: its expression does not fill the column, as PostgreSQL checks
the NOT NULL against the value the expression computes for each row, and the migration fails if one
row computes NULL. The sentence names the expression (`computed from (a + 1)`). The Bfloo CLI does
not work out whether an expression can compute NULL, so the finding is raised even when it cannot,
as for `a + 1` over a NOT NULL column `a`: accept it then with an entry in
`bfloo/accepted-dangers.yaml`. Safe way: make sure the expression computes a value for every row the
table holds, for instance by wrapping it in `COALESCE`, before adding the NOT NULL.

`bfloo gate` counts the rows that would fail, on the target, beside this finding: the rows that
hold NULL in a column that already exists, and every row of a table that gets a new column
([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)). A generated column is not
counted.

### `not-null-added-not-valid`

- Severity: note

A column gets NOT NULL NOT VALID (PostgreSQL 18 and later): new rows may not hold NULL, and an
update of a row that still holds NULL fails, even an update of another column, until the row holds
a value. The rows already there are not checked until the constraint is validated, so the
migration does not fail on them. It is a note and not the danger of
[`not-null-added`](#not-null-added) because no row is checked. A column added with no default or
identity, and with its NOT NULL added NOT VALID in the same statement, gets this finding too, and
the sentence says the column is added as NOT NULL NOT VALID; so does a generated column, whose
sentence then names its expression. Safe way: fill the NULLs of the rows already there, in batches,
before the step that validates; until then, code that updates old rows must expect the failure.
Validating shows up as [`not-null-validated`](#not-null-validated).

### `not-null-validated`

- Severity: warning

A column's NOT NULL, which was NOT VALID, is now validated: the migration fails if any row holds
NULL. The Bfloo CLI cannot tell `VALIDATE CONSTRAINT` from `SET NOT NULL` on the column, which
validates a NOT NULL that was NOT VALID too: both leave the same structure. Safe way: make sure no
row holds NULL before the migration, by filling the NULLs first. `bfloo gate` counts the rows that
hold NULL in the column, on the target, beside this finding
([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)).

### `type-changed`

- Severity: danger, warning or note

The severity follows what PostgreSQL does with this pair of types, as measured on each of
PostgreSQL 15 to 18. A change that can lose data or fail on a value is a danger; one that rewrites
the table under a full lock is a warning; one that does neither is a note. A rewrite holds ACCESS
EXCLUSIVE for as long as it copies the table. A danger includes rounding as well as failing on a
value. Only pairs measured against PostgreSQL 15 to 18 get a verdict; any other pair is
`type-changed-unknown`. Safe way for a rewrite: add a column of the new type, copy the values in
batches, switch the code over, and drop the old column in a later deploy.

A `numeric` column made `smallint`, `integer` or `bigint` also fails the migration on any row that
holds `NaN`, or `Infinity` or `-Infinity` in a `numeric` with no precision: PostgreSQL converts
none of them to an integer type. The review replays the migrations on an empty database, so it
cannot see such a row and does not count it in its verdict. `bfloo gate` counts them with the other
rows that do not fit (below). To count them yourself:

```sql
SELECT count(*) FROM orders WHERE amount IN ('NaN', 'Infinity', '-Infinity');
```

A virtual generated column (PostgreSQL 18 and later) stores nothing, so a change of its type
rewrites nothing, loses no value and never fails the migration on a row: it is never a danger, and
never `type-changed-unknown`. It is a note when the cast cannot lose data (`integer` to `bigint`).
It is a warning when it can, or when the Bfloo CLI does not know: PostgreSQL makes the change
whatever the rows compute, and afterwards every read of the column fails where a row computes a
value the new type cannot hold (`smallint out of range`), while the table's other columns still
read. For a NOT NULL virtual column, inserts and updates of such rows fail too, an update of
another column of an existing such row included, while a nullable one still takes them. A stored
column's change is checked against every row it holds instead, so there a value that does not fit
fails the migration. A change between types that PostgreSQL does not convert by itself (`text` to
`integer`) is refused for a generated column whatever the rows hold, as `USING` is not accepted for
one: a migration that tries it fails. Safe way for a warning: check, in the new type, the value the
expression gives for every row before the change, or keep the old type and add a column.

`bfloo gate` counts the rows that hold a value a narrower type cannot hold, on the target, beside
this finding, and the rows whose value the migration would round or cut without an error. For an
identity column it reads the sequence too, as the migration fails when the sequence is past the new
type ([what it counts](gate.md#rows-it-counts-in-the-target)).

How to accept it: an entry for `type-changed` in `bfloo/accepted-dangers.yaml` with the `schema`,
`table`, `column` and both types, `from` and `to`. A review compares both types, as a pull request
is one change. `bfloo gate` compares the type after (`to`) alone, because it judges every pull
request merged since the deploy as one change and a type changed twice goes from the first type
to the last: [a type changed twice](gate.md#a-type-changed-twice) shows it.

### `type-changed-unknown`

- Severity: danger

The Bfloo CLI does not know what PostgreSQL does for this pair of types, so it cannot tell
whether the change loses data or rewrites the table. Assume the worst: it may lose data and
rewrite the table. Safe way: add a column of the new type, copy the values in batches, switch the
code over, and drop the old column in a later deploy.

A domain that a migration drops and makes again under the same name, over the same types, is no
change, so its columns have no finding: PostgreSQL has no way to remove a label from an enum type
in place, and a domain over the type must be dropped while the type is made again. The label's own
finding, [`enum-label-removed`](#enum-label-removed), still tells what the migration does. A domain
made again over another type or another modifier (`integer` to `bigint`, `varchar(5)` to
`varchar(9)`) is this finding, and its words name the type under each side's domain:
`type changes from public.d (over integer) to public.d (over bigint)`. So is one over a composite
or range type made again, as the Bfloo CLI does not compare what those hold. A domain's checks and
default are not compared, so a domain made again with another check is no change either.

How to accept it: an entry for `type-changed-unknown`, written as for
[`type-changed`](#type-changed): both types in a review, the type after alone at the gate. An entry
of one of the two codes never accepts a finding of the other.

### `table-renamed`

- Severity: warning

Code that still uses the old name fails, and so does a deploy that is half rolled out. Safe way:
rename in a deploy that keeps both names usable (a view with the old name), switch the code, and
remove the view later.

### `table-moved`

- Severity: warning

The table now lives in another schema: code that still uses the old name fails. Safe way: move in
a deploy that keeps the old name usable (a view with the old name), switch the code, and remove
the view later.

### `column-renamed`

- Severity: warning

Code that still uses the old name fails. Safe way: add the new column, keep both in step (a
trigger, for instance), switch the code, and drop the old column in a later deploy.

### `identity-added`

- Severity: note

The column becomes an identity column. With `GENERATED ALWAYS`, an insert that gives it a value is
refused unless it says `OVERRIDING SYSTEM VALUE` (the value is used) or `OVERRIDING USER VALUE`
(the value is ignored and the sequence's is used); with `BY DEFAULT`, PostgreSQL fills it when an
insert leaves it out. Rows already in the table are not changed, and the sequence is separate from
them: restart it past their values with `ALTER COLUMN ... RESTART WITH` if they can clash.

### `identity-removed`

- Severity: note

The column is no longer an identity column: an insert that leaves it out gets no generated value
any more, and fails if the column is NOT NULL and has no default.

### `generated-added`

- Severity: note

The column is computed from an expression: inserts and updates cannot set it (only `DEFAULT` may
be given for it).

### `generated-removed`

- Severity: note

The column keeps its values but is no longer computed, so writes now have to give it a value.

A virtual generated column (PostgreSQL 18 and later) stored no values, so it has none to keep.
PostgreSQL refuses to drop a virtual column's expression (`DROP EXPRESSION`) and has no way to give
an existing column one, so for a virtual column this finding and
[`generated-added`](#generated-added) come only of comparing two databases that differ, never of a
migration.

### `generated-changed`

- Severity: warning or note

A virtual generated column (PostgreSQL 18 and later) is computed from another expression. Nothing
is rewritten, as the column stores nothing, and every read gives the new value at once, so code
that reads the column sees the change as soon as the migration runs. It is a note. It is a warning
when the column is NOT NULL: PostgreSQL then checks every row against the new expression, and the
migration fails if one row computes NULL. Safe way: check, with the new expression, that no row
computes NULL before the change, or keep the NOT NULL off until the expression is in place.

The Bfloo CLI does not tell a stored generated column's expression change, for which PostgreSQL 17
and later rewrite the table: check such a change by hand.

### `default-removed`

- Severity: note

An insert that leaves the column out no longer gets the default value: it gets NULL, or fails if
the column is NOT NULL.

## Partitions

### `partition-detached`

- Severity: warning

The table is no longer a partition: its rows stay in it and no longer show in the parent, so
queries on the parent miss them. `DETACH PARTITION ... CONCURRENTLY` takes SHARE UPDATE EXCLUSIVE
on the partitioned parent (and, in its second transaction, ACCESS EXCLUSIVE on the partition), but
it cannot run in a transaction block and is not allowed when the parent has a default partition.
See [Steps that cannot run inside a transaction](#steps-that-cannot-run-inside-a-transaction).

The primary key, unique keys, foreign keys and indexes the partition had as copies of its parent's
become its own when it is detached, with the same ids. When the same change drops or alters one of
them, that is told as it is for any other table (`constraint-removed`, `index-removed`, and so on).
What PostgreSQL itself removes with the detach, such as the copy another table's foreign key had
for this partition, is not told.

### `partition-attached`

- Severity: warning

The table becomes a partition of the parent for the bound shown. The migration fails if a row of
the table does not fit the bound. PostgreSQL scans the table to check, with the table locked
ACCESS EXCLUSIVE, unless a valid check constraint of the table already allows only rows that fit
the bound. The parent is locked SHARE UPDATE EXCLUSIVE.

If the parent has a default partition, that partition is scanned and locked ACCESS EXCLUSIVE too,
as the attach fails if the default partition holds a row that belongs to the new bound. A check on
the new table does not prevent that scan. To avoid it, put a valid check constraint on the default
partition that excludes the new bound (add it NOT VALID, then VALIDATE), or move those rows out
first.

Safe way, if the step is written in this order: create the table, fill it, add a check of the new
bound (`CHECK (col >= x AND col < y)`) as NOT VALID and then `VALIDATE CONSTRAINT`, run
`ATTACH PARTITION`, and drop the check, which is now redundant. The Bfloo CLI cannot see how the
step was written, so it says the lock as a condition. If a partitioned parent has indexes, the
attach builds the matching index on the table unless a valid equivalent one exists; build it
CONCURRENTLY on the table first (a partitioned parent itself refuses CONCURRENTLY), so the attach
finds it.

### `partition-bound-changed`

- Severity: warning

A partition now has other bounds, which takes detaching it and attaching it again. The
migration fails if a row does not fit the new bounds, and the table is scanned and locked as for
`partition-attached`, including the default partition, so the same recipe applies.

## Enum types

### `enum-renamed`

- Severity: warning

Code that still uses the old type name fails. Safe way: create the new type, move the columns over,
and drop the old type in a later deploy.

### `enum-moved`

- Severity: warning

The type now lives in another schema: code that still uses the old name fails.

### `enum-label-removed`

- Severity: danger

PostgreSQL has no `DROP VALUE`, so this is a type made again; the migration fails if any row still
holds the label. Safe way: move every row off the label first, then replace the type. Create the
new type, run `ALTER TABLE t ALTER COLUMN c TYPE new_type USING c::text::new_type`, then drop the
old type.

That `ALTER COLUMN ... TYPE` rewrites each table that has a column of the old type, under a full
lock (ACCESS EXCLUSIVE): reads and writes of the table wait until its copy ends. On a large table,
write the step as [`type-changed`](#type-changed) says for a rewrite, or run it while the table is
small or idle.

`bfloo gate` counts the rows that still hold the label, in every column the migration converts
([rows it counts in the target](gate.md#rows-it-counts-in-the-target)).

### `enum-label-renamed`

- Severity: warning

Code that still writes the old label fails. Safe way: add the new label, switch the code and the
rows, and leave the old label in place. A label added by `ALTER TYPE ... ADD VALUE` cannot be used
until the transaction that added it has committed, so move the rows to it in a later migration.

### `enum-labels-reordered`

- Severity: note

Comparisons and `ORDER BY` on the type follow the new order.

## Constraints

### `constraint-added`

- Severity: warning

The migration fails if a row breaks the new rule, and PostgreSQL checks every row to find out (as
measured on PostgreSQL 16). The wait depends on the kind:

- Primary key: fails if a row holds NULL or two rows share a value. ADD PRIMARY KEY takes ACCESS
  EXCLUSIVE. If the key was not added from an index built CONCURRENTLY, reads and writes of the
  table wait until its index is built. If the columns were not already NOT NULL, they also wait
  while the table is scanned for NULLs.
- Unique constraint: fails if two rows share a value. Reads and writes wait while its index is
  built, unless the key is added from an index built CONCURRENTLY.
- Foreign key: fails if a row points at no row of the referenced table. ADD FOREIGN KEY takes
  SHARE ROW EXCLUSIVE on both tables, so writes wait on both while the rows are checked, unless it
  is added NOT VALID and validated after.
- Check constraint: fails if a row breaks it. ADD CHECK takes ACCESS EXCLUSIVE, so reads and writes
  wait while the rows are checked, unless it is added NOT VALID and validated after.
- Exclusion constraint: fails if two rows conflict, and reads and writes wait while its index is
  built. `USING INDEX` takes only a primary key or a unique constraint, so it has no such form.

`bfloo gate` counts the rows a unique key, a check or a foreign key would refuse, on the target, and
shows the number beside the finding ([the rows it counts](gate.md#rows-it-counts-in-the-target)):
for a check, the rows whose expression is false, and for a foreign key, the rows whose key points
at no row of the table it names.

Safe ways, as conditions on how the step is written:

- Primary key: first make the columns NOT NULL as in `not-null-added`, then
  `CREATE UNIQUE INDEX CONCURRENTLY`, then `ADD PRIMARY KEY USING INDEX`. When the columns are not
  NOT NULL yet, `USING INDEX` scans the table to set them. The index must be a unique b-tree with
  default sort order, not partial and with no expression columns.
- Unique constraint: `CREATE UNIQUE INDEX CONCURRENTLY`, then
  `ADD CONSTRAINT ... UNIQUE USING INDEX`, under the same conditions on the index.
- Foreign key: `ADD CONSTRAINT ... FOREIGN KEY ... NOT VALID`, then `VALIDATE CONSTRAINT`.
- Check: `ADD CONSTRAINT ... CHECK (...) NOT VALID`, then `VALIDATE CONSTRAINT`.

The CONCURRENTLY builds cannot run in a transaction; see
[Steps that cannot run inside a transaction](#steps-that-cannot-run-inside-a-transaction).

On a partitioned table, CONCURRENTLY is refused on the parent, and `USING INDEX` is not supported.
For a unique constraint or a primary key, the key must include the partition key columns. Build
`CREATE UNIQUE INDEX CONCURRENTLY` on each partition, add the key on each partition from its index,
then add it on the parent with `ALTER TABLE ONLY parent ADD ...` and attach each partition's index
with `ALTER INDEX ... ATTACH PARTITION`; or add it on the parent and accept the wait. In
PostgreSQL 16 (as measured), NOT VALID is refused for a foreign key on a partitioned table, so add
the foreign key to each partition NOT VALID and validate it, or add it to the parent and accept the
wait. A
foreign key on the partitions alone leaves the parent without one, so add it on the parent as
well.

A check added on a partitioned table is told once, for the table, as each partition holds it too
([A change to a partitioned table](#a-change-to-a-partitioned-table)); a primary key, unique key or
foreign key is told once as well.

`bfloo gate` counts the values that would fail a primary key or a unique key, on the target, beside
this finding: the values held by more than one row, over columns or expressions, and over only the
rows a condition takes when the key is partial
([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)). Any other kind of
constraint is not counted.

### `constraint-added-on-new-columns`

- Severity: note

The constraint, a foreign key or a unique constraint, covers only columns this pull request adds
with nothing to fill them, so every row holds NULL there and NULL passes. A row can break it only if
the migration fills the columns first, which the Bfloo CLI cannot see. PostgreSQL still scans the
table for a foreign key, and builds the index of a unique constraint, so the waits of
`constraint-added` apply: ADD FOREIGN KEY takes SHARE ROW EXCLUSIVE on both tables, and a unique
constraint's index build makes reads and writes wait, unless it was built CONCURRENTLY and added
from the index. Safe ways are those of `constraint-added`, including the partitioned table case:
CONCURRENTLY is refused on a partitioned parent, so add the key on each partition from its own
CONCURRENTLY index, then add it on the parent with `ALTER TABLE ONLY` and attach the indexes, or
add it on the parent and accept the wait. It is a note and not a warning because the table's rows
pass. A foreign key added NOT VALID over such columns has no finding. A foreign key added NOT
ENFORCED over such columns is not exempt: it is
[`constraint-added-not-enforced`](#constraint-added-not-enforced), as no new row is checked either.
A unique constraint that counts NULLs as equal (`NULLS NOT DISTINCT`) is not exempt and gets
`constraint-added`.

### `constraint-added-not-valid`

- Severity: note

The constraint is NOT VALID: inserts and updates are checked against it, and the rows already there
are not until it is validated. `VALIDATE CONSTRAINT` takes SHARE UPDATE EXCLUSIVE, so reads and
writes go on while it scans (a foreign key also takes ROW SHARE on the referenced table). It may go
in a later migration or deploy. Validating shows up as
[`constraint-validated`](#constraint-validated). A constraint added NOT ENFORCED is not this: no
new row is checked either, and it is
[`constraint-added-not-enforced`](#constraint-added-not-enforced).

### `constraint-added-not-enforced`

- Severity: note

A check constraint or a foreign key is added NOT ENFORCED (PostgreSQL 18 and later): no row, new or
old, is checked against it, so it is no rule the database holds, though its definition is kept.
Nothing fails and nothing waits on rows, which is why it is a note. A foreign key over only columns
this pull request adds is told too, unlike one added NOT VALID: that one has no finding because the
rows already there hold NULL, which it passes, and every new row is checked, while a NOT ENFORCED
key checks no new row either. Safe way: use it only for a rule that is checked elsewhere or
enforced later, and say so where the schema is kept. To make it a rule, enforce it later: a foreign
key with `ALTER TABLE ... ALTER CONSTRAINT ... ENFORCED`, which shows up as
[`constraint-enforced`](#constraint-enforced); a check cannot change its enforcement with
`ALTER CONSTRAINT` (PostgreSQL 18 refuses it, error 42809), so a check is dropped and added again
enforced.

### `constraint-validated`

- Severity: warning

A constraint that was NOT VALID is now validated: the migration fails if a row breaks it. The step
takes SHARE UPDATE EXCLUSIVE (plus ROW SHARE on the referenced table of a foreign key), so reads and
writes go on during the scan when it is written as `VALIDATE CONSTRAINT`. If the validated form came
from dropping and adding the constraint again, the table was locked instead: see
`constraint-added` for the waits, and `constraint-made-again` for a rule that is dropped and added
again unchanged. A change that moves both validation and deferral gives both findings. If a rule
field also changed, only `constraint-replaced` is raised. A constraint that was NOT ENFORCED and is
now enforced and valid is [`constraint-enforced`](#constraint-enforced), not this: PostgreSQL has
no `VALIDATE CONSTRAINT` for it. For a check, `bfloo gate` counts the rows whose expression is
false, and for a foreign key the rows whose key points at no row of the table it names
([the rows it counts](gate.md#rows-it-counts-in-the-target)).

### `constraint-enforced`

- Severity: warning

A constraint that was NOT ENFORCED (PostgreSQL 18 and later) is enforced again and valid: PostgreSQL
checks every row, and the migration fails if one breaks it. For a foreign key written as
`ALTER TABLE ... ALTER CONSTRAINT ... ENFORCED`, as measured on PostgreSQL 18, it takes SHARE ROW
EXCLUSIVE on both tables while it checks, and ACCESS EXCLUSIVE on the table that holds the key, so
reads and writes of that table wait for the whole check. A failing row fails the statement with
error 23503, and the key stays NOT ENFORCED. If the migration drops and adds the key again, the
locks are those of the drop and the add (see [`constraint-added`](#constraint-added)). A check
cannot be turned on with `ALTER CONSTRAINT`, so it is dropped and added again, which checks every
row too under the locks of `constraint-added`. For a check, `bfloo gate` counts the rows whose
expression is false, and for a foreign key the rows whose key points at no row of the table it
names ([the rows it counts](gate.md#rows-it-counts-in-the-target)). Safe way: check, before the migration, that no row
breaks it (for a foreign key, a query for rows whose key has no row in the referenced table), and
fix those rows first. For a foreign key with many rows the locks matter: the wait lasts as long as
the check, on both tables, and the table that holds the key waits for reads too, so run it in a
quiet window, or take the wait out by adding a new NOT VALID foreign key and validating it (see
`constraint-added`), then dropping the NOT ENFORCED one. A foreign key that was only NOT VALID,
given `ALTER CONSTRAINT ... ENFORCED`, stays as it is: PostgreSQL does nothing, and no finding is
raised.

### `constraint-not-valid`

- Severity: note

The constraint is now NOT VALID: the rows already there are no longer known to hold it, though new
inserts and updates are checked. One that was NOT ENFORCED and is now enforced again but NOT VALID
(dropped and added again that way) says so: new rows are checked again, and the rows already there
are not.

### `constraint-not-enforced`

- Severity: note

The constraint is now NOT ENFORCED (PostgreSQL 18 and later): the database no longer checks any row
against it, new or old, though its definition is kept, so rows that break it can come in. A foreign
key turned NOT ENFORCED with `ALTER TABLE ... ALTER CONSTRAINT ... NOT ENFORCED`, as measured on
PostgreSQL 18, takes ACCESS EXCLUSIVE on both tables for a moment, with no scan, so reads and
writes of both wait for that moment. If the migration drops and adds the key again, the locks are
those of the drop and the add (see [`constraint-added`](#constraint-added)). A check cannot be
turned off in place (PostgreSQL 18 refuses `ALTER CONSTRAINT` for it, error 42809): it is dropped
and added again NOT ENFORCED, which is told as this too. Safe way: make sure nothing relies on the
rule, such as code that expects no orphan rows, and set a short `lock_timeout` for the foreign
key's moment so a long transaction does not queue everything behind it. Turning it enforced again
shows up as [`constraint-enforced`](#constraint-enforced).

### `constraint-replaced`

- Severity: warning or note

The constraint's rule changed: its columns, the table it points at, its actions, its match type,
whether it counts NULLs as equal, or its check. It is a warning when the new rule is validated, as
the migration fails if a row breaks it and PostgreSQL checks every row under the lock of
`constraint-added`; it is a note when the new rule is NOT VALID, as the rows already there are not
checked, or NOT ENFORCED, as no row is checked, new or old, and the sentence says which. The Bfloo
CLI says the change as the rule before and after, or, where those print the same (a column or
table made again under its name), by what differs in the stored form. The safe ways are those of
`constraint-added`. On a partitioned table, CONCURRENTLY is refused on the parent: add the key on
each partition from its own CONCURRENTLY index, then add it on the parent with `ALTER TABLE ONLY`
and attach the indexes, or add it on the parent and accept the wait. A check that PostgreSQL only
re-wrote for its column's new type is `constraint-retyped`, not this. For a check, a foreign key, a
unique key or a primary key whose new rule is validated and enforced, `bfloo gate` counts the rows
the new rule refuses, as it does for the constraint added: the rows whose expression is false, the
rows whose key points at no row, the values more than one row holds
([the rows it counts](gate.md#rows-it-counts-in-the-target)), and marks its line `(changed rule)`,
as the count is of the rule after the change; a new rule that is NOT VALID or NOT ENFORCED checks no
row, so it counts none.

### `constraint-retyped`

- Severity: note

A check changed its stored form because a column it covers changed type. PostgreSQL converts
indexes and simple table constraints that involve the column by reparsing the expression that was
originally supplied, so the check is likely untouched. The Bfloo CLI cannot tell whether the
migration also edited it, so it shows both forms. The column's own change is told as
`type-changed`.

### `constraint-deferral-changed`

- Severity: note

The constraint is now checked at a different time. The Bfloo CLI reads the flags before and after,
and says the case:

- Made DEFERRABLE, a unique, primary key or exclusion constraint: it can be checked at commit, and
  an `INSERT ... ON CONFLICT` that names the constraint, or infers it as the one to detect a clash
  with (always so for `DO UPDATE`), fails, as PostgreSQL supports only NOT DEFERRABLE constraints
  and unique indexes for that.
- Made DEFERRABLE, any other kind such as a foreign key: it can be checked at commit, not at each
  statement. ON CONFLICT is not involved.
- No longer deferrable: it is checked at each statement, so a transaction that relied on checking it
  at commit (swapping two unique values, inserting a child before its parent) fails at the
  statement. `ON CONFLICT` can use it again.
- Only the default moved, INITIALLY IMMEDIATE to INITIALLY DEFERRED: it is checked at commit, not at
  each statement, so a violation shows up at commit. The other way, a transaction that relied on the
  later check fails at the statement.

### `constraint-made-again`

- Severity: warning or note

The same rule was dropped and added again. It is a warning when the name changed: the same rule was
dropped and added again under another name. PostgreSQL does not rebuild a constraint for a rename,
so the wait of `constraint-added` applies, unless the foreign key or check was added NOT VALID and
validated after, or the key was added from a CONCURRENTLY index.

It is a note when the name is the same. The two schemas cannot show whether the migration dropped
and added the constraint: a snapshot holds what a constraint is, not the statements that made it. So the finding says the wait as a condition: if it did, reads
and writes of the table wait while its index is built again. For a foreign key or a check, the wait
is while its rows are checked again.

There is no finding for a foreign key or a check that is NOT VALID or NOT ENFORCED, as it checks no
row already there, nor for a constraint made again by PostgreSQL for a column whose type changed:
the column's own change reports that. Safe ways are those of `constraint-added`, including the
partitioned table case: CONCURRENTLY is refused on a partitioned parent, and `USING INDEX` is not
supported there. Add the key on each partition from its own CONCURRENTLY index, then add it on the
parent with `ALTER TABLE ONLY` and attach the indexes, or add it on the parent and accept the wait.

### `constraint-removed`

- Severity: warning

The database no longer enforces the rule, so rows that break it can come in, and code that relied
on the constraint (an `ON CONFLICT ON CONSTRAINT` name, a foreign key's cascade) stops working.
Safe way: remove it in a deploy after the code no longer relies on it. Dropping a constraint takes
ACCESS EXCLUSIVE.

## Indexes

### `unique-index-added`

- Severity: warning

The migration fails if two rows share a value. If the index is not built CONCURRENTLY, `CREATE INDEX`
takes SHARE, and writes wait until it is done; CONCURRENTLY takes SHARE UPDATE EXCLUSIVE, and writes
go on. CONCURRENTLY cannot run in a transaction; see
[Steps that cannot run inside a transaction](#steps-that-cannot-run-inside-a-transaction). A failed
concurrent build leaves an INVALID index (see `index-invalid`). On a partitioned table CONCURRENTLY
is refused on the parent: create the index on the parent ON ONLY, build each partition's index
CONCURRENTLY, and attach them with `ALTER INDEX ... ATTACH PARTITION`. A unique index over only
columns this pull request adds with nothing to fill them is `index-added` instead, as every row
holds NULL there and NULL passes (unless the index counts NULLs as equal, `NULLS NOT DISTINCT`).

`bfloo gate` counts the values that would fail, on the target, beside this finding: the values
held by more than one row, for an index over columns or expressions, and over only the rows its
condition takes when it is partial
([Rows it counts in the target](gate.md#rows-it-counts-in-the-target)).

### `index-added`

- Severity: note

An index is added. If it is not built CONCURRENTLY, `CREATE INDEX` takes SHARE, and writes to the
table wait until it is done. The Bfloo CLI cannot see how it was built, so the note is the same for
both. A unique index over only columns this pull request adds with nothing to fill them is reported
here too, as every row holds NULL there and NULL passes; an index that
counts NULLs as equal (`NULLS NOT DISTINCT`) is not exempt. On a partitioned table, CONCURRENTLY is
refused on the parent: create it ON ONLY the parent, build each partition's index CONCURRENTLY, and
attach them.

CONCURRENTLY cannot run in a transaction, which most migration tools open:
[Steps that cannot run inside a transaction](#steps-that-cannot-run-inside-a-transaction) says how
to write it in yours.

### `index-invalid`

- Severity: warning

The index is INVALID: queries do not use it. The finding is raised when an index is added INVALID,
and when a valid index goes INVALID. Two causes:

- A `CREATE INDEX CONCURRENTLY` that failed leaves an INVALID index. It is ignored for queries, but
  it still slows every write to the table, and a unique one can still reject duplicates. Drop it
  and build it again.
- On a partitioned table, `CREATE INDEX ... ON ONLY parent` leaves the parent's index INVALID until
  an index is attached for every partition. That is the intended step of the recipe: attach an
  index for every partition, and it becomes valid. Do not drop it.

The Bfloo CLI cannot tell the two apart, as it does not read whether the table is partitioned; the
sentence names both as conditions.

### `unique-index-removed`

- Severity: warning

The database no longer refuses rows that share a value. Code that relied on the index (an
`ON CONFLICT (col)` target) fails. `DROP INDEX` takes ACCESS EXCLUSIVE; `DROP INDEX CONCURRENTLY`
does not block reads or writes but cannot run in a transaction
([how to write it in your tool](#steps-that-cannot-run-inside-a-transaction)), and cannot drop an
index of a partitioned table. `DROP INDEX CONCURRENTLY` cannot drop an index that backs a unique or
primary key constraint; that goes through `DROP CONSTRAINT`, which takes ACCESS EXCLUSIVE.

### `index-removed`

- Severity: note

Queries that used the index may get slower. `DROP INDEX` takes ACCESS EXCLUSIVE; with CONCURRENTLY
it does not block reads or writes, but it cannot run in a transaction
([how to write it in your tool](#steps-that-cannot-run-inside-a-transaction)), and cannot drop an
index of a partitioned table. `DROP INDEX CONCURRENTLY` cannot drop an index that backs a unique or primary
key constraint; that goes through `DROP CONSTRAINT`, which takes ACCESS EXCLUSIVE.

### `index-replaced`

- Severity: warning or note

The index is another one: its columns, expression, method, predicate, uniqueness, its INCLUDE
columns or `NULLS NOT DISTINCT` differ. It is a warning when the old or the new index is unique:
the migration fails if two rows share a value under the new one, and a unique index that stops
being unique no longer refuses them. Otherwise it is a note. Building the new index takes SHARE,
so writes wait while it is built, unless it is built CONCURRENTLY, which cannot run in a
transaction ([how to write it in your tool](#steps-that-cannot-run-inside-a-transaction)). On a
partitioned table, CONCURRENTLY is refused on the parent: use the ON ONLY and
attach recipe of `index-added`. When the new index is also INVALID, or a valid index goes INVALID,
the review reports `index-invalid` too.
