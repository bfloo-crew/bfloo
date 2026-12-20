// The shape of a question about the rows of the target: what one finding asks to have counted,
// under the names the target has (as of 2026-12-10), and a question about duplicates once the
// target has said how its keys are grouped, a key over an expression or with a condition included
// (as of 2026-12-11), and a question about what dropping a column or a table loses, with how the
// catalog says its table is read (as of 2026-12-12), and a question about the rows a new check
// refuses, with how its table is read (as of 2026-12-12), and a question about the rows a new
// foreign key refuses, with how both its tables are read (as of 2026-12-12), and a question about
// the rows that hold an enum label the change removes, with the columns of the target it reads
// (as of 2026-12-18), and a question about the rows whose value a narrower type does not fit
// (as of 2026-12-20), with the keys and checks PostgreSQL tries again over the converted values
// and the arithmetic that can overflow (as of 2026-12-20), and, for an identity column, the range its
// sequence has to stay in (as of 2026-12-20)

import type { Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import type { Narrowing } from '../findings/type-changes.ts';
import type { NamedIdentity, PrintedReference } from '../snapshot/types.ts';

// What every question holds, whatever it counts
interface QuestionAbout {
  /**
   * The finding's place among the findings it was made from (`questionsOf`'s `findings`), which is
   * its place in the record's findings: the answer is given back by it (`gateRecordOf`'s `rows`).
   */
  finding: number;
  /**
   * The table by the schema and name the target has, which are the earlier ones when the change
   * renames or moves it: the names of the deployed commit's migrations, not the head's.
   */
  table: TableName;
  /**
   * The target's full name of what is counted (`public.orders.shipped` for a column,
   * `public.orders` for a table and for a key's table), set only when the change renames or moves
   * it, since the finding names it as it is after the change; `null` when both sides call it the
   * same.
   */
  nameInTarget: string | null;
}

/** The question of a finding about NULLs: how many rows hold NULL in a column. */
export interface NullQuestion extends QuestionAbout {
  /** What is counted: the rows that hold NULL in `column`. */
  counted: 'null';
  /** The column by the name the target has, which is the earlier one when the change renames it. */
  column: string;
}

/**
 * An index, a constraint or a foreign key as a line of the gate names it (as of 2026-12-20): by
 * its name alone when it belongs to the table of the finding or to one of its partitions, and with
 * its table, written as the findings' tree writes one, when it belongs to another.
 */
export interface ObjectName {
  /** The object's own name, as the head holds it. */
  name: string;
  /**
   * The object's table as the findings' tree writes one (`invoices`, `audit.invoices`), set only
   * for a foreign key of another table that points at the column; `null` for an object of the
   * finding's own table or of one of its partitions.
   */
  table: string | null;
}

/**
 * A key, a check, a foreign key or an index that computes in an integer type narrower than the one
 * the column had (as of 2026-12-20), which a value that itself fits can overflow.
 */
export interface Overflow {
  /** The object. */
  name: ObjectName;
  /**
   * The type its arithmetic with the column comes out in, the narrowest of them when it has more
   * than one.
   */
  type: 'smallint' | 'integer';
}

/**
 * What PostgreSQL tries again over the converted values of a column whose type the change narrows
 * (as of 2026-12-20), which a count of the rows that do not fit does not count: nothing in it is a
 * number, and no row of the record holds it.
 */
export interface CheckedAgain {
  /**
   * The unique keys, exclusion constraints, validated checks and foreign keys, and the indexes,
   * that PostgreSQL checks or computes again over the new values, so the rows that are only
   * rounded or cut can still make the migration fail; each once, sorted by the table that holds it
   * and then by name.
   */
  again: ObjectName[];
  /**
   * The checks and the indexes among them whose expression or condition does arithmetic with the
   * column in an integer type narrower than the column had, so it can overflow on a value that
   * fits; sorted as `again` is.
   */
  overflows: Overflow[];
}

/**
 * The range an identity column's sequence has to stay in for its type to be changed (as of
 * 2026-12-20): the new integer type's lowest and highest value, each as text, as a `bigint` is
 * more than a number holds exactly.
 */
export interface SequenceRange {
  /** The lowest value the new type holds, as text. */
  min: string;
  /** The highest value the new type holds, as text. */
  max: string;
}

/**
 * The question of a finding about a column whose type the change narrows (`type-changed`, as of
 * 2026-12-20): how many rows hold a value the new type cannot hold, which the migration fails on,
 * and how many hold one it would change without failing (rounded, or trailing spaces cut), and,
 * for an identity column, whether its sequence's last value fits the new type, which the migration
 * fails on too.
 */
export interface NotFittingQuestion extends QuestionAbout {
  /** What is counted: the rows whose value in `column` the new type does not fit. */
  counted: 'not_fitting';
  /** The column by the name the target has, which is the earlier one when the change renames it. */
  column: string;
  /** What the pair of types comes to: the tests of the rows that fail and of those that change. */
  narrowing: Narrowing;
  /**
   * The range the column's sequence has to stay in (as of 2026-12-20), set only when the column is
   * an identity column in the deployed commit's snapshot and in the head's, and the pair is an
   * integer type made a narrower one: the migration gives the sequence the new type too, and fails
   * (22023) when its last value is outside it. The count then reads the sequence (`readSequences`).
   * `null` for any other column, which has no sequence of its own to change: a `serial` column's
   * stays as it is, and an identity the same change adds or removes is not read.
   */
  sequence: SequenceRange | null;
  /**
   * What the head holds that PostgreSQL tries again over the converted values (as of 2026-12-20),
   * read from the head's snapshot and never counted; the line of the gate names it, and only for a
   * count that was made.
   */
  checkedAgain: CheckedAgain;
}

/**
 * The question of a finding about a column the change adds as `NOT NULL` with nothing to fill it:
 * how many rows the table has, as each one would hold NULL.
 */
export interface AllQuestion extends QuestionAbout {
  /** What is counted: every row of `table`. */
  counted: 'all';
  /** No column: the column is new, so the target has none of that name. */
  column: null;
  /**
   * Always `false`: the table is not dropped, which tells this question from a dropped table's
   * (`DroppedTableQuestion.dropped`, as of 2026-12-12), as both count every row.
   */
  dropped: false;
}

/**
 * The question of a finding about a column the change drops, or drops and adds again
 * (`column-dropped`, `column-replaced`, as of 2026-12-12): how many rows hold a value in it, which
 * dropping it loses. The column keeps the name it has on the target, which the change never
 * renames for this count.
 */
export interface ValueQuestion extends QuestionAbout {
  /** What is counted: the rows of `table` that hold a value in `column`. */
  counted: 'value';
  /** The column by the name the target has, which is the finding's. */
  column: string;
  /**
   * The partitions the count leaves out, with whatever is below them, by the names the target
   * has; those whose parent is the table or one of its partitions, which the change either
   * detaches before it drops (`partition-detached`: the drop leaves them alone) or drops whole as
   * tables of their own (`table-removed`: they lose their rows to that drop, and have a line of
   * their own, so the column's count is not also theirs).
   */
  detached: TableName[];
}

/**
 * The question of a finding about a table the change drops (`table-dropped`, as of 2026-12-12):
 * how many rows it holds, which dropping it loses. It is counted as `all`, as the record says
 * nothing else of it; the question tells it by `dropped`.
 */
export interface DroppedTableQuestion extends QuestionAbout {
  /** What is counted: every row the drop deletes, those of `table` and of its partitions. */
  counted: 'all';
  /** No column: the whole table goes. */
  column: null;
  /**
   * Always `true`: the table is dropped, which tells this question from the count of a new
   * column's rows (`AllQuestion.dropped`), and which makes a partition whose detach is pending
   * a leaf of its sum, as the drop takes it too (`leavesSql`).
   */
  dropped: true;
  /**
   * The partitions the change detaches before it drops (`partition-detached`), by the names the
   * target has, which the drop leaves alone and the count leaves out, with whatever is below
   * them; those whose parent is the table or one of its partitions.
   */
  detached: TableName[];
}

/** The questions about what a drop loses: of a column, or of a table. */
export type DropQuestion = ValueQuestion | DroppedTableQuestion;

/**
 * How a question about what a drop loses reads the target, once the catalog has said what the
 * table is (as of 2026-12-12). Told by `kind`.
 *
 * | `kind`         | Reads                                                                            |
 * | -------------- | -------------------------------------------------------------------------------- |
 * | `'own'`        | a plain table's own rows, `FROM ONLY` it                                         |
 * | `'partitions'` | a partitioned table's local partitions, each `FROM ONLY` it, summed (`leaves.ts`) |
 */
export type DropReading =
  | {
      /** A plain table. */
      kind: 'own';
      /**
       * Whether inheritance children exist, so that `FROM ONLY` reads fewer rows than the table
       * does: the question then has a scan of its own; without, it shares the table's scan with
       * the other questions about it, as both read the same rows.
       */
      children: boolean;
    }
  | {
      /** A partitioned table. */
      kind: 'partitions';
      /**
       * Whether a foreign table is among its partitions or children, at any depth: such a count
       * has no query to copy, as a query through the table would reach it.
       */
      foreign: boolean;
    };

/**
 * A question about what a drop loses, once the catalog has said how its table is read
 * (`DropReading`, as of 2026-12-12).
 */
export type ReadyDropQuestion = DropQuestion & {
  /** How the table is read. */
  reading: DropReading;
};

/**
 * A question a scan of a table answers (as of 2026-12-12): about NULLs, about values a narrower
 * type does not fit (as of 2026-12-20), about every row, or about what a drop loses, once it is
 * ready to be read.
 */
export type ScanQuestion = NullQuestion | NotFittingQuestion | AllQuestion | ReadyDropQuestion;

/** A key place that is a column of the table. */
export interface ColumnSource {
  /** Always `column`. */
  kind: 'column';
  /** The column by the name the target has, which is the earlier one when the change renames it. */
  column: string;
}

/** A key place that is an expression, as the replay printed it. */
export interface ExpressionSource {
  /** Always `expression`. */
  kind: 'expression';
  /**
   * The expression as `pg_get_indexdef(index, n, true)` prints it under the path `pg_catalog,
   * pg_temp` (`lower(email)`, `public."normalize"(code)`): SQL text, every function, operator,
   * type and collation outside `pg_catalog` written with its schema, which the count runs on the
   * target as it is, under the same path. Its column names are the head's, never rewritten.
   */
  expression: string;
}

/** What a key place is: a column, or an expression, as the key holds it. */
export type KeySource = ColumnSource | ExpressionSource;

/**
 * What the scan of a key evaluates on each row of the table, which the words of an error name
 * (as of 2026-12-11): the key's `expression`, its `condition`, or `expression or condition` for a
 * key that has both; and, for the scan of a check (as of 2026-12-12), the `check`, whose words do
 * not say "the key's", and the `foreign key`, whose scan compares a key with the rows of the table
 * it points at, and whose words say "the foreign key".
 */
export type Evaluating =
  'expression' | 'condition' | 'expression or condition' | 'check' | 'foreign key';

/**
 * One place of a unique key, as a count of its duplicates reads it (as of 2026-12-11): a column by
 * its name on the target or an expression by its print, and the operator class and collation the
 * key compares it with, named as the head's snapshot names them (`Snapshot.identities`), for the
 * target to find by name (`sameOnTargetSql`).
 */
export interface KeyColumn {
  /** What the place is: a column, or an expression. */
  source: KeySource;
  /** The key place's operator class (`indclass`): a btree class, by its owner and name. */
  operatorClass: NamedIdentity;
  /**
   * The key place's collation (`indcollation`), by its owner and name; `null` for a place whose
   * type has none.
   */
  collation: NamedIdentity | null;
}

/**
 * Why a question about duplicates, about a check or about a foreign key is not asked of the target
 * at all, found before anything connects (as of 2026-12-11; a check's too since 2026-12-12, and a
 * foreign key's): a column the key, an expression of it, its condition or the check reads, or a
 * column of a foreign key on either side, that the change adds, which the target lacks or holds as
 * another column (`new_column`); a column an expression, the condition or the check reads that the
 * change renames, which the print would read by its new name (`renamed`); or a column the change
 * gives another type or generation expression, an operator class or collation the head's snapshot
 * could not name, a foreign key's equality it could not name, or a key, a check or a foreign key
 * whose trees it could not read or name (`not_same`); or a foreign key over a period, whose
 * equality (an overlap of ranges, where PostgreSQL needs the referenced ranges to cover the row's)
 * the count cannot follow (`operator_class`, as of 2026-12-12). `problem` is the words of the line,
 * after `not counted:`.
 */
export interface Unasked {
  /** The reason the record gives. */
  reason: 'new_column' | 'renamed' | 'not_same' | 'operator_class';
  /** What it is, in words for the text: it opens with a lower case letter or a marked name. */
  problem: Words;
}

/**
 * The question of a finding about a unique key the change adds (`unique-index-added`, or
 * `constraint-added` of a unique key or a primary key, or `constraint-replaced` of one whose new
 * rule is validated and enforced, as of 2026-12-12): how many rows share a value of the key
 * with another row, and how many values they share (as of 2026-12-11). The key may be over
 * expressions and have a `WHERE` condition (a partial index): both are counted as the replay
 * printed them, once the target is shown to resolve every name in them as the replay did.
 */
export interface DuplicateQuestion extends QuestionAbout {
  /** What is counted: the rows whose key value another row holds too. */
  counted: 'duplicate';
  /** The index's or the constraint's name, as the finding names it: the line's label. */
  key: string;
  /** The key's places in key order; empty when the question is `unasked`. */
  columns: KeyColumn[];
  /**
   * Whether the key counts NULLs as equal (`NULLS NOT DISTINCT`), so a row with a NULL key is one
   * value like any other; else such a row is never a duplicate.
   */
  nullsNotDistinct: boolean;
  /**
   * The key's `WHERE` condition as `pg_get_expr(indpred, indrelid, true)` prints it under the path
   * `pg_catalog, pg_temp`; `null` for a key over all rows. Only the rows it takes are counted.
   */
  predicate: string | null;
  /**
   * What the keys' expressions and the condition refer to: every function, operator, type and
   * collation, each with its signature and candidates, as the replay named them. The target must
   * have each of them as named (`sameOnTargetSql`); empty for a key of plain columns.
   */
  references: PrintedReference[];
  /**
   * The columns the key's expressions and its condition read, by the names the target has, each
   * once, in the order the expressions and then the condition read them (a whole-row reference
   * in the table's order); one a key column also names is listed here too (`columnsRead`
   * joins the two without a repeat). A whole-row reference lists every column. The role must read
   * them all.
   */
  reads: string[];
  /** Why the question is not asked of the target at all; `null` when it is asked. */
  unasked: Unasked | null;
}

/**
 * The question of a finding about a check the change adds, validates, enforces or replaces
 * (`constraint-added`, `constraint-validated`, `constraint-enforced` of a check, or
 * `constraint-replaced` by a validated, enforced one, as of 2026-12-12): how many rows break it,
 * which the migration's own statement fails on. A check passes NULL, so only a row whose expression
 * is false breaks it. The expression is counted as the replay printed it, once the target is shown to resolve every name in it as the replay did.
 */
export interface CheckQuestion extends QuestionAbout {
  /** What is counted: the rows whose expression is false. */
  counted: 'failing_check';
  /** The constraint's name, as the finding names it: the line's label. */
  constraint: string;
  /**
   * The check's expression as `pg_get_expr(conbin, conrelid, true)` prints it under the path
   * `pg_catalog, pg_temp` (`price > 0::numeric`, `public.positive(v)`, `w.* IS NOT NULL`): SQL
   * text, every function, operator, type and collation outside `pg_catalog` written with its
   * schema, which the count runs on the target as it is, under the same path. Its column names are
   * the head's, never rewritten, and a reference to the whole row is the table's own name
   * (`alias`). Empty when the question is `unasked`.
   */
  expression: string;
  /**
   * What the expression refers to: every function, operator, type and collation, each with its
   * signature and candidates, as the replay named them. The target must have each of them as
   * named (`sameOnTargetSql`); empty for an expression that names none.
   */
  references: PrintedReference[];
  /**
   * The columns the check's stored tree reads, by the names the target has, each once, in the
   * order the tree reads them (a whole-row reference lists every column, in the table's order).
   * The role must read them all; empty for a check that reads none (`CHECK (true)`).
   */
  reads: string[];
  /**
   * Whether the check is `NO INHERIT`: the statement checks the table's own rows only, never those
   * of its children, so the count reads `FROM ONLY` the table, whatever is below it.
   */
  noInherit: boolean;
  /**
   * The name the table is read under, which is the head's name of the table the constraint is on:
   * a reference to the whole row prints the table's own name, and a plain column prints bare, so
   * the scan reads the table `AS` this name, whatever the target calls the table (a table the
   * change renames) and whichever leaf of it is read (a partition's check reads its own table, a
   * partitioned table's leaves read `AS` the parent's name).
   */
  alias: string;
  /** Why the question is not asked of the target at all; `null` when it is asked. */
  unasked: Unasked | null;
}

/**
 * How a check is read once the catalog has said what its table is (as of 2026-12-12).
 *
 * | Value          | Reads                                                                                 |
 * | -------------- | ------------------------------------------------------------------------------------- |
 * | `'through'`    | the table, its partitions and children included, as the statement checks them         |
 * | `'only'`       | the table's own rows, `FROM ONLY` it: a `NO INHERIT` check                            |
 * | `'partitions'` | a partitioned table's local partitions, each `FROM ONLY`, summed (`leaves.ts`)        |
 * | `'tables'`     | a plain table's own and its children's local tables, each `FROM ONLY`, summed         |
 *
 * The last two are for a table with a foreign partition or child below it, at any depth, which no
 * count reads; they differ only in the word the line says of the sum (`in 3 partitions`, `in 3
 * tables`, `CountedRows.partitions` and `CountedRows.tables`).
 */
export type CheckReading = 'through' | 'only' | 'partitions' | 'tables';

/**
 * A question about a check once the catalog has said how its table is read (as of 2026-12-12).
 * Nothing else is added to it, as it needs nothing of the target but the references it was
 * shown to have (`sameOnTargetSql`).
 */
export type ReadyCheckQuestion = CheckQuestion & {
  /** How the table is read. */
  reading: CheckReading;
};

/**
 * A question that may be counted table by table, over the local tables below its table (as of
 * 2026-12-12): one a scan of a table answers, or one about a check, ready to be read. A table with
 * a foreign partition or child, which no count reads, is counted so (`leaves.ts`).
 */
export type LeafQuestion = ScanQuestion | ReadyCheckQuestion;

/** A schema and a name, as an operator is named (as of 2026-12-12). */
export interface OperatorName {
  /** The schema the operator is in. */
  schema: string;
  /** The operator's name, as `=`. */
  name: string;
}

/**
 * The table a counted foreign key points at (as of 2026-12-12), which the line of the gate names.
 */
export interface ReferencedTable {
  /**
   * The table as `schema.table`, by the name the target has (the head's for a table the change
   * adds).
   */
  table: string;
  /** Whether the change adds the table, so the target has none. */
  added: boolean;
}

/**
 * What a foreign key compares in one key column: the referenced column, by the name the target has,
 * the operator the key's equality is (`conpfeqop`, "referenced = referencing") and the types it
 * takes on each side, as the head's snapshot printed them (`PrintedEquality`).
 */
export interface ForeignKeyEquality {
  /** The referenced column, by the name the target has. */
  column: string;
  /**
   * The equality operator by the schema and name the snapshot read from the key's `conpfeqop`
   * (`pg_catalog` and `=` for an integer column that points at a bigint key), which the count
   * writes as
   * `OPERATOR(pg_catalog.=)`.
   */
  operator: OperatorName;
  /**
   * The type the referenced column is cast to, the operator's left input type
   * (`format_type`, `bigint`, `ext.citext`); `null` for a pseudo-type (an enum's or an array's
   * operator), which casts nothing.
   */
  referencedType: string | null;
  /**
   * The type the referencing column is cast to, the operator's right input type; `null` for a
   * pseudo-type, which casts nothing.
   */
  referencingType: string | null;
}

/**
 * The table a foreign key points at, as the question asks the target for it (as of 2026-12-12).
 *
 * | `added` | The table                                                                                       | The count is of                                             |
 * | ------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
 * | `false` | one the target has, by the schema and name it has there (a table the gate does not compare too) | the rows whose key matches no row of it                     |
 * | `true`  | one the change adds, by its later name, which the target lacks                                  | the rows that have a key, as every one would match nothing  |
 */
export type ForeignKeyTarget =
  | {
      /** The table is on the target. */
      added: false;
      /** The table, by the schema and name the target has. */
      table: TableName;
      /**
       * Whether the gate compares the table (its snapshots hold it, so a column of it that the
       * change gives another type is known). `false` for a table of another schema (`auth.users`),
       * whose key columns' types on the target are checked against the equality's instead
       * (`referencedTypeProblem`, as of 2026-12-12).
       */
      compared: boolean;
      /**
       * What each key column compares, in key order, by the names the target has; empty when the
       * question is `unasked`.
       */
      equalities: ForeignKeyEquality[];
    }
  | {
      /** The table is one the change adds. */
      added: true;
      /** The table, by the schema and name the head has. */
      table: TableName;
    };

/**
 * The question of a finding about a foreign key the change adds, validates, enforces or replaces
 * (`constraint-added`, `constraint-validated`, `constraint-enforced` of a foreign key, or
 * `constraint-replaced` by a validated, enforced one, as of 2026-12-12): how many rows of its table
 * have a key that matches no row of the table it points at, which the migration's own statement
 * fails on. The statement's first check is what is counted: a
 * row whose key is set (`MATCH SIMPLE`: every column not NULL; `MATCH FULL`: any column not NULL)
 * and for which no referenced row has an equal key under the key's own equality operators. A foreign
 * key to a table the change adds counts the rows that have a key, as the migration fails on them
 * unless it fills that table first.
 */
export interface ForeignKeyQuestion extends QuestionAbout {
  /** What is counted: the rows whose key is set and matches no referenced row. */
  counted: 'orphan';
  /** The constraint's name, as the finding names it: the line's label. */
  constraint: string;
  /**
   * The key's columns of `table`, by the names the target has, in key order; empty when the
   * question is `unasked`.
   */
  columns: string[];
  /**
   * How a NULL in the key is matched: `simple` (a row with any NULL passes) or `full` (a row with
   * only NULLs passes, a mix of NULL and a value fails).
   */
  match: 'simple' | 'full';
  /** The table the key points at, and what its columns compare. */
  referenced: ForeignKeyTarget;
  /**
   * What the key's equality operators refer to: each operator with its signature and candidates,
   * as the replay named them. The target must have each of them as named (`sameOnTargetSql`); empty
   * for a table the change adds, whose rows are never compared, and when the question is
   * `unasked`.
   */
  references: PrintedReference[];
  /** Why the question is not asked of the target at all; `null` when it is asked. */
  unasked: Unasked | null;
}

/**
 * A question about a foreign key once the catalog has said how its tables are read and the
 * collations its columns are compared under (as of 2026-12-12).
 */
export type ReadyForeignKeyQuestion = ForeignKeyQuestion & {
  /**
   * Whether the key's table is read `FROM ONLY` (a plain table, whose key is never inherited by its
   * children); through the table when `false` (a partitioned table, whose key covers every
   * partition).
   */
  referencingOnly: boolean;
  /**
   * Whether the referenced table is read `ONLY` (a plain table: a key held only by one of its
   * inheritance children is no match); through the table when `false` (a partitioned table).
   */
  referencedOnly: boolean;
  /**
   * For each key column, the collation the referencing column is compared under when the target
   * gives the two columns different ones (the referenced column's, qualified and quoted:
   * `pg_catalog."default"`, as PostgreSQL's own check does); `null` where both have the same one,
   * and for every column of a table the change adds.
   */
  collations: (string | null)[];
};

/**
 * A question whose references the target must have as the replay named them before it is counted
 * (as of 2026-12-12): a key's expressions and condition, a check's expression, or a foreign key's
 * equality operators.
 */
export type ReferringQuestion = DuplicateQuestion | CheckQuestion | ForeignKeyQuestion;

/**
 * A question about one table, the kind every question was before the one about an enum label
 * (`LabelQuestion`, as of 2026-12-18): it has a `table`, which the rights, the leaves and the scans
 * are asked by.
 */
export type TableQuestion =
  | NullQuestion
  | NotFittingQuestion
  | AllQuestion
  | DropQuestion
  | DuplicateQuestion
  | CheckQuestion
  | ForeignKeyQuestion;

/** A column of the target, by the names the target has (as of 2026-12-18). */
export interface LabelColumn {
  /** The schema of the column's table. */
  namespace: string;
  /** The column's table. */
  table: string;
  /** The column. */
  column: string;
}

/**
 * A column of the head that holds the enum type inside another type (as of 2026-12-18), by the
 * names the target has, with what holds it.
 */
export interface NestedLabelColumn extends LabelColumn {
  /**
   * What holds the type: a `range` over it, a `multirange` over one, or a `composite` type with an
   * attribute of it (through any array or domain). The count does not read a value of any.
   */
  kind: 'range' | 'multirange' | 'composite';
}

/**
 * The question of a finding about an enum label the change removes (`enum-label-removed`, as of
 * 2026-12-18): how many rows still hold the label, in every column the migration converts to the
 * type without it, each row once. It names no table of its own: the columns are found on the target
 * (`readLabelColumns`), and the question says which of them the change keeps converting.
 */
export interface LabelQuestion {
  /**
   * The finding's place among the findings it was made from, which is its place in the record's
   * findings (`QuestionAbout.finding`).
   */
  finding: number;
  /** What is counted: the rows that hold `label` in a column of `enumType`. */
  counted: 'label';
  /**
   * The enum type by the schema and name the target has, which are the earlier ones when the change
   * renames or moves it: the names of the deployed commit's migrations, not the head's.
   */
  enumType: TableName;
  /** The label the change removes. */
  label: string;
  /**
   * The target's full name of the type (`public.status`), set only when the change renames or moves
   * it, since the finding names it as it is after the change; `null` when both sides call it the
   * same.
   */
  nameInTarget: string | null;
  /**
   * The columns the migration converts, by the names the target has: every column of the head that
   * reaches the type through arrays and domains, walked back through the renames of its table and of
   * the column. A column the change adds, drops, or gives a type that does not reach the type is
   * not in it, nor is one of a table the change adds.
   */
  converted: LabelColumn[];
  /** The columns of the head that hold the type inside a range, a multirange or a composite type. */
  nested: NestedLabelColumn[];
}

/**
 * What one finding asks of the target: the rows to count, told by `counted`, and where, under the
 * names the target has. Plain data, made by `questionsOf` before anything connects, and read by
 * `rightsSql`, `sameOnTargetSql`, the scans' SQL and `rowsQuery`. A question of what a drop loses
 * (`ValueQuestion`, `DroppedTableQuestion`, as of 2026-12-12) is told by its tag, `counted` for a
 * column's and `dropped` for a table's (`isDropQuestion`, `isDroppedTable`); the words of its line
 * are told by the finding's code instead, as the record's `counted` is `all` for a table dropped
 * and for a column added alike. A question about an enum label (`LabelQuestion`, as of 2026-12-18)
 * is the one that has no `table`, told by `counted` (`isLabelQuestion`).
 */
export type RowQuestion = TableQuestion | LabelQuestion;

/**
 * One column of the target that holds the enum type, as the catalog says it (as of 2026-12-18),
 * with what the count needs to read it.
 */
export interface TargetLabelColumn {
  /** The column's table, by the schema and name the target has. */
  table: TableName;
  /** The column. */
  column: string;
  /**
   * How the column holds the type: `plain` for the type itself, an array of it or a domain over
   * either, or what holds it inside, `range`, `multirange` or `composite`.
   */
  kind: 'plain' | 'range' | 'multirange' | 'composite';
  /** Whether the column is read as an array (an array, a domain over one, or an array of a domain). */
  array: boolean;
  /**
   * The table the column's entry is named by: the root of the partition tree when the table is a
   * partition, else the table itself.
   */
  root: TableName;
  /** Whether the table is a partition. */
  partition: boolean;
  /**
   * Whether the table's detach is pending, or a partition above it: the migration's conversion
   * through its parent never reaches it.
   */
  pending: boolean;
  /** Whether the role may use the table's schema and read the column. */
  readable: boolean;
  /** Whether row security applies to the role on the table. */
  rowSecurity: boolean;
  /** The rows the table is estimated to hold (`pg_class.reltuples`); `null` for none. */
  tuples: number | null;
}

/**
 * What one table's scan reads for a question about a label (as of 2026-12-18): the question and the
 * columns of the table the migration converts, which the scan tests for the label.
 */
export interface LabelTableRead {
  /** The question the columns are read for. */
  question: LabelQuestion;
  /** The table's columns of the type, in the order their own counts are asked in. */
  columns: readonly LabelColumnRead[];
}

/** One column a scan tests for a label: its name and whether it is read as an array. */
export interface LabelColumnRead {
  /** The column, by the name the target has. */
  column: string;
  /** Whether the column is read as an array (`TargetLabelColumn.array`). */
  array: boolean;
}

/**
 * What the line of a counted label needs besides the record's numbers (as of 2026-12-18): the
 * columns read, each with its own count, and whether the type has no column at all or none the
 * change keeps converting.
 */
export interface LabelCount {
  /**
   * Each column read, in byte order of its name, with the rows of it that hold the label. A column of
   * a partitioned table is one entry, named by the root table, over all its partitions.
   */
  entries: LabelEntry[];
  /**
   * `target` when no column of the target uses the type, `kept` when some do but none the change
   * keeps converting; `null` when columns were read.
   */
  none: 'target' | 'kept' | null;
}

/** One column the count of a label read: its name, its own count and how many partitions it sums. */
export interface LabelEntry {
  /** The table, as the tree names it, and the column: `orders.status`, `audit.log.flag`. */
  name: string;
  /** The rows of this column that hold the label, over all its partitions. */
  count: number;
  /** How many partitions the count is over; `undefined` for a column of a table that is no partition. */
  partitions: number | undefined;
}

/**
 * A key place as the count groups it on the target, from what the target answered of its
 * operator class and collation (`sameOnTargetOf`, as of 2026-12-11), each written as SQL takes
 * it.
 */
export interface GroupedKey {
  /** What the place is: a column by the name the target has, or an expression by its print. */
  source: KeySource;
  /**
   * The operator class's input type as the target prints it under the path `pg_catalog, pg_temp`
   * (`format_type`: `text`, `public.citext`), which the place is cast to so the grouping uses
   * the class's equality; `null` for a polymorphic input type (`anyarray`, `anyenum`), which is
   * no cast and whose default class is the place's own type's.
   */
  inputType: string | null;
  /**
   * The collation, qualified and quoted (`pg_catalog."default"`, `public.ci`); `null` for a place
   * whose type has none.
   */
  collation: string | null;
}

/** A question about duplicates the target can answer, with each key column as it is grouped. */
export interface GroupedQuestion extends DuplicateQuestion {
  /** The key's columns in key order, as the count groups them. */
  grouped: GroupedKey[];
  /**
   * Whether the key covers the table's own rows only (as of 2026-12-11): the table is a plain one
   * (`relkind` `r`), and a unique key on it never covers the rows of the tables that inherit from
   * it, so the scan and the query to copy read `FROM ONLY` the table. `false` for a partitioned
   * table, whose key covers every partition, so they read through the table.
   */
  ownRowsOnly: boolean;
}

/**
 * A question ready to be counted (as of 2026-12-11): a question of NULLs or of every row as it is
 * made, one about what a drop loses once the catalog has said how its table is read (as of
 * 2026-12-12), one about duplicates once the target has said how its keys are grouped, one about
 * a check once the catalog has said how its table is read (as of 2026-12-12), or one about a
 * foreign key once it has said how its tables are read and under which collations its columns are
 * compared (as of 2026-12-12); a question about a narrower type (as of 2026-12-20) is a question
 * of a table as it is made.
 */
export type ReadyQuestion =
  ScanQuestion | GroupedQuestion | ReadyCheckQuestion | ReadyForeignKeyQuestion;
