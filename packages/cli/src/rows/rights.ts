// What the role the gate connects as may read of the tables the questions name, asked once before
// any count, in one query on the catalog, a row for each column a question reads (as of
// 2026-12-11): a table or column the target lacks, a right the role lacks, row security that would
// show the role only some rows, the size of each table for the order the counts run in, and what
// kind of table it is and whether a foreign table is among its partitions or children, which no
// count reads (as of 2026-12-11), and whether it has children at all, which decides whether a read
// of its own rows is the read of the table (as of 2026-12-12). The SQL is built apart from the run
// (as of 2026-12-10)

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import { escapedLiteral } from '../lib/sql-names.ts';
import { ANSWER_NOT_UNDERSTOOD, type Unanswered } from './not-counted.ts';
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
      /**
       * What the table is (`pg_class.relkind`, as of 2026-12-11): `r` for a plain table, which may
       * have inheritance children, `p` for a partitioned one, which holds no row of its own.
       */
      relkind: 'r' | 'p';
      /**
       * Whether a foreign table is among the table's partitions or inheritance children, at any
       * depth (as of 2026-12-11): a count of its rows never reads that table.
       */
      foreignBelow: boolean;
      /**
       * Whether the table has any partition or inheritance child, one whose detach is pending
       * included (as of 2026-12-12): a plain table without one reads the same through itself as
       * `FROM ONLY` itself.
       */
      hasChildren: boolean;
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

/**
 * The columns a question reads, each one row of the rights query, in order: its column for a count
 * of NULLs or of the rows that hold a value (as of 2026-12-12), none (`null`) for a count of every
 * row (a dropped table's included), and for a count of duplicates (as of
 * 2026-12-11) the key's own columns, then every other column its expressions and its condition
 * read, each once; `[null]` for a key that reads none (an expression of constants), as the scan's
 * `count(*)` asks for any one. A count of the rows that break a check (as of 2026-12-12) reads the
 * columns its expression reads, `[null]` for a check that reads none (`CHECK (true)`).
 *
 * @param question - What is asked.
 * @returns The columns by the names the target has; `[null]` for a question that names none.
 */
export function columnsRead(question: RowQuestion): (string | null)[] {
  if (question.counted === 'failing_check') {
    return question.reads.length === 0 ? [null] : question.reads;
  }
  if (question.counted !== 'duplicate') return [question.column];
  const own = question.columns.flatMap(({ source }) =>
    source.kind === 'column' ? [source.column] : []
  );
  const columns = [...new Set([...own, ...question.reads])];
  return columns.length === 0 ? [null] : columns;
}

/**
 * Writes the one query that tells what the role may read of everything the questions name. It
 * asks the catalog and nothing else: no table of the target is read, so it takes no lock on one.
 * The tables and columns are found by their names in `pg_class` and `pg_attribute`, not by
 * `to_regclass` or by name in the privilege functions, which fail the whole query for a schema the
 * role may not use or a column that is not there, where this answers each question apart. Each
 * name is written as an escape string literal, and no other value is in the query.
 *
 * One row for each column a question reads (`columnsRead`: one for a count of NULLs or of every
 * row, one per column the key, its expressions and its condition read for a count of duplicates,
 * as of 2026-12-11), ordered by the question's
 * finding and then the column's place, with these columns:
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
 * | `relkind`        | `pg_class.relkind` of the table: `r` or `p`; none where it is not found     |
 * | `foreign_below`  | Whether a foreign table is among its partitions or children, at any depth   |
 * | `has_children`   | Whether it has any partition or inheritance child (as of 2026-12-12)        |
 *
 * `foreign_below` walks `pg_inherits` down from the table (a recursive query that ends at a table
 * with no child) and is true when any table it reaches has `relkind` `f`, as of 2026-12-11. A
 * partition whose `DETACH PARTITION ... CONCURRENTLY` is pending (`inhdetachpending`) is left out
 * of the walk, as PostgreSQL leaves it out of the statements it runs on the table (as of
 * 2026-12-11). `has_children` looks at `pg_inherits` for any child of the table, a pending detach
 * included, which a drop of the table takes with it (as of 2026-12-12). All come from the catalog
 * alone, so the query still reads no table.
 *
 * The right to read is the right the count's own statement needs: `SELECT` on the table or on the
 * column for a count of NULLs or of values, on each column the key, its expressions and its
 * condition read for a count of duplicates, on each column a check's expression reads for a count
 * of the rows that break it (as of 2026-12-12), and `SELECT` on the table or on any one column for
 * a count of every row (`count(*)` names no column, and PostgreSQL asks for any), so a role granted
 * one column may count over it.
 *
 * @param questions - What is asked, at least one, none of them `unasked`.
 * @returns The statement, without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function rightsSql(questions: readonly RowQuestion[]): string {
  // 1. The columns the questions read as a list of values: the finding, the column's place, then
  // the schema, the table and the column (none for a question of every row) as literals
  if (questions.length === 0) {
    throw new Error('rightsSql needs at least one question to ask the catalog about.');
  }
  const asked = questions.flatMap((question) =>
    columnsRead(question).map((column, place) => {
      const { finding, table } = question;
      const named = column === null ? 'NULL::text' : escapedLiteral(column);
      return `(${finding}, ${place}, ${escapedLiteral(table.namespace)}, ${escapedLiteral(table.name)}, ${named})`;
    })
  );

  // 2. Each column's table, column, rights and size, found by name, so a name the target lacks
  // gives a row with nothing found rather than an error
  return `WITH asked (finding, place, namespace, name, column_name) AS (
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
  c.reltuples::float8 AS tuples,
  c.relkind::text AS relkind,
  EXISTS (
    WITH RECURSIVE below (oid) AS (
      SELECT c.oid
      UNION
      SELECT i.inhrelid FROM pg_inherits i JOIN below ON i.inhparent = below.oid
      WHERE NOT i.inhdetachpending
    )
    SELECT 1 FROM below JOIN pg_class d ON d.oid = below.oid WHERE d.relkind = 'f'
  ) AS foreign_below,
  EXISTS (SELECT 1 FROM pg_inherits i WHERE i.inhparent = c.oid) AS has_children
FROM asked
LEFT JOIN pg_namespace n ON n.nspname = asked.namespace
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = asked.name AND c.relkind IN ('r', 'p')
LEFT JOIN pg_attribute a
  ON a.attrelid = c.oid AND a.attname = asked.column_name AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY asked.finding, asked.place`;
}

// What one row of the rights query says, once it is read as the types it should have
interface Answered {
  tableFound: boolean;
  columnFound: boolean;
  canUseSchema: boolean;
  canRead: boolean;
  rowSecurity: boolean;
  tuples: number | null;
  relkind: 'r' | 'p';
  foreignBelow: boolean;
  hasChildren: boolean;
}

// A row of the query read as its types, or undefined when it is not one: a finding that is no whole
// number, a flag that is no boolean, or, for a table that is there, a right, an estimate, a kind of
// table, a foreign descendant or a child that is not what the query gives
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
        tuples: null,
        relkind: 'r',
        foreignBelow: false,
        hasChildren: false
      }
    };
  }

  // 3. A column that is not there has no right to read either, and the table's are read as given
  const {
    can_use_schema: canUseSchema,
    can_read: canRead,
    row_security: rowSecurity,
    tuples,
    relkind,
    foreign_below: foreignBelow,
    has_children: hasChildren
  } = row;
  if (typeof canUseSchema !== 'boolean' || typeof rowSecurity !== 'boolean') return undefined;
  if (typeof tuples !== 'number' || typeof foreignBelow !== 'boolean') return undefined;
  if (typeof hasChildren !== 'boolean') return undefined;
  if (relkind !== 'r' && relkind !== 'p') return undefined;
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
      tuples: tuples < 0 ? null : tuples,
      relkind,
      foreignBelow,
      hasChildren
    }
  };
}

/**
 * Says whether the role's rights and row security withhold a read of a table (as of 2026-12-11),
 * the one rule for the table a question names (`rightOf`) and for each leaf of one counted leaf by
 * leaf (`leafOf` of `leaves.ts`): a right the role lacks comes first, as with no right no row is
 * read at all, then row security, which shows the role only some of the rows.
 *
 * @param facts - What the catalog says of the role and the table.
 * @param facts.canUseSchema - Whether the role may use the table's schema.
 * @param facts.canRead - Whether the role may read the column the question reads, or any column
 * for a question of every row.
 * @param facts.rowSecurity - Whether row security applies to the role.
 * @returns `no_read_right` when a right is lacking, else `row_security` when row security applies,
 * else `null`: the role may read every row.
 */
export function withheldOf(facts: {
  canUseSchema: boolean;
  canRead: boolean;
  rowSecurity: boolean;
}): 'no_read_right' | 'row_security' | null {
  if (!facts.canUseSchema || !facts.canRead) return 'no_read_right';
  return facts.rowSecurity ? 'row_security' : null;
}

// The table a question names, as a person reads it: `schema.table`
function tableOf({ table }: RowQuestion): string {
  return `${table.namespace}.${table.name}`;
}

// What one question's answer comes to, from the rows of the columns it reads, in order: the target
// lacks the table or a column, the role may not read one, row security would show it only some
// rows, or it may be counted
function rightOf(question: RowQuestion, answered: readonly Answered[] | undefined): Right {
  // 1. No answer, or not one row for each column the question reads
  const columns = columnsRead(question);
  const [first] = answered ?? [];
  if (answered?.length !== columns.length || first === undefined) {
    return { found: 'failed', problem: ANSWER_NOT_UNDERSTOOD };
  }

  // 2. What the target lacks, said by the names the question has: the table, then the first
  // column it lacks
  if (answered.some(({ tableFound }) => !tableFound)) {
    return { found: 'failed', problem: say`${asName(tableOf(question))} is not in the database` };
  }
  const missing = columns.find((column, at) => column !== null && !answered[at]?.columnFound);
  if (missing !== undefined && missing !== null) {
    return {
      found: 'failed',
      problem: say`${asName(tableOf(question))} has no column ${asName(missing)}`
    };
  }

  // 3. A right the role lacks on any column, which comes before row security, and row security
  // that shows the role only some rows (a count would be smaller than the table, and no number is
  // better than that one): the one rule `withheldOf` says
  const withheld = answered.map(withheldOf);
  if (withheld.includes('no_read_right')) return { found: 'withheld', notCounted: 'no_read_right' };
  if (withheld.includes('row_security')) return { found: 'withheld', notCounted: 'row_security' };
  return {
    found: 'readable',
    tuples: first.tuples,
    relkind: first.relkind,
    foreignBelow: first.foreignBelow,
    hasChildren: first.hasChildren
  };
}

/**
 * Reads what the catalog answered (`rightsSql`) as what each question may be given.
 *
 * **Order of the checks,** the first that holds being the answer: the table is not there (`failed`,
 * in words), a column is not there (`failed`, naming the first), the role may not use the schema
 * or read every column the question reads (`withheld`, `no_read_right`), row security applies to
 * the role (`withheld`, `row_security`), and else the count may be made (`readable`, with the
 * table's kind, whether a foreign table is among its partitions or children and whether it has any
 * child). A question
 * without one row for each column it reads (`columnsRead`), or with a row that is not what the
 * query gives, is `failed` too.
 *
 * @param questions - What was asked.
 * @param rows - The rows the query gave, as `pg` parses them, in the query's order.
 * @returns What each question may be given, by its finding.
 */
export function rightsOf(
  questions: readonly RowQuestion[],
  rows: readonly Record<string, unknown>[]
): Map<number, Right> {
  // 1. Each row read as its types, by its finding, in the order of the question's columns; a row
  // that is not as the query gives is dropped, which leaves its question short of one
  const answers = new Map<number, Answered[]>();
  for (const row of rows) {
    const read = answeredOf(row);
    if (read !== undefined) {
      answers.set(read.finding, [...(answers.get(read.finding) ?? []), read.answered]);
    }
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
