# The rows `bfloo gate` counts

Some findings turn on the rows a table holds. A `NOT NULL` added to a column fails if one row holds
NULL. A unique key fails if two rows share a value. A column or a table the change drops takes its
data with it. A review cannot say how many rows are in these cases, as it never connects to a
database. [`bfloo gate`](gate.md) can, so it counts them on the target.

[Rows it counts in the target](gate.md#rows-it-counts-in-the-target) shows the block of numbers in
the report, what its marks mean, which findings are counted, and how to turn counting off. This
page tells how each count is made, what the gate's role needs, what counting costs the target, and
when a count is not made.

## What is not counted

The gate sees the structure the migrations leave, not their statements. It cannot tell that a
migration fills a new column itself. So the line for a new column says
`the migration fails unless it fills room_id itself`.

Not counted in this version:

- Every other kind of finding. An exclusion constraint is one of them.
- A `NOT NULL` column that is generated. What it computes decides, not the rows.
- A virtual generated column that is dropped. It stores no value, so nothing is lost.
- A type change that only widens the type, or that the Bfloo CLI does not know.
- A finding about a table or column the deployed commit's database does not have, such as a table
  the change adds.

Such a finding has no line in the block, and its `rows` is `null` in the record.

A number is the count at the moment the gate counted. Rows written after it are not in it. A
migration that fills the NULLs, changes the duplicates or fixes the rows that break a check before
it adds the rule does not fail on them. The gate cannot see that.

## The lines a count says

This block holds one line of each kind. A real block holds the lines of its own findings, in the
findings' order:

```text
  Rows in production
    ✗ orders.shipped_at (public.orders.shipped in production)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first
    ✓ orders.paid_at                                            no row holds NULL (48,310 rows)
    ✗ appointments.room_id                                      appointments has 3,120 rows: the migration fails unless it fills room_id itself
    ✓ visits.seat_id                                            visits has no rows: the column can be added
    ✗ customers_email_key                                       1 value is held by 2 of 48,310 rows: the migration fails unless it changes them first
    ✓ orders_number_key                                         no value is held by two rows (48,310 rows)
    ✗ products.price_positive                                   7 of 9,120 rows break the check: the migration fails unless they change first
    ✓ products.stock_check                                      no row breaks the check (9,120 rows)
    ✗ products.price_range (changed rule)                       2 of 9,120 rows break the check: the migration fails unless they change first
    ✗ orders.orders_customer_id_fkey                            3 of 48,310 rows point at no row of public.customers: the migration fails unless they change first
    ✓ orders.orders_region_id_fkey                              every row with a key points at a row of public.regions (48,310 rows)
    ✗ orders.orders_shop_id_fkey                                3,120 of 48,310 rows have a key, and public.shops is new: the migration fails unless it fills public.shops first
    ✗ orders.nickname                                           48,102 of 48,310 rows hold a value: dropping the column loses them
    ✓ orders.legacy                                             no row holds a value (48,310 rows): dropping the column loses nothing
    ✗ orders.status                                             310 of 48,310 rows hold a value: dropping and adding the column again loses them
    ✗ order_status.cancelled                                    214 of 57,430 rows hold it (orders.status 200, refunds.tags 14): the migration fails unless they change first
    ✓ plan.legacy                                               no row holds it (accounts.plan, accounts.plans; 9,120 rows)
    ✓ ticket_state.lost                                         no column in production uses ticket_state
    – mood.sad                                                  not counted: orders.period holds mood inside a range, which the count does not read
    ✗ prices.amount                                             2 of 9,120 rows hold a value integer cannot hold: the migration fails unless they change first; 31 more hold a fraction, which it rounds
    ✗ rates.value                                               31 of 9,120 rows have more than 2 decimals: the migration rounds them, and can fail on rates_value_key, which it checks again after
    ⚠ jobs.size                                                 no row holds a value integer cannot hold (3,120 rows), but jobs_size_check then computes in integer, which can overflow
    ✗ users.id                                                  no row holds a value integer cannot hold (48,310 rows), but its sequence is at 3,000,000,000: the migration fails unless the sequence is set lower first
    ✗ audit_log                                                 1,204,511 rows: dropping the table loses them
    ✗ events                                                    1,204,511 rows in 2 partitions: dropping the table loses them
    – invoices.due_at                                           not counted: another session needed the table
```

A line is named as the tree of the findings names it: the table and the column, in bold. The line
of a check, a foreign key, a unique key or a primary key whose rule the change replaces
([`constraint-replaced`](findings.md#constraint-replaced)) says `(changed rule)` after its name.
Its count is of the rule after the change.

## Duplicates of a key

A new unique index, unique key or primary key is counted as the index would compare the rows:

- Each key column is compared by its operator class and its collation.
- A row with a NULL in a key column is left out. The exception is a key that is
  `NULLS NOT DISTINCT`, which counts NULLs as equal.
- The table is read once for the key.

The line says how many values more than one row holds, how many rows hold them, and how many rows
the table has: `1 value is held by 2 of 48,310 rows`. Two kinds of key are counted the same way.

- **A key over an expression**, such as `CREATE UNIQUE INDEX ON customers (lower(email))`. The gate
  counts the values the expression gives. So two addresses that differ only in case are one value
  here, and a duplicate. The target's own functions evaluate the expression, so they have to be the
  replay's. Before it counts, the gate asks the target whether it has each function, operator, type
  and collation the expression names, with the same signature and the same overloads as the replay.
  One it lacks, or has with other overloads, is not counted. The line says
  `not counted: production has no public.normalize(text)`, or `production has another public.normalize`.
  A function the change replaces with a new body under the same signature is run as the target has
  it, with its old body. This holds for a key and for a check alike, as the gate compares a function
  by its signature and its overloads, not by its body. A check that calls a volatile function of
  PostgreSQL's own or of an extension, such as `random()` or `clock_timestamp()`, is not counted
  either, as such a function answers differently on every run or does more than answer. A function
  of your own is run whether or not you declared how volatile it is. A function the expression runs
  may fail on a row, a division by zero for example. The line then says
  `the key's expression fails on a row (22012, division by zero): the migration fails on it too`. It
  names the error by its SQLSTATE and never gives the server's message, as the message could quote
  a value of your data. An error of the server's own (it ran out of memory, a connection was lost)
  is told as `the server stopped the count`, with its SQLSTATE. It is no failure on a row.
- **A partial key**, one with a condition (`CREATE UNIQUE INDEX ... WHERE active`). Only the rows
  the condition takes are counted, as the index holds only those. The key's expression is never
  evaluated on a row the condition leaves out, so a condition that guards a division is respected.

The gate sends the expression to the target as PostgreSQL printed it in the replay, and first reads
that text itself. It has to be one expression, and every function, operator, type and collation it
names has to be one the key or the check really uses. A text that is anything else is not sent, and
the line says so as for a definition that could not be read
(`the expression of orders_number_key could not be read`).

A key over a column the change adds has nothing to count (`new_column`). A key whose expression or
condition names a column the change renames is not counted either (`renamed`). The replay's print
of the expression says the column by its new name, which the target does not have yet. A key column
the change gives another type, or a class or collation the target has otherwise, is `not_same`.
Exclusion constraints are never counted. A unique key or a primary key whose rule the change
replaces (`constraint-replaced`, over other columns, say) is counted the same way, by its new key,
when the new rule is validated and enforced.

A unique key on a plain table covers that table's own rows and never those of a table that
inherits from it. So only the table's own rows are grouped. A value held by the table and by its
child is no duplicate, and the index is made. A unique key on a partitioned table covers every
partition. PostgreSQL makes none when a partition, at any depth, is a foreign table. Such a key is
not counted, and the line says so:

```text
not counted: events has a foreign partition, so the key cannot be made on it
```

The query that lists the duplicates reads the same rows.

## The rows a check would refuse

A check that is added, validated or enforced fails when a row's expression is false. A row whose
expression is NULL passes, as PostgreSQL has it. The gate counts the rows whose expression is
false, of all the table holds, by the expression as the replay printed it. The line says
`7 of 9,120 rows break the check: the migration fails unless they change first` (`1 of 9,120 rows
breaks the check` for one), or `no row breaks the check (9,120 rows)`. The record gives the SQL
that lists them. The line is named as the tree of the findings names it, the table and the
constraint (`products.price_positive`).

- **The same rows as the statement.** A check is counted through its table, as `ADD CONSTRAINT`
  checks it. A partitioned table's partitions and a table's inheritance children are included. A
  check that is `NO INHERIT` is counted over the table's own rows alone. A table with a foreign
  partition or child is counted over its local tables. A partition whose detach was cancelled half
  way is left out. A count over local tables says how many it summed, after the rows:
  `no row breaks the check (1,204,511 rows in 3 partitions)` for a partitioned table, and
  `in 3 tables` for a plain table with a foreign child, its own among them. The line gives the
  number, not the names.
- **What the expression uses has to be the replay's.** As for a key over an expression, the gate
  asks the target whether it has each function, operator and type the check names, the same as the
  replay does. One it lacks is not counted (`not_same`). A check is not counted either when the
  target holds a column otherwise than the replay does. That is a check that reads a column the
  change adds (`new_column`) or renames (`renamed`), or whose column the change gives another type
  or generation expression (`not_same`, `products.price's type changes in this change`). A check
  that fails on a row (a division by zero) is told by its SQLSTATE alone:
  `the check fails on a row (22012, division by zero): the migration fails on it too`.
- **A check added `NOT VALID` or `NOT ENFORCED` is not counted,** as it checks no row now. Its
  `VALIDATE CONSTRAINT` or enforcing later is counted, as the statement then fails on the rows that
  break it.
- **A check replaced is counted as one added.** A check whose rule the change replaces
  (`constraint-replaced`: dropped and added again under its name with another expression) is
  counted by its new expression, when the new rule is validated and enforced. It is not counted when
  it is `NOT VALID` or `NOT ENFORCED`. The line says the same words.

## The rows a foreign key would refuse

A foreign key that is added, validated or enforced fails when a row has a key that no row of the
table it points at holds. Under the default `MATCH SIMPLE`, a row whose key has a NULL is left
alone, as PostgreSQL has it. Under `MATCH FULL`, a key of several columns fails when some of its
columns are NULL and some are not, and passes when all are. The gate counts, of all the rows of the
table, those PostgreSQL would refuse. The line says
`3 of 48,310 rows point at no row of public.customers: the migration fails unless they change first`
(`1 of 48,310 rows points at no row of public.customers: the migration fails unless it changes
first` for one), or `every row with a key points at a row of public.regions (48,310 rows)`. The
record gives the SQL that lists them. The line is named as the tree of the findings names it, the
table and the constraint (`orders.orders_customer_id_fkey`). It names the table the key points at
as production has it.

- **The same rows as the statement.** The key's table is counted over its own rows when it is a
  plain table, as a foreign key is never inherited by the tables that inherit from it. It is
  counted through its partitions, at any depth, when it is partitioned. The table the key points
  at is read the same way. A plain table is read over its own rows alone, so a key held only by a
  table that inherits from it is no match. A partitioned table is read through its partitions, less
  one whose detach was cancelled half way. PostgreSQL makes no foreign key on a partitioned table
  with a foreign partition, so such a key is not counted
  (`not counted: events has a foreign partition, so the key cannot be made on it`).
- **The same comparison as the key.** Each pair of columns is compared by the equality the key
  uses, as the replay printed it, with each side as the equality takes it. An integer against a
  bigint is compared as a bigint, and a `varchar` against `text` as text. Where the two columns'
  collations differ, the collation of the column the key points at is used, so a nondeterministic
  one is followed. The target has to have the operator, as for a key over an expression
  (`not_same`).
- **A table the change adds.** A key to a table the change creates has no row on production to
  compare with. The table is empty when the key is made, unless the migration fills it first. The
  gate counts the rows that have a key:
  `3,120 of 48,310 rows have a key, and public.shops is new: the migration fails unless it fills public.shops first`
  (`1 of 48,310 rows has a key`), or `no row has a key (48,310 rows)`. A migration that fills the
  new table before it makes the key does not fail on them. The gate cannot see that.
- **A table the gate does not compare.** A key to a table of a schema the gate does not compare,
  such as `auth.users` on Supabase, is counted against the table production has, by the name the
  head's migrations give it. The role needs `SELECT` on the key's columns of that table, and row
  security on it must show the role every row. Otherwise the line says which table it could not
  read (`the gate's role may not read auth.users`).
- **A table the gate does not compare, its types.** The gate holds no snapshot of such a table. So
  it holds the type each key column has on production against the type the replay's equality takes
  there. A column that has another one is not counted (`not_same`), as comparing it would count
  other values than the migration's own check does. The line says
  `not counted: auth.users.id is uuid on production, text in the replay`. A `varchar` column counts
  as the `text` it is compared as.
- **A key over a period.** PostgreSQL 18's `PERIOD` matches a row's range by covering it with the
  referenced ranges. The equality the replay prints for it is an overlap, which would take a range
  that only overlaps for a match. Such a key is not counted, with the reason `operator_class`:
  `not counted: bookings.bookings_room_fkey is over a period, whose ranges the gate does not compare`.
- **Not counted:** a key over a column the change adds, or whose type or generation expression the
  change changes (`new_column`, `not_same`), on either table, and a key that is `MATCH PARTIAL`,
  which PostgreSQL does not implement. A key added `NOT VALID` or `NOT ENFORCED` checks no row now.
  Its `VALIDATE CONSTRAINT` or enforcing later is counted. A key over only columns the change adds
  has no count. The finding says it passes (`constraint-added-on-new-columns`), as every row holds
  NULL there. A key added `NOT VALID` over them has no finding.
- **A key replaced is counted as one added.** A foreign key whose rule the change replaces
  (`constraint-replaced`: to another table or other columns, say) is counted by its new rule, when
  that rule is validated and enforced. It is not counted when it is `NOT VALID` or `NOT ENFORCED`.
  The line says the same words.

## Rows that hold a label

PostgreSQL cannot remove a label from an enum type. So a migration that removes one makes the type
again without it, and converts each column that uses the type through its text. The conversion
fails on the first row that still holds the label. The gate counts those rows in every column the
migration converts, each row once even when two of its columns hold the label, out of all the rows
of the tables it read. The line says
`214 of 57,430 rows hold it (orders.status 200, refunds.tags 14): the migration fails unless they change first`.
It is named as the tree of the findings names the label: its type and the label
(`order_status.cancelled`). It names each column that holds the label with its own count, three at
most, then `and 2 more columns`. When no row holds the label, the line names every column it read:
`no row holds it (accounts.plan, accounts.plans; 9,120 rows)`.

- **Which columns.** A column of the type, an array of it in any number of dimensions, and a domain
  over either, at any depth. The conversion (`ALTER COLUMN ... TYPE ... USING col::text::...`)
  reads them all the same. A column the change drops, gives another type or adds is not converted
  and not counted. The columns of a table the change adds are not counted either. A table or a
  column the change renames is read by the name production has, and so is a type it renames.
- **Partitions and inheritance.** Each table is read over its own rows (`FROM ONLY`). A partitioned
  table's column is told once, by the table, summed over its partitions
  (`events.status 1 in 2 partitions`). A partition whose detach is left pending (a
  `DETACH PARTITION ... CONCURRENTLY` that did not finish) is left out, as a conversion through the
  partitioned table does not reach it. A table that inherits from another is told on its own. A
  foreign table, a view, a materialized view and a temporary table are never read.
- **No column.** When production has no column of the type, the line says
  `no column in production uses ticket_state`. When every column of it is one the change drops or
  gives another type, it says `no column the change keeps uses ticket_state`.
- **Not counted.** A column that holds the type inside a range, a multirange or a composite type is
  not read, and the whole count is not made (`nested_type`):
  `orders.period holds mood inside a range, which the count does not read`. The whole count is not
  made either when a column of a schema the gate does not compare uses the type
  (`column_not_compared`): `audit.log.flag uses flag, in a schema the gate does not compare`. A
  count of only the other columns would read as the whole. The column named is the first, by table
  and column name. A column the role may not read, or a table whose row security shows the role
  only some rows, is told as for any other count, with the table named.
- **The query.** The record's `query` lists the rows that hold the label, one statement for each
  table that holds any, each over the table's own rows (`FROM ONLY`).

## The values a narrower type would not fit

A change of a column's type converts every row. It fails on the first value the new type cannot
hold. It also changes some values without an error: a `numeric` with a fraction is rounded, and a
text loses the trailing spaces past its new length. The gate counts both, each row in one of the
two at most, with a test for each pair of types that cannot fail itself:

| The type changes from | to                                                 | The migration fails on                                                         | The migration changes                                |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `bigint`, `integer`   | a smaller integer type                             | A value out of the new type's range                                            | Nothing                                              |
| `numeric`             | `smallint`, `integer`, `bigint`                    | A value out of the range once it is rounded, `NaN`, `Infinity`, `-Infinity`    | A value with a fraction, which it rounds             |
| `numeric`             | `numeric(p,s)` with fewer whole digits or decimals | A value with too many whole digits once it is rounded, `Infinity`, `-Infinity` | A value with more than `s` decimals, which it rounds |
| `text`, `varchar`     | a shorter `varchar(n)`                             | A value longer than `n` characters without its trailing spaces                 | A value with spaces past `n`, which it cuts          |
| `text`                | `integer`                                          | A value PostgreSQL does not read as an `integer`                               | Nothing                                              |

A NULL fits every type. The line says how many rows the migration fails on, then how many more it
changes:
`2 of 9,120 rows hold a value integer cannot hold: the migration fails unless they change first; 31 more hold a fraction, which it rounds`.
When none fails, it says only what is changed
(`31 of 9,120 rows have more than 2 decimals: the migration rounds them`). With neither, it says
`no row holds a value integer cannot hold (48,310 rows)`. The record gives the first number as
`count` and the second as `changed`.

- **Rows that fit may still fail on a key or a check.** After it converts a column, PostgreSQL
  checks every unique key, exclusion constraint, check and foreign key over it again, and makes its
  indexes again, with the new values. For example, 1.001 and 1.002 are both 1.00 in a
  `numeric(8,2)`, and a unique key then refuses them. The gate does not count those rows. When rows
  are changed, the line names what is checked again, three at most, then `and 2 more`:
  `the migration rounds them, and can fail on rates_value_key, which it checks again after`. A
  check or a foreign key that is `NOT VALID` or `NOT ENFORCED` is not checked again. One the same
  change adds has a line of its own. A key or a check that only a partition has is named too. One
  that only a table made with `INHERITS` has is not named, though the statement converts that table
  as well.
- **A check or an index may compute in the narrower type.** With `size` an `integer`, the check
  `size * 100000 > 0` multiplies as an `integer` and fails on a `size` of 30,000, which fits. The
  line then has `⚠`, even with no row that fails:
  `no row holds a value integer cannot hold (3,120 rows), but jobs_size_check then computes in integer, which can overflow`.
  Only an expression that adds, subtracts, multiplies, divides by something other than a constant,
  negates or takes the absolute value in a narrower type than the column had is named.
- **An identity column's sequence has to fit too.** A column made `GENERATED ... AS IDENTITY` has a
  sequence, which the type change narrows with it. The migration fails when the sequence's value is
  past the new range, whatever the rows hold. The gate reads that value. The line says
  `no row holds a value integer cannot hold (48,310 rows), but its sequence is at 3,000,000,000: the migration fails unless the sequence is set lower first`.
  The record gives it as `sequence_value`. Set it lower in a statement before the type change. In
  the same `ALTER TABLE` it comes too late. The sequence of a `serial` column keeps its own type,
  so the migration does not fail on it and the gate does not read it. The gate does not read the
  sequence of a column whose identity the change removes either, as it cannot see whether that
  comes before the type change.
- **A sequence's own limits are not read.** A `START`, `MAXVALUE` or `MINVALUE` past the new range
  fails the same type change. When your migrations set it, the replay fails on it, and the gate
  stops there. One that was set on the target by hand is not seen, as the definition of a sequence
  is not compared.
- **A `USING` clause is not seen.** The gate compares the structure before and after. So it counts
  as if the migration converted each value the way PostgreSQL does on its own (`amount::integer`).
  A migration whose `USING` does something else (`USING left(code, 50)`) may not fail where the
  line says it does. A `text` column needs one to become an `integer`, so its line names the
  conversion it assumes:
  `3 of 9,120 rows hold a value code::integer fails on: the migration fails unless they change first or its USING converts them`.
- **PostgreSQL 15 cannot test a text.** The test of `text` to `integer` is `pg_input_is_valid`,
  which PostgreSQL 16 brought. On 15 the count is not made (`no_safe_test`). Every other pair is
  counted there.
- **Which rows.** The table is read as the statement reads it: with its partitions and the tables
  that inherit from it. When one of those is a foreign table, it is read over its local tables, as
  [below](#foreign-tables-are-never-read). A partition the same change detaches or drops is still
  counted, as [below](#a-partition-that-leaves-in-the-same-change-is-still-counted). A stored
  generated column is counted by the values it holds. A column retyped more than once since the
  deployed commit is counted from its first type to its last.
- **Not counted:** a change that only widens the type, which fails on no row. A change the Bfloo
  CLI does not know ([`type-changed-unknown`](findings.md#type-changed-unknown)), such as an array,
  a domain or a `character(n)`. A virtual generated column, which stores nothing to convert. A
  stored generated column whose expression changes too.
- **The query.** The record's `query` lists the rows the migration fails on or, when there are
  none, the rows it changes.

## What a drop loses

A migration that drops a column or a table succeeds, and the data is gone. The gate counts what
would be lost, from the rows of the target:

- **A dropped column** (`column-dropped`) counts the rows that hold a value in it, of all the rows
  the table holds: `48,102 of 48,310 rows hold a value: dropping the column loses them`. A value is
  anything but NULL, so a composite whose fields are all NULL is a value, as the column holds it. A
  column dropped and added again under its name (`column-replaced`) is counted the same way, by the
  old column, and says `dropping and adding the column again` for it. A stored generated column
  holds values and is counted like any other. A virtual generated column stores none, so the gate
  asks nothing of it.
- **A dropped table** (`table-dropped`) counts every row of it, and says
  `1,204,511 rows: dropping the table loses them`.
- **Each count is of the table's own rows,** and the query to copy says so:
  `SELECT * FROM ONLY public.audit_log LIMIT 100;`. A table that other tables inherit from is read
  `FROM ONLY` it. A table with no such table is read in the same scan as its other counts, which
  reads the same rows. A table that other tables inherit from loses only its own rows when it is
  dropped. A child the change drops has a finding and a line of its own. A child that defines the
  column itself keeps it when the parent drops it. A child that inherits the column and lives in a
  schema the gate does not compare loses it too when the parent drops it, but it has no line of its
  own, so its rows are in no count.
- **The names are the target's.** A dropped table is named as the finding names it, never followed
  through a rename. When `old` is dropped and `new` is renamed to `old`, the count is of the table
  the target has under that name before the change. A dropped column keeps its name, and a column
  renamed into its name is another column. The table of a column is followed through a rename or a
  move, as for any count (`orders.nickname (public.purchases.nickname in production)`). A column or
  table that the deployed commit's database lacks is not counted.
- **A partitioned table holds no row of its own.** Its partitions do. Its line is the sum over its
  local partitions, at any depth, each read `FROM ONLY` once, and says how many:
  `1,204,511 rows in 2 partitions: dropping the table loses them`, or
  `48,102 of 1,204,511 rows in 2 partitions hold a value: dropping the column loses them`. The line
  gives the number of partitions, not their names. The snapshot holds every partition, but the drop
  is told once, in the finding of the table, which lists them (`with its 6 partitions`, counting
  every partition, those that hold sub-partitions too). So a partition it takes has no line of its
  own. The count of partitions in the line is of the local partitions it reads, those that hold no
  sub-partition, empty or not. A partition dropped alone, its table kept, has its own finding and
  line.
  - The sum leaves out a partition that the change detaches first (`DETACH PARTITION`), whose rows
    survive the drop. It leaves out a foreign partition too, whose rows live on another server:
    dropping a foreign table deletes no remote row, and the gate never reads one.
  - A dropped column's sum also leaves out a partition that the change drops as a table. That
    partition loses its rows to that drop and is counted in that drop's line, so the column's line
    does not count them again. A dropped table's sum keeps its partitions, which the finding lists.
  - A partitioned table with no local partition at all has no partitions to say. Its line reads
    `no rows: dropping the table loses nothing`.
  - A partition whose `DETACH PARTITION ... CONCURRENTLY` was cancelled half way is still dropped
    with its table, so a dropped table's sum holds it. A dropped column stays on it, so that sum
    does not.
  - The query to copy reads through the table (`SELECT * FROM public.events LIMIT 100;`). A table
    with a foreign partition, with a partition detached first or with one whose detach is pending
    has no query, as such a query would list other rows than the sum counts.
- **A partition in a schema the gate does not compare** makes the whole count not made. The
  change's own fate for it, dropped with the table or detached first, cannot be seen:
  `not counted: old.events_19 is a partition of public.events in a schema the gate does not compare`
  (the table as the target names it). Any other partition that is not counted, such as one the role
  may not read, is the reason of the whole count, and the line names it first, as for any table
  counted over its local tables.

## Foreign tables are never read

A partition, or a table that inherits from the counted one, can be a foreign table. Its rows live
on another server, through a foreign data wrapper such as `postgres_fdw`. A count never reads one.
The gate would reach a server it was never pointed at, and PostgreSQL itself checks no foreign row
when it adds a `NOT NULL`.

A table with no foreign partition or child is counted through the table. A table with one is
counted over its local tables: itself and its local partitions and children, at any depth, each
read on its own, and the numbers added up. The count is then of those rows. `12 of 48,310 rows hold
NULL` counts the local rows. The count has no `query` to copy, as a query through the table would
read the foreign table and list rows the statement never checks.

The role needs the rights of each of the local tables. When one of them cannot be counted, because
the role may not read it or because its count was not made, that is the reason of the whole count.
The line names the table before the reason:
`not counted: public.orders_2024: the time for counting ran out`.

A table whose partitions and children are all foreign has no local row to check. It is counted as 0
rows, which the lines say as they say any table with none: `no row holds NULL (0 rows)` for a count
of NULLs, and `orders has no rows: the column can be added` for a count of every row.

A partition whose `DETACH PARTITION ... CONCURRENTLY` was cancelled half way is left out of these
counts, as PostgreSQL leaves it out of the statements it runs on the table. It is not left out of
what a dropped table loses, as the drop takes it too. The count of what a drop loses never reads a
foreign table either, as [What a drop loses](#what-a-drop-loses) tells.

## A partition that leaves in the same change is still counted

The change may also detach a partition of the table (`DETACH PARTITION`) or drop it. Its rows are
still counted with the table's, for a `NOT NULL`, a key, a check, a foreign key and a narrower type.

A migration that detaches or drops the partition first never checks those rows, so the line can say
the migration fails when it goes through. A migration that does it last does check them, and fails
as the line says. The gate does not see the order of the statements, so it keeps the rows in the
count. What a drop loses has rules of its own, [above](#what-a-drop-loses).

## What a line names

When the change renames a table or a column, the target still has the earlier name. The gate counts
under it, and the line names it as well, after the environment's name:
`orders.shipped_at (public.orders.shipped in production)`.

## Numbers only

The text and the record hold counts, never the value of a row. So a deploy job's log or an artifact
holds nothing of your data. The one other number is the last value of an identity column's
sequence, when a narrower type cannot hold it.

Where rows were found, the record also gives the SQL that lists them, `query`, for a person to run
with their own access, such as
`SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;`. The Bfloo CLI
never runs it.

The query that lists duplicates, the rows that break a check, the rows whose foreign key points at
no row, or the values a narrower type does not fit, runs in a read-only transaction of its own:
`BEGIN READ ONLY;`, `SET LOCAL search_path = pg_catalog, pg_temp;`,
`SET LOCAL standard_conforming_strings = on;`, the `SELECT`, then `COMMIT;`.
The key's expression, condition, types and collations, the check's expression, and the foreign
key's operators and types are written as the replay printed them, with everything outside
`pg_catalog` named by its schema. With your own search path, a `public.lower(text)` could stand in
for `lower(email)`, or a `public.text` for `text`, and the query would list other rows than the
count did, and with the setting off a backslash in a text would read as an escape. Both end with the
transaction, so your session keeps its own, and the query writes nothing.

## What the gate's role needs

The gate counts with the connection it reads the target with, so with the role its address names.
Counting needs more of that role than reading the structure did: the `SELECT` right. Before it
counts, the gate asks PostgreSQL what the role may read, and whether row security applies to it.

- **A column counted for NULLs, for the values a drop loses, or for a narrower type needs `SELECT`
  on the column,** which `SELECT` on its table gives. A count of a table's rows, a dropped table's
  too, needs `SELECT` on the table or on any one of its columns. A partitioned table that a drop is
  counted over needs these rights on each of its partitions, which are read on their own, and on
  the table itself. A role granted only the table gets
  `not counted: public.events_a: the gate's role may not read events`.
- **A count of a key's duplicates needs `SELECT` on every column the key reads:** its own columns,
  and every column its expressions and its condition read. Each count needs `USAGE` on the table's
  schema. A role without them gets `not counted: the gate's role may not read orders.shipped`, and
  the run goes on. A role may also lack the right to run a function an expression calls
  (`EXECUTE`). The gate tells it the same way, though the line then reads
  `the gate's role may not run a function the key uses or read a column it reads`. For a check it
  says `the check uses`. A check needs `SELECT` on every column it reads, and on every column for a
  whole-row reference.
- **A count of the rows a foreign key refuses needs `SELECT`** on the key's columns of its own
  table and on the columns it points at in the other table, with `USAGE` on both schemas. The line
  names the table it could not read when it is the other one
  (`the gate's role may not read public.customers`,
  `row security on public.customers shows the role only some rows`).
- **A table with a foreign partition or child is counted over its local tables.** The role needs
  these rights on each of them, not on the table alone. A role granted the table only gets
  `not counted: public.orders_2024: the gate's role may not read orders.shipped`.
- **An identity column made a narrower type needs `SELECT` on its sequence too,** which `SELECT` on
  the table, or `GRANT SELECT ON ALL TABLES`, does not give. A role without it gets
  `not counted: the gate's role may not read the sequence public.users_id_seq`, and this gives it:

  ```sql
  GRANT SELECT ON SEQUENCE public.users_id_seq TO bfloo_gate;
  ```

- **Row security may show a role only some rows of a table.** A count of some rows is smaller than
  the truth, so the gate gives no number: `not counted: row security shows the role only some rows`.
  A role that row security does not apply to sees every row and is counted. That is a superuser, a
  role with `BYPASSRLS` and, unless the table forces row security (`FORCE ROW LEVEL SECURITY`), the
  table's owner.

## What counting costs the target

A count is exact, never a sample or a cap. A sample cannot say that no row holds NULL, and that is
what a team wants to know. So counting reads the whole of each table it counts. In plain words:

- **One scan for the table's NULL, value, row and narrower type questions, however many findings
  ask them, plus one for each unique key, each check and each foreign key the change adds.** The
  scans run one after the other, the smallest table first (by PostgreSQL's own estimate of its
  size). So a table too large for the time limit does not keep the others from being counted. A
  scan of a large table is as heavy as any full scan of it. It reads what is not in memory from the
  disk, which the target's other work shares.
- **A count of what a drop loses reads a table the deploy itself never reads.** Dropping a column
  or a table reads no row, so a migration that only drops is fast. Its count is a scan of the whole
  table, or of every partition of a partitioned one, as heavy as any other. It is one scan of each
  table beside its other counts (a partition is read once, whatever findings ask of it). It runs
  under the same `--rows-time-limit` and gives way as the other scans do. A team that does not want
  the scan of a large table before it drops it passes `--no-rows`.
- **A scan of a unique key groups the rows by the key,** so the server sorts or hashes it and may
  write temporary files on its own disk for a large table. It runs under the same
  `--rows-time-limit`, gives way as the other scans do, and is read-only.
- **Each scan runs in a read-only transaction of its own,** and the server refuses a write in it.
  The transaction sets its time limits for itself alone (`SET LOCAL`), asks which server process it
  is, so that the watcher can name it, and then runs one `SELECT`. PostgreSQL itself refuses a
  second statement in it. The transaction also sets its search path to `pg_catalog, pg_temp`, as
  every read the gate makes of the target does, so a name without a schema is always PostgreSQL's
  own, whatever path the role has. And it is kept to tables: when a view has taken a table's name
  since the gate looked, or row security has been turned on, PostgreSQL refuses the read and runs
  none of that code. A server has the setting for this from PostgreSQL 15.8, 16.4 and 17 on, and on
  an older one nothing is counted. Besides the scans, the gate asks a few short questions of the
  catalogs before it counts: what the role may read, which local tables a table has, and whether the
  target has the functions an expression names. A scan takes the shared lock any query takes, and no
  other.
  While it runs, PostgreSQL keeps the old versions of rows it would otherwise clean up, in every
  table, as it does for any query that long. The transaction ends with its scan, so this lasts no
  longer than the scan, and never past the time limit.
- **Two connections while it counts:** one counts, one watches. A server with no connection left
  for the watcher gets no count at all, as a count that nothing watches could hold up another
  session ([the table below](#when-a-count-is-not-made) gives the line). Both connections are
  closed when the counting ends. The watcher needs no right beyond the role's own. Where the role
  may see other roles' sessions (a superuser, or a member of `pg_read_all_stats`), it reads
  `pg_stat_activity`. Otherwise it reads the table of locks, `pg_locks`, which any role may read.
  Each check is then one look at that table, which takes longer the more locks the server holds.
  The watcher cancels only the count's own transaction, which a role may always do.
- **It gives way.** While a count reads a table, a schema change that another session asks for on
  it (an `ALTER TABLE`, say) waits for the count. Every query on the table that arrives after that
  change waits behind it. So about every half second the gate checks, on the second connection,
  whether a session waits on its count. When one does, it cancels its own count at once, and the
  line says `not counted: another session needed the table`. The target's sessions wait for a count
  for about that long at most, however long the count would have been. The gate cancels its own
  count only, never another session's work: the cancel names the count's server process and the
  time its transaction began.
- **It does not wait for a lock.** A table that another session holds a lock on is given up after a
  second: `not counted: another session held a lock on the table`.
- **On a replica,** PostgreSQL may cancel a read to apply the changes it gets from the primary. The
  count is then not made: `not counted: the replica cancelled the read to apply changes`.

## The time limit

`--rows-time-limit` is the time all the counts of a run may take together, in seconds. It is 60
when left out, and a whole number from 1 to 3600, else a wrong call (exit code `2`). It is how long
your deploy job may wait for the counts. It starts when counting starts, so opening the two
connections and asking what the role may read are in it. It does not include the gate's other work.
When it is spent, a count that is running is cancelled and the counts not yet started are not made.
Each says `not counted: the time for counting ran out`. A team with large tables raises it. What
keeps a count from holding up your other sessions is giving way, not the limit. The reads keep to
the limit. Closing the two connections at the end may add a few seconds when the server is slow to
answer.

A gate stopped while it counts (Ctrl+C, or a deploy job cancelled) ends without waiting for the
count. The server may see that the gate's connection ended, and may be able to check for a client
that has gone. That is PostgreSQL's `client_connection_check_interval`, which the gate sets for its
own reads when the server takes it. The server then ends the count within about a second.
Otherwise, as behind a pooler that may keep the server's connection open, the count runs on until
its time is spent, and gives way to no other session meanwhile.

## When a count is not made

A count that is not made has a line with `–` and the reason, and a code in the record
([`not_counted`](json.md#a-findings-rows)). It is a fact about the run, not a failure of it. The
gate goes on, and the verdict and the exit code are as without the count.

| The line says                                                                                                                               | Because                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `production differs from the deployed commit`                                                                                               | The target has drifted, so nothing is counted                                                                                                                                                                                  |
| `the gate's role may not read orders.shipped`                                                                                               | The role has no `SELECT` on the column or table                                                                                                                                                                                |
| `row security shows the role only some rows`                                                                                                | Row security applies to the role on that table                                                                                                                                                                                 |
| `the time for counting ran out`                                                                                                             | `--rows-time-limit` was spent before this count was made                                                                                                                                                                       |
| `another session needed the table`                                                                                                          | A session waited on the count, which gave way                                                                                                                                                                                  |
| `another session held a lock on the table`                                                                                                  | The table was locked, and the count does not wait for a lock                                                                                                                                                                   |
| `the replica cancelled the read to apply changes`                                                                                           | The target is a replica, and PostgreSQL cancelled the read                                                                                                                                                                     |
| `public.orders_2024: the time for counting ran out`                                                                                         | The table has a foreign partition or child, so it is counted over its local tables. The one named is the first that was not counted: the line puts its name before the reason                                                  |
| `events has a foreign partition, so the key cannot be made on it`                                                                           | A unique key or a foreign key on a partitioned table with a foreign partition, which PostgreSQL cannot make (`foreign_partition`)                                                                                              |
| `old.events_19 is a partition of public.events in a schema the gate does not compare`                                                       | A partition of a partitioned table the change drops, or drops a column of, is in a schema the gate does not compare, so its fate cannot be seen (`partition_not_compared`)                                                     |
| `slug is new in this change`                                                                                                                | A column a key, a check or a foreign key reads (a foreign key's on either table) is added by the change (`new_column`)                                                                                                         |
| `region is renamed in this change, and the key's expression reads it by its new name`                                                       | A column the key's expression or condition reads is renamed by the change (`renamed`)                                                                                                                                          |
| `production has no public.normalize(text)`, `production has another public.normalize`                                                       | The target lacks a function, operator, type or collation the key's print names, or has other overloads of it (`not_same`)                                                                                                      |
| `pg_catalog.clock_timestamp() is volatile, which a count would run on every row`                                                            | The print calls a volatile function of PostgreSQL's own or of an extension (`not_same`)                                                                                                                                        |
| `the expression of orders_number_key could not be read`                                                                                     | The key's expression or condition, or the check, could not be read, or its print is no one expression of the kind PostgreSQL prints (`not_same`)                                                                               |
| `the key's expression fails on a row (22012, division by zero)`                                                                             | The key's expression or condition raised an error on a row, named by its SQLSTATE only (`failed`)                                                                                                                              |
| `region is renamed in this change, and the check reads it by its new name`                                                                  | A column a check reads is renamed by the change (`renamed`)                                                                                                                                                                    |
| `orders.number's type changes in this change`, `products.total's generation expression changes in this change`                              | A column a key, a check or a foreign key reads (a foreign key's on either table) is given another type or another generation expression, so its rows hold other values after the change than the target's rows do (`not_same`) |
| `the gate's role may not read public.customers`, `row security on public.customers shows the role only some rows`                           | The table a foreign key points at is one the role may not read, or one row security shows it only some of (`no_read_right`, `row_security`)                                                                                    |
| `public.customers is not in the database`, `the equality of orders_customer_id_fkey could not be read`                                      | A table the key points at is not on the target, or its equality could not be read or named (`failed`, `not_same`)                                                                                                              |
| `auth.users.id is uuid on production, text in the replay`                                                                                   | A key column of a table the gate does not compare has another type on the target than the replay's equality takes (`not_same`)                                                                                                 |
| `orders.period holds mood inside a range, which the count does not read`, `audit.log.flag uses flag, in a schema the gate does not compare` | A column the migration converts holds the type of a label the change removes inside a range or a composite type, or is in a schema the gate does not compare (`nested_type`, `column_not_compared`)                            |
| `bookings.bookings_room_fkey is over a period, whose ranges the gate does not compare`                                                      | A foreign key over a period (PostgreSQL 18), which the count cannot follow (`operator_class`)                                                                                                                                  |
| `the check fails on a row (22012, division by zero)`                                                                                        | A check's expression raised an error on a row, named by its SQLSTATE only (`failed`)                                                                                                                                           |
| `PostgreSQL 15 cannot test whether text converts to integer`                                                                                | A `text` column is made an `integer`, and the target has no `pg_input_is_valid`, the one test of a text that cannot fail itself (`no_safe_test`)                                                                               |
| `the gate's role may not read the sequence public.users_id_seq`                                                                             | An identity column is made a narrower type, and the role has no `SELECT` on its sequence (`no_read_right`)                                                                                                                     |
| `no second connection could be opened to watch the counts, so nothing was counted`                                                          | The gate could not open the connection that watches, and counts only with it                                                                                                                                                   |
| `the server is older than PostgreSQL 15.8 or 16.4, so it can't keep a read from a view put in a table's place`                              | A count reads tables only, never a view that took a table's name since the gate looked. The server has no setting for that before those minor releases (`failed`)                                                              |
| Words of their own                                                                                                                          | Another reason: a table or column the target turns out not to have, a connection lost while counting, or a count another session cancelled (`another session cancelled the count`)                                             |

## See also

- [Rows it counts in the target](gate.md#rows-it-counts-in-the-target): the block, its marks, what
  is counted and how to turn counting off.
- [`bfloo gate`](gate.md): the command.
- [A finding's rows](json.md#a-findings-rows): the `rows` of each finding in the record.
- [Findings](findings.md): every finding, and the safe way to write the step.
