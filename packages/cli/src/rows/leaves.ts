// The local tables a count reads when a table has a foreign partition or inheritance child, and what
// the role may read of each, asked once after the rights, in one query on the catalog (as of
// 2026-12-11): a foreign table's rows live on another server, which a count never reaches, so such
// a table is counted over itself and its local descendants, one read each. A partitioned table the
// change drops, or drops a column of, is counted over its local partitions too, less those the
// change detaches first, and with a partition whose detach is pending when the whole table goes
// (as of 2026-12-12). A check on such a table is counted the same way, a question reading several
// columns each of which the role must read in every leaf (as of 2026-12-12). The SQL is built apart
// from the run

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import type { Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import { escapedLiteral } from '../lib/sql-names.ts';
import { ANSWER_NOT_UNDERSTOOD, type Unanswered } from './not-counted.ts';
import { isDroppedTable, isDropQuestion } from './question-guards.ts';
import { columnsRead, withheldOf } from './rights.ts';
import type { LeafQuestion } from './types.ts';

/**
 * One local table that a question about a table with a foreign descendant, about a check on one,
 * or about what dropping a partitioned table loses, reads, and what is known of it.
 */
export interface Leaf {
  /** The table, by the schema and name the target has. */
  table: TableName;
  /**
   * Why the role may not read it, as `withheldOf` says: `no_read_right` for a right it
   * lacks (a column, or the schema), `row_security` for rows it is shown only some of; `null`
   * when it may read it and sees every row.
   */
  withheld: 'no_read_right' | 'row_security' | null;
  /**
   * The rows the table is estimated to hold (`pg_class.reltuples`), which the reads are ordered
   * by; `null` when the server has no estimate.
   */
  tuples: number | null;
  /**
   * Whether its detach is pending (`inhdetachpending`) on it or on a partition above it (as of
   * 2026-12-12): a read through the parent leaves it out, though a dropped table takes it, so no
   * query through the parent lists what the count of such a table holds. Only a question about a
   * dropped table has one (`leavesSql`).
   */
  pending: boolean;
}

/**
 * What the catalog says of the leaves of one question: the local tables to read, which may be none
 * (every partition or child is foreign), or that the answer was not understood. Told by `found`.
 */
export type Leaves =
  | {
      /** The leaves are known. */
      found: 'leaves';
      /** The local tables, by schema and name, in the query's order; none when all are foreign. */
      leaves: Leaf[];
    }
  | {
      /** The leaves cannot be known. */
      found: 'failed';
      /** What is wrong, in words for the text, never the record. */
      problem: Words;
    };

/**
 * Writes the one query that tells which local tables a count reads for each question about a table
 * that has a foreign descendant, and what the role may read of each (as of 2026-12-11). It asks the
 * catalog and nothing else, and every name is written as an escape string literal, no other value
 * being in it.
 *
 * It walks `pg_inherits` down from each question's table, partitions and inheritance children at any
 * depth, and keeps every table of the walk, the question's own included, whose `relkind` is `r`: a
 * partitioned table holds no row, and a foreign table is never read. A partition whose detach is
 * pending (`DETACH PARTITION ... CONCURRENTLY` cancelled half way, `inhdetachpending`) is left out
 * of the walk, as PostgreSQL leaves it out of the statements it runs on the table (as of
 * 2026-12-11), except for a question about a table the change drops (`DroppedTableQuestion`), for
 * which it is taken in, as `DROP TABLE` drops it with the table (run on PostgreSQL 15 to 18, as of
 * 2026-12-12). A question about what a drop loses also names the partitions the change detaches
 * first (`detached`): the walk does not enter them, so neither they nor what is below them is a
 * leaf, as the drop leaves them alone. One row for each leaf of each question, ordered by the
 * question's finding and then the leaf's schema and name, with these columns:
 *
 * | Column           | Holds                                                                   |
 * | ---------------- | ----------------------------------------------------------------------- |
 * | `finding`        | The question's finding                                                  |
 * | `leaf_namespace` | The leaf's schema                                                       |
 * | `leaf_name`      | The leaf's name                                                         |
 * | `can_use_schema` | Whether the role may use the leaf's schema                              |
 * | `can_read`       | Whether the role may read every column the question reads, or any column for none |
 * | `row_security`   | Whether row security applies to the role (`row_security_active`)        |
 * | `tuples`         | `pg_class.reltuples`, the estimate of rows; `-1` where there is none    |
 * | `detach_pending` | Whether its detach, or that of a partition above it, is pending         |
 *
 * The rights are those the count's own statement needs, as `rightsSql` asks them: every column the
 * question reads (`columnsRead`, as of 2026-12-12), or any one column for a question that reads
 * none. A leaf that lacks one of those columns has no answer (`can_read` is `NULL`), which
 * `leavesOf` does not understand.
 *
 * @param questions - What is asked, at least one: questions of NULLs or of every row whose table has
 * a foreign descendant, questions about what a drop loses of a partitioned table, and questions
 * about a check whose table has a foreign descendant.
 * @returns The statement, without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function leavesSql(questions: readonly LeafQuestion[]): string {
  // 1. The questions as a list of values: the finding, then the schema and the table as literals,
  // and whether the walk takes in a partition whose detach is pending: a table that is dropped
  // whole takes it with it
  if (questions.length === 0) {
    throw new Error('leavesSql needs at least one question to ask the catalog about.');
  }
  const asked = questions.map((question) => {
    const { finding, table } = question;
    const pending = isDroppedTable(question);
    return `(${finding}, ${escapedLiteral(table.namespace)}, ${escapedLiteral(table.name)}, ${pending})`;
  });

  // 2. The columns each question reads, as a list of values of their own; a row of NULLs when no
  // question reads one, which no question matches
  const reading = questions.flatMap((question) =>
    columnsRead(question).flatMap((column) =>
      column === null ? [] : [`(${question.finding}, ${escapedLiteral(column)})`]
    )
  );
  const columns = reading.length === 0 ? ['(NULL::int, NULL::text)'] : reading;

  // 3. The partitions each question's change detaches first, as a list of values of their own; a
  // row of NULLs when there are none, which no table matches
  const detaching = questions.flatMap((question) =>
    isDropQuestion(question)
      ? question.detached.map(
          ({ namespace, name }) =>
            `(${question.finding}, ${escapedLiteral(namespace)}, ${escapedLiteral(name)})`
        )
      : []
  );
  const detached = detaching.length === 0 ? ['(NULL::int, NULL::text, NULL::text)'] : detaching;

  // 4. Each question's tree of tables, which does not enter a partition detached first, then its
  // leaves with their rights and sizes: a leaf is readable when the role may read each column the
  // question reads, any one when it reads none
  return `WITH RECURSIVE asked (finding, namespace, name, with_pending) AS (
  VALUES ${asked.join(', ')}
), columns (finding, column_name) AS (
  VALUES ${columns.join(', ')}
), detached (finding, namespace, name) AS (
  VALUES ${detached.join(', ')}
), tree (finding, oid, with_pending, detach_pending) AS (
  SELECT asked.finding, c.oid, asked.with_pending, false
  FROM asked
  JOIN pg_namespace n ON n.nspname = asked.namespace
  JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = asked.name AND c.relkind IN ('r', 'p')
  UNION
  SELECT tree.finding, i.inhrelid, tree.with_pending,
    tree.detach_pending OR i.inhdetachpending
  FROM tree
  JOIN pg_inherits i ON i.inhparent = tree.oid
  WHERE (tree.with_pending OR NOT i.inhdetachpending)
    AND NOT EXISTS (
      SELECT 1
      FROM detached d
      JOIN pg_namespace dn ON dn.nspname = d.namespace
      JOIN pg_class dc ON dc.relnamespace = dn.oid AND dc.relname = d.name
      WHERE d.finding = tree.finding AND dc.oid = i.inhrelid
    )
)
SELECT
  tree.finding,
  ln.nspname AS leaf_namespace,
  l.relname AS leaf_name,
  has_schema_privilege(ln.oid, 'USAGE') AS can_use_schema,
  CASE WHEN NOT EXISTS (SELECT 1 FROM columns k WHERE k.finding = tree.finding)
    THEN has_any_column_privilege(l.oid, 'SELECT')
    ELSE (
      SELECT CASE WHEN bool_or(a.attnum IS NULL) THEN NULL
        ELSE bool_and(has_column_privilege(l.oid, a.attnum, 'SELECT')) END
      FROM columns k
      LEFT JOIN pg_attribute a
        ON a.attrelid = l.oid AND a.attname = k.column_name AND a.attnum > 0 AND NOT a.attisdropped
      WHERE k.finding = tree.finding
    )
  END AS can_read,
  row_security_active(l.oid) AS row_security,
  l.reltuples::float8 AS tuples,
  tree.detach_pending
FROM tree
JOIN pg_class l ON l.oid = tree.oid AND l.relkind = 'r'
JOIN pg_namespace ln ON ln.oid = l.relnamespace
ORDER BY tree.finding, ln.nspname, l.relname`;
}

// A row of the leaves' query read as its types, with the finding it is for, or undefined when it is
// not one: a field of another type than the query gives
function leafOf(row: Record<string, unknown>): { finding: number; leaf: Leaf } | undefined {
  // 1. Every field as the type the query gives it
  const {
    finding,
    leaf_namespace: namespace,
    leaf_name: name,
    can_use_schema: canUseSchema,
    can_read: canRead,
    row_security: rowSecurity,
    tuples,
    detach_pending: pending
  } = row;
  if (typeof finding !== 'number' || typeof namespace !== 'string' || typeof name !== 'string') {
    return undefined;
  }
  if (typeof canUseSchema !== 'boolean' || typeof canRead !== 'boolean') return undefined;
  if (typeof rowSecurity !== 'boolean' || typeof tuples !== 'number') return undefined;
  if (typeof pending !== 'boolean') return undefined;

  // 2. What withholds a read of it, by the rule the table itself is judged by
  const withheld = withheldOf({ canUseSchema, canRead, rowSecurity });
  return {
    finding,
    leaf: { table: { namespace, name }, withheld, tuples: tuples < 0 ? null : tuples, pending }
  };
}

/**
 * Reads what the catalog answered (`leavesSql`) as the leaves of each question.
 *
 * A question none of whose rows came back has no local leaf: every partition and child is foreign.
 * A row that is not what the query gives cannot be told from a leaf that was left out, which would
 * make a count too small, so the answer is not understood for every question (`failed`).
 *
 * @param questions - What was asked.
 * @param rows - The rows the query gave, as `pg` parses them, in the query's order.
 * @returns The leaves of each question, by its finding, in the query's order.
 */
export function leavesOf(
  questions: readonly LeafQuestion[],
  rows: readonly Record<string, unknown>[]
): Map<number, Leaves> {
  // 1. Each row as its types; one that is not understood leaves nothing known of any question
  const read = rows.map(leafOf);
  if (read.some((one) => one === undefined)) {
    const failed: Leaves = { found: 'failed', problem: ANSWER_NOT_UNDERSTOOD };
    return new Map(questions.map(({ finding }) => [finding, failed]));
  }

  // 2. The leaves of each question, in the order they came
  return new Map(
    questions.map(({ finding }) => [
      finding,
      {
        found: 'leaves',
        leaves: read.flatMap((one) => (one?.finding === finding ? [one.leaf] : []))
      }
    ])
  );
}

/**
 * Asks the target for the leaves of the questions, in one watched read of the session's reading
 * connection ({@link WatchedSession.read}): a read of the catalog, which holds no lock on a table.
 *
 * @param session - The session the counts run in.
 * @param questions - What is asked, at least one.
 * @param limits - How long the read may take.
 * @returns The leaves of each question (`leavesOf`); or the read that gave no rows, which the caller
 * turns into the reason every question has.
 */
export async function readLeaves(
  session: WatchedSession,
  questions: readonly LeafQuestion[],
  limits: ReadLimits
): Promise<{ leaves: Map<number, Leaves> } | { unanswered: Unanswered }> {
  const answer = await session.read(leavesSql(questions), limits);
  return 'rows' in answer ? { leaves: leavesOf(questions, answer.rows) } : { unanswered: answer };
}
