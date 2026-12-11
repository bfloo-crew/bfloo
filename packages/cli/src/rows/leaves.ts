// The local tables a count reads when a table has a foreign partition or inheritance child, and what
// the role may read of each, asked once after the rights, in one query on the catalog (as of
// 2026-12-11): a foreign table's rows live on another server, which a count never reaches, so such
// a table is counted over itself and its local descendants, one read each. The SQL is built apart
// from the run

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import type { Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import { escapedLiteral } from '../lib/sql-names.ts';
import { ANSWER_NOT_UNDERSTOOD, type Unanswered } from './not-counted.ts';
import { withheldOf } from './rights.ts';
import type { AllQuestion, NullQuestion } from './types.ts';

/**
 * One local table that a question about a table with a foreign descendant reads, and what is known
 * of it.
 */
export interface Leaf {
  /** The table, by the schema and name the target has. */
  table: TableName;
  /**
   * Why the role may not read it, as `withheldOf` says: `no_read_right` for a right it
   * lacks (the column, or the schema), `row_security` for rows it is shown only some of; `null`
   * when it may read it and sees every row.
   */
  withheld: 'no_read_right' | 'row_security' | null;
  /**
   * The rows the table is estimated to hold (`pg_class.reltuples`), which the reads are ordered
   * by; `null` when the server has no estimate.
   */
  tuples: number | null;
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
 * 2026-12-11). One row for each leaf of each question, ordered by the question's finding and then the leaf's schema and name, with these
 * columns:
 *
 * | Column           | Holds                                                                   |
 * | ---------------- | ----------------------------------------------------------------------- |
 * | `finding`        | The question's finding                                                  |
 * | `leaf_namespace` | The leaf's schema                                                       |
 * | `leaf_name`      | The leaf's name                                                         |
 * | `can_use_schema` | Whether the role may use the leaf's schema                              |
 * | `can_read`       | Whether the role may read the column, or any column for a count of rows |
 * | `row_security`   | Whether row security applies to the role (`row_security_active`)        |
 * | `tuples`         | `pg_class.reltuples`, the estimate of rows; `-1` where there is none    |
 *
 * The rights are those the count's own statement needs, as `rightsSql` asks them.
 *
 * @param questions - What is asked, at least one: questions of NULLs or of every row whose table has
 * a foreign descendant.
 * @returns The statement, without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function leavesSql(questions: readonly (NullQuestion | AllQuestion)[]): string {
  // 1. The questions as a list of values: the finding, then the schema, the table and the column
  // (none for a question of every row) as literals
  if (questions.length === 0) {
    throw new Error('leavesSql needs at least one question to ask the catalog about.');
  }
  const asked = questions.map(({ finding, table, column }) => {
    const named = column === null ? 'NULL::text' : escapedLiteral(column);
    return `(${finding}, ${escapedLiteral(table.namespace)}, ${escapedLiteral(table.name)}, ${named})`;
  });

  // 2. Each question's tree of tables, then its leaves with their rights and sizes
  return `WITH RECURSIVE asked (finding, namespace, name, column_name) AS (
  VALUES ${asked.join(', ')}
), tree (finding, oid, column_name) AS (
  SELECT asked.finding, c.oid, asked.column_name
  FROM asked
  JOIN pg_namespace n ON n.nspname = asked.namespace
  JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = asked.name AND c.relkind IN ('r', 'p')
  UNION
  SELECT tree.finding, i.inhrelid, tree.column_name
  FROM tree
  JOIN pg_inherits i ON i.inhparent = tree.oid
  WHERE NOT i.inhdetachpending
)
SELECT
  tree.finding,
  ln.nspname AS leaf_namespace,
  l.relname AS leaf_name,
  has_schema_privilege(ln.oid, 'USAGE') AS can_use_schema,
  CASE WHEN tree.column_name IS NULL
    THEN has_any_column_privilege(l.oid, 'SELECT')
    ELSE has_column_privilege(l.oid, a.attnum, 'SELECT')
  END AS can_read,
  row_security_active(l.oid) AS row_security,
  l.reltuples::float8 AS tuples
FROM tree
JOIN pg_class l ON l.oid = tree.oid AND l.relkind = 'r'
JOIN pg_namespace ln ON ln.oid = l.relnamespace
LEFT JOIN pg_attribute a
  ON a.attrelid = l.oid AND a.attname = tree.column_name AND a.attnum > 0 AND NOT a.attisdropped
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
    tuples
  } = row;
  if (typeof finding !== 'number' || typeof namespace !== 'string' || typeof name !== 'string') {
    return undefined;
  }
  if (typeof canUseSchema !== 'boolean' || typeof canRead !== 'boolean') return undefined;
  if (typeof rowSecurity !== 'boolean' || typeof tuples !== 'number') return undefined;

  // 2. What withholds a read of it, by the rule the table itself is judged by
  const withheld = withheldOf({ canUseSchema, canRead, rowSecurity });
  return {
    finding,
    leaf: { table: { namespace, name }, withheld, tuples: tuples < 0 ? null : tuples }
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
  questions: readonly (NullQuestion | AllQuestion)[],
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
  questions: readonly (NullQuestion | AllQuestion)[],
  limits: ReadLimits
): Promise<{ leaves: Map<number, Leaves> } | { unanswered: Unanswered }> {
  const answer = await session.read(leavesSql(questions), limits);
  return 'rows' in answer ? { leaves: leavesOf(questions, answer.rows) } : { unanswered: answer };
}
