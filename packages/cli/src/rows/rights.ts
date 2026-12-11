// What the role the gate connects as may read of the tables the questions name, asked once before
// any count, in one query on the catalog: a table or column the target lacks, a right the role
// lacks, row security that would show the role only some rows, and the size of each table for the
// order the counts run in. The SQL is built apart from the run (as of 2026-12-10)

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import type { Unanswered } from './not-counted.ts';
import type { RowQuestion } from './types.ts';

/**
 * What the catalog says of one question: whether the count can be made, and if not, why. Three
 * outcomes, told by `found`.
 *
 * | `found`      | Means                                                                      |
 * | ------------ | -------------------------------------------------------------------------- |
 * | `'readable'` | The role may read what the question counts, and sees every row of it       |
 * | `'withheld'` | The role may not read it, or row security would show it only some rows     |
 * | `'failed'`   | The target does not have the table or the column, or the answer was odd    |
 */
export type Right =
  | {
      /** The count can be made. */
      found: 'readable';
      /**
       * The rows the table is estimated to hold (`pg_class.reltuples`), which the counts are
       * ordered by; `null` when the server has no estimate (a table never analyzed).
       */
      tuples: number | null;
    }
  | {
      /** The count must not be made. */
      found: 'withheld';
      /**
       * Why: `no_read_right` for a right the role lacks, `row_security` for rows it is shown only
       * some of.
       */
      notCounted: 'no_read_right' | 'row_security';
    }
  | {
      /** The count cannot be made. */
      found: 'failed';
      /**
       * What is wrong, worded as the server's phrases are: words for the text, never the record.
       */
      problem: Words;
    };

// A name as a string literal the server reads the same whatever its `standard_conforming_strings`:
// an escape string (`E'…'`), each backslash and each single quote inside doubled. A plain literal
// would read a backslash in a name as an escape where that setting is off (as of 2026-12-10)
function escapedLiteral(text: string): string {
  return `E'${text.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;
}

/**
 * Writes the one query that tells what the role may read of everything the questions name. It
 * asks the catalog and nothing else: no table of the target is read, so it takes no lock on one.
 * The tables and columns are found by their names in `pg_class` and `pg_attribute`, not by
 * `to_regclass` or by name in the privilege functions, which fail the whole query for a schema the
 * role may not use or a column that is not there, where this answers each question apart. Each
 * name is written as an escape string literal, and no other value is in the query.
 *
 * One row for each question, ordered by its finding, with these columns:
 *
 * | Column           | Holds                                                                      |
 * | ---------------- | -------------------------------------------------------------------------- |
 * | `finding`        | The question's finding                                                     |
 * | `table_found`    | Whether the target has a table of that schema and name                     |
 * | `column_found`   | Whether it has the column; true for a question that names none             |
 * | `can_use_schema` | Whether the role may use the schema, without which nothing in it is read   |
 * | `can_read`       | Whether the role may read the column, or any column for a question of rows |
 * | `row_security`   | Whether row security applies to the role (`row_security_active`)            |
 * | `tuples`         | `pg_class.reltuples`, the estimate of rows; `-1` where there is none        |
 *
 * The right to read is the right the count's own statement needs: `SELECT` on the table or on the
 * column for a count of NULLs, and `SELECT` on the table or on any one column for a count of every
 * row (`count(*)` names no column, and PostgreSQL asks for any), so a role granted one column may
 * count over it.
 *
 * @param questions - What is asked, at least one.
 * @returns The statement, without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function rightsSql(questions: readonly RowQuestion[]): string {
  // 1. The questions as a list of values: the finding, then the schema, the table and the column
  // (none for a question of every row) as literals
  if (questions.length === 0) {
    throw new Error('rightsSql needs at least one question to ask the catalog about.');
  }
  const asked = questions.map(({ finding, table, column }) => {
    const named = column === null ? 'NULL::text' : escapedLiteral(column);
    return `(${finding}, ${escapedLiteral(table.namespace)}, ${escapedLiteral(table.name)}, ${named})`;
  });

  // 2. Each question's table, column, rights and size, found by name, so a name the target lacks
  // gives a row with nothing found rather than an error
  return `WITH asked (finding, namespace, name, column_name) AS (
  VALUES ${asked.join(', ')}
)
SELECT
  asked.finding,
  c.oid IS NOT NULL AS table_found,
  asked.column_name IS NULL OR a.attnum IS NOT NULL AS column_found,
  has_schema_privilege(n.oid, 'USAGE') AS can_use_schema,
  CASE WHEN asked.column_name IS NULL
    THEN has_any_column_privilege(c.oid, 'SELECT')
    ELSE has_column_privilege(c.oid, a.attnum, 'SELECT')
  END AS can_read,
  row_security_active(c.oid) AS row_security,
  c.reltuples::float8 AS tuples
FROM asked
LEFT JOIN pg_namespace n ON n.nspname = asked.namespace
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = asked.name AND c.relkind IN ('r', 'p')
LEFT JOIN pg_attribute a
  ON a.attrelid = c.oid AND a.attname = asked.column_name AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY asked.finding`;
}

// What one row of the rights query says, once it is read as the types it should have
interface Answered {
  tableFound: boolean;
  columnFound: boolean;
  canUseSchema: boolean;
  canRead: boolean;
  rowSecurity: boolean;
  tuples: number | null;
}

// A row of the query read as its types, or undefined when it is not one: a finding that is no whole
// number, a flag that is no boolean, or, for a table that is there, a right or an estimate that is
// not what the query gives
function answeredOf(
  row: Record<string, unknown>
): { finding: number; answered: Answered } | undefined {
  // 1. The finding, and whether the table and the column are there
  const { finding, table_found: tableFound, column_found: columnFound } = row;
  if (typeof finding !== 'number' || typeof tableFound !== 'boolean') return undefined;
  if (typeof columnFound !== 'boolean') return undefined;

  // 2. A table that is not there has no rights to read
  if (!tableFound) {
    return {
      finding,
      answered: {
        tableFound,
        columnFound,
        canUseSchema: false,
        canRead: false,
        rowSecurity: false,
        tuples: null
      }
    };
  }

  // 3. A column that is not there has no right to read either, and the table's are read as given
  const {
    can_use_schema: canUseSchema,
    can_read: canRead,
    row_security: rowSecurity,
    tuples
  } = row;
  if (typeof canUseSchema !== 'boolean' || typeof rowSecurity !== 'boolean') return undefined;
  if (typeof tuples !== 'number') return undefined;
  if (columnFound && typeof canRead !== 'boolean') return undefined;
  return {
    finding,
    answered: {
      tableFound,
      columnFound,
      canUseSchema,
      canRead: canRead === true,
      rowSecurity,
      // `-1` is the server's own "never analyzed"
      tuples: tuples < 0 ? null : tuples
    }
  };
}

// The table a question names, as a person reads it: `schema.table`
function tableOf({ table }: RowQuestion): string {
  return `${table.namespace}.${table.name}`;
}

// What one question's answer comes to: the target lacks the table or the column, the role may not
// read it, row security would show it only some rows, or it may be counted
function rightOf(question: RowQuestion, answered: Answered | undefined): Right {
  // 1. No answer, or one that is not as the query gives
  if (answered === undefined) {
    return {
      found: 'failed',
      problem: [`the server's answer to what the role may read was not understood`]
    };
  }

  // 2. What the target lacks, said by the names the question has
  if (!answered.tableFound) {
    return { found: 'failed', problem: say`${asName(tableOf(question))} is not in the database` };
  }
  if (!answered.columnFound && question.column !== null) {
    return {
      found: 'failed',
      problem: say`${asName(tableOf(question))} has no column ${asName(question.column)}`
    };
  }

  // 3. A right the role lacks, which comes before row security: with no right, no row is read at
  // all
  if (!answered.canUseSchema || !answered.canRead) {
    return { found: 'withheld', notCounted: 'no_read_right' };
  }

  // 4. Row security that shows the role only some rows: a count would be smaller than the table,
  // and no number is better than that one
  if (answered.rowSecurity) {
    return { found: 'withheld', notCounted: 'row_security' };
  }
  return { found: 'readable', tuples: answered.tuples };
}

/**
 * Reads what the catalog answered (`rightsSql`) as what each question may be given.
 *
 * **Order of the checks,** the first that holds being the answer: the table is not there (`failed`,
 * in words), the column is not there (`failed`), the role may not use the schema or read what the
 * question counts (`withheld`, `no_read_right`), row security applies to the role (`withheld`,
 * `row_security`), and else the count may be made (`readable`). A question with no row among the
 * rows, or whose row is not what the query gives, is `failed` too.
 *
 * @param questions - What was asked.
 * @param rows - The rows the query gave, as `pg` parses them.
 * @returns What each question may be given, by its finding.
 */
export function rightsOf(
  questions: readonly RowQuestion[],
  rows: readonly Record<string, unknown>[]
): Map<number, Right> {
  // 1. Each row read as its types, by its finding
  const answers = new Map<number, Answered>();
  for (const row of rows) {
    const read = answeredOf(row);
    if (read !== undefined) answers.set(read.finding, read.answered);
  }

  // 2. What each question comes to
  return new Map(
    questions.map((question) => [
      question.finding,
      rightOf(question, answers.get(question.finding))
    ])
  );
}

/**
 * Asks the target what the role may read of what the questions name, in one watched read of the
 * session's reading connection ({@link WatchedSession.read}): a read of the catalog, which holds no
 * lock on a table.
 *
 * @param session - The session the counts run in.
 * @param questions - What is asked, at least one.
 * @param limits - How long the read may take.
 * @returns What each question may be given (`rightsOf`); or the read that gave no rows, which the
 * caller turns into the reason every question has.
 */
export async function readRights(
  session: WatchedSession,
  questions: readonly RowQuestion[],
  limits: ReadLimits
): Promise<{ rights: Map<number, Right> } | { unanswered: Unanswered }> {
  const answer = await session.read(rightsSql(questions), limits);
  return 'rows' in answer ? { rights: rightsOf(questions, answer.rows) } : { unanswered: answer };
}
