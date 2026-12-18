// The columns of the target that hold an enum type whose label the change removes, and what the
// role may read of each, asked once just before the scans, in one query on the catalog (as of
// 2026-12-18): the columns of plain tables (partitions included) of the type, of arrays of it and
// of domains over either, at any depth, and the columns that hold it inside a range, a multirange
// or a composite type, which the count does not read. The SQL is built apart from the run

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import type { Words } from '@bfloo/words';

import { escapedLiteral } from '../lib/sql-names.ts';
import { PIN_SEARCH_PATH } from './constants.ts';
import type { Unanswered } from './not-counted.ts';
import type { LabelQuestion, TargetLabelColumn } from './types.ts';

/**
 * The words of an answer about the columns of an enum type that cannot be read: too few rows, or a
 * row that is not what the query gives.
 */
export const LABEL_COLUMNS_NOT_UNDERSTOOD: Words = [
  `the server's answer to which columns use the type was not understood`
];

/**
 * What the catalog says of the columns of one question's type: the columns, which may be none, or
 * that the answer was not understood. Told by `found`.
 */
export type LabelColumns =
  | {
      /** The answer was understood. */
      found: 'columns';
      /** Whether the target has the type at all: `false` for a type the catalog does not find. */
      typeFound: boolean;
      /** The columns that hold the type, in the query's order; none when no column does. */
      columns: TargetLabelColumn[];
    }
  | {
      /** The columns cannot be known. */
      found: 'failed';
      /** What is wrong, in words for the text, never the record. */
      problem: Words;
    };

/**
 * Writes the one query that tells which columns of the target hold each question's enum type, and
 * what the role may read of each (as of 2026-12-18). It asks the catalog and nothing else, so it
 * takes no lock on a table; the search path is pinned to `pg_catalog, pg_temp` for its transaction
 * (`PIN_SEARCH_PATH`) and every name in it is written with its schema, and each name it is given as
 * an escape string literal, no other value being in it.
 *
 * It finds the type by its schema and name (`typtype` `e`) and walks the types that hold it: a
 * domain over a type that holds it, an array of one, a range or a multirange over one, and a
 * composite type with an attribute of one (a table's row type too, as the head's snapshot walks it),
 * at any depth, each with how it holds the type (`plain` through arrays and domains alone; else the outermost of `range`,
 * `multirange`, `composite`). Then the columns of those types, `attnum > 0` and not dropped, of
 * `relkind` `r` tables that are not temporary: a partition is such a table, a partitioned table
 * (`p`) stores nothing, a foreign table (`f`) is never read, and a view, a materialized view and a
 * composite type are no table. One row for each such column of each question, ordered by the
 * question's finding and then the column's schema, table and name, and one row of NULLs for a
 * question none of whose type's columns is found, with these columns:
 *
 * | Column            | Holds                                                                         |
 * | ----------------- | ----------------------------------------------------------------------------- |
 * | `finding`         | The question's finding                                                        |
 * | `type_found`      | Whether the target has the enum type                                          |
 * | `table_namespace` | The column's table's schema; `NULL` for a question with no column             |
 * | `table_name`      | The column's table                                                            |
 * | `column_name`     | The column                                                                    |
 * | `kind`            | `plain`, `range`, `multirange` or `composite`: how the column holds the type  |
 * | `is_array`        | Whether the column is an array, a domain over one or an array of a domain     |
 * | `root_namespace`  | The schema of the partition tree's root, the table's own when no partition    |
 * | `root_name`       | The root table (`pg_partition_root`), the table itself when it is no partition |
 * | `is_partition`    | Whether the table is a partition                                              |
 * | `detach_pending`  | Whether its detach, or that of a partition above it, is pending               |
 * | `can_use_schema`  | Whether the role may use the table's schema                                   |
 * | `can_read`        | Whether the role may read the column                                          |
 * | `row_security`    | Whether row security applies to the role (`row_security_active`)              |
 * | `tuples`          | `pg_class.reltuples`, the estimate of rows; `-1` where there is none          |
 *
 * @param questions - What is asked, at least one.
 * @returns The statements, the last without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function labelColumnsSql(questions: readonly LabelQuestion[]): string {
  // 1. No question is a bug of the caller, which has nothing to ask
  if (questions.length === 0) {
    throw new Error('labelColumnsSql needs at least one question to ask the catalog about.');
  }

  // 2. The types asked about as a list of values: the finding, then the schema and the name as
  // literals
  const asked = questions.map(({ finding, enumType }) => {
    return `(${finding}, ${escapedLiteral(enumType.namespace)}, ${escapedLiteral(enumType.name)})`;
  });

  // 3. The types that hold each enum type, by how they hold it (a single reference to the walk in
  // its recursive term, as PostgreSQL allows), then each column of one in a plain table: whether it
  // is read as an array, the root of its partition tree, whether its detach is pending, and what the
  // role may read of it
  return `${PIN_SEARCH_PATH}
WITH RECURSIVE asked (finding, namespace, name) AS (
  VALUES ${asked.join(', ')}
), roots (finding, oid) AS (
  SELECT asked.finding, t.oid
  FROM asked
  JOIN pg_catalog.pg_namespace n ON n.nspname = asked.namespace
  JOIN pg_catalog.pg_type t ON t.typnamespace = n.oid AND t.typname = asked.name AND t.typtype = 'e'
), reach (finding, oid, kind) AS (
  SELECT finding, oid, 'plain'::pg_catalog.text FROM roots
  UNION
  SELECT r.finding, x.oid, x.kind
  FROM reach r
  CROSS JOIN LATERAL (
    SELECT t.oid, r.kind
    FROM pg_catalog.pg_type t
    WHERE (t.typtype = 'd' AND t.typbasetype = r.oid) OR (t.typcategory = 'A' AND t.typelem = r.oid)
    UNION ALL
    SELECT g.rngtypid, 'range'::pg_catalog.text
    FROM pg_catalog.pg_range g WHERE g.rngsubtype = r.oid
    UNION ALL
    SELECT g.rngmultitypid, 'multirange'::pg_catalog.text
    FROM pg_catalog.pg_range g WHERE g.rngsubtype = r.oid
    UNION ALL
    SELECT t.oid, 'composite'::pg_catalog.text
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_type t ON t.typrelid = a.attrelid AND t.typtype = 'c'
    WHERE a.atttypid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
  ) x
), cols AS (
  SELECT
    r.finding, n.nspname AS table_namespace, c.relname AS table_name, a.attname AS column_name,
    r.kind,
    (
      WITH RECURSIVE chain (oid) AS (
        SELECT a.atttypid
        UNION ALL
        SELECT t.typbasetype FROM chain JOIN pg_catalog.pg_type t ON t.oid = chain.oid AND t.typtype = 'd'
      )
      SELECT COALESCE(bool_or(t.typcategory = 'A'), false)
      FROM chain JOIN pg_catalog.pg_type t ON t.oid = chain.oid
    ) AS is_array,
    rn.nspname AS root_namespace, rc.relname AS root_name,
    c.relispartition AS is_partition,
    (
      WITH RECURSIVE up (oid, pending) AS (
        SELECT c.oid, false
        UNION
        SELECT i.inhparent, up.pending OR i.inhdetachpending
        FROM up JOIN pg_catalog.pg_inherits i ON i.inhrelid = up.oid
      )
      SELECT COALESCE(bool_or(pending), false) FROM up
    ) AS detach_pending,
    pg_catalog.has_schema_privilege(n.oid, 'USAGE') AS can_use_schema,
    pg_catalog.has_column_privilege(c.oid, a.attnum, 'SELECT') AS can_read,
    pg_catalog.row_security_active(c.oid) AS row_security,
    c.reltuples::pg_catalog.float8 AS tuples
  FROM reach r
  JOIN pg_catalog.pg_attribute a ON a.atttypid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid AND c.relkind = 'r' AND c.relpersistence <> 't'
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_class rc
    ON rc.oid = CASE
      WHEN c.relispartition THEN pg_catalog.pg_partition_root(c.oid)::pg_catalog.oid
      ELSE c.oid
    END
  JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace
)
SELECT
  asked.finding,
  EXISTS (SELECT 1 FROM roots WHERE roots.finding = asked.finding) AS type_found,
  cols.table_namespace, cols.table_name, cols.column_name, cols.kind, cols.is_array,
  cols.root_namespace, cols.root_name, cols.is_partition, cols.detach_pending,
  cols.can_use_schema, cols.can_read, cols.row_security, cols.tuples
FROM asked
LEFT JOIN cols ON cols.finding = asked.finding
ORDER BY asked.finding, cols.table_namespace, cols.table_name, cols.column_name`;
}

// A row of the query read as its types, with the finding it is for and whether the type is found,
// and the column when it holds one; undefined when the row is not one: a field of another type
// than the query gives
function columnOf(
  row: Record<string, unknown>
): { finding: number; typeFound: boolean; column: TargetLabelColumn | null } | undefined {
  // 1. The finding and whether the type is there; a row with no column says nothing more
  const { finding, type_found: typeFound, table_namespace: namespace } = row;
  if (typeof finding !== 'number' || typeof typeFound !== 'boolean') return undefined;
  if (namespace === null) return { finding, typeFound, column: null };

  // 2. Every field of a column as the type the query gives it
  const {
    table_name: name,
    column_name: column,
    kind,
    is_array: array,
    root_namespace: rootNamespace,
    root_name: rootName,
    is_partition: partition,
    detach_pending: pending,
    can_use_schema: canUseSchema,
    can_read: canRead,
    row_security: rowSecurity,
    tuples
  } = row;
  if (typeof namespace !== 'string' || typeof name !== 'string' || typeof column !== 'string') {
    return undefined;
  }
  if (kind !== 'plain' && kind !== 'range' && kind !== 'multirange' && kind !== 'composite') {
    return undefined;
  }
  if (typeof rootNamespace !== 'string' || typeof rootName !== 'string') return undefined;
  if (typeof array !== 'boolean' || typeof partition !== 'boolean') return undefined;
  if (typeof pending !== 'boolean' || typeof canUseSchema !== 'boolean') return undefined;
  if (typeof canRead !== 'boolean' || typeof rowSecurity !== 'boolean') return undefined;
  if (typeof tuples !== 'number') return undefined;
  return {
    finding,
    typeFound,
    column: {
      table: { namespace, name },
      column,
      kind,
      array,
      root: { namespace: rootNamespace, name: rootName },
      partition,
      pending,
      readable: canUseSchema && canRead,
      rowSecurity,
      // `-1` is the server's own "never analyzed"
      tuples: tuples < 0 ? null : tuples
    }
  };
}

/**
 * Reads what the catalog answered (`labelColumnsSql`) as the columns of each question's type.
 *
 * A question none of whose rows hold a column has none: the type has no column in a plain table. A
 * row that is not what the query gives cannot be told from a column that was left out, which would
 * make a count too small, so the answer is not understood for every question (`failed`).
 *
 * @param questions - What was asked.
 * @param rows - The rows the query gave, as `pg` parses them, in the query's order.
 * @returns The columns of each question, by its finding, in the query's order.
 */
export function labelColumnsOf(
  questions: readonly LabelQuestion[],
  rows: readonly Record<string, unknown>[]
): Map<number, LabelColumns> {
  // 1. Each row as its types; one that is not understood leaves nothing known of any question
  const read = rows.map(columnOf);
  if (read.some((one) => one === undefined)) {
    const failed: LabelColumns = { found: 'failed', problem: LABEL_COLUMNS_NOT_UNDERSTOOD };
    return new Map(questions.map(({ finding }) => [finding, failed]));
  }

  // 2. The columns of each question, in the order they came
  return new Map(
    questions.map(({ finding }) => {
      const own = read.filter((one) => one?.finding === finding);
      const columns = own.flatMap((one) =>
        one?.column === null || one === undefined ? [] : [one.column]
      );
      const answer: LabelColumns = {
        found: 'columns',
        typeFound: own.some((one) => one?.typeFound === true),
        columns
      };
      return [finding, answer];
    })
  );
}

/**
 * Asks the target for the columns of the questions' enum types, in one watched read of the
 * session's reading connection ({@link WatchedSession.read}): a read of the catalog, which holds no
 * lock on a table.
 *
 * @param session - The session the counts run in.
 * @param questions - What is asked, at least one.
 * @param limits - How long the read may take.
 * @returns The columns of each question (`labelColumnsOf`); or the read that gave no rows, which the
 * caller turns into the reason every question has.
 */
export async function readLabelColumns(
  session: WatchedSession,
  questions: readonly LabelQuestion[],
  limits: ReadLimits
): Promise<{ columns: Map<number, LabelColumns> } | { unanswered: Unanswered }> {
  const answer = await session.read(labelColumnsSql(questions), limits);
  return 'rows' in answer
    ? { columns: labelColumnsOf(questions, answer.rows) }
    : { unanswered: answer };
}
