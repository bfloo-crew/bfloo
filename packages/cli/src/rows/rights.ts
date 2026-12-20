// What the role the gate connects as may read of the tables the questions name, asked once before
// any count, in one query on the catalog, a row for each column a question reads (as of
// 2026-12-11): a table or column the target lacks, a right the role lacks, row security that would
// show the role only some rows, the size of each table for the order the counts run in, and what
// kind of table it is and whether a foreign table is among its partitions or children, which no
// count reads (as of 2026-12-11), and whether it has children at all, which decides whether a read
// of its own rows is the read of the table (as of 2026-12-12). A foreign key reads the columns of
// two tables, its own and the one it points at, and the collation of each, which decides how they
// are compared (as of 2026-12-12). The SQL is built apart from the run (as of 2026-12-10)

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import { escapedLiteral } from '../lib/sql-names.ts';
import { ANSWER_NOT_UNDERSTOOD, type Unanswered } from './not-counted.ts';
import { nameOfTable } from './table-name.ts';
import type { TableQuestion } from './types.ts';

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
      /**
       * What the table a foreign key points at is (`relkind`, as of 2026-12-12): `r` for a plain
       * table, which the count reads `ONLY`, `p` for a partitioned one, which it reads through;
       * `null` for any question that points at no table, and for a foreign key to a table the
       * change adds.
       */
      referencedKind: 'r' | 'p' | null;
      /**
       * The collation of each place the question reads, in `placesRead`'s order (as of
       * 2026-12-12), as `quote_ident(schema).quote_ident(name)` (`pg_catalog."default"`); `null`
       * for a column of a type that has none. A foreign key compares its columns under the
       * referenced column's collation where the two differ.
       */
      collations: (string | null)[];
      /**
       * Whether the target's catalog has `pg_catalog.pg_input_is_valid(text, text)` (as of
       * 2026-12-20), the one way to test whether a text converts to a type without failing on it:
       * PostgreSQL 16 and later have it. Asked of the catalog, never worked out from a version.
       */
      hasInputCheck: boolean;
      /**
       * The target's major version (`15`), read from `server_version_num`, for the words of a
       * count that cannot be made without the function above; never decides anything.
       */
      major: number;
    }
  | {
      /** The count must not be made. */
      found: 'withheld';
      /**
       * Why: `no_read_right` for a right the role lacks, `row_security` for rows it is shown only
       * some of.
       */
      notCounted: 'no_read_right' | 'row_security';
      /**
       * Whether the right the role lacks, or the row security, is of the table a foreign key points
       * at (as of 2026-12-12), which the words then name; `false` for the question's own table.
       */
      referenced: boolean;
    }
  | {
      /**
       * A key column of a table the gate does not compare has another type on the target than the
       * replay's equality takes (as of 2026-12-12), so the count would compare other values than
       * the migration's own check does.
       */
      found: 'differs';
      /** The table, by the schema and name the target has. */
      table: TableName;
      /** The column, by the name the target has. */
      column: string;
      /** The column's type on the target, as the catalog prints it (`uuid`). */
      actual: string;
      /** The type the replay's equality takes there (`text`). */
      expected: string;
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
 * of NULLs, of the rows that hold a value (as of 2026-12-12) or of the rows a narrower type does
 * not fit (as of 2026-12-20), none (`null`) for a count of every
 * row (a dropped table's included), and for a count of duplicates (as of
 * 2026-12-11) the key's own columns, then every other column its expressions and its condition
 * read, each once; `[null]` for a key that reads none (an expression of constants), as the scan's
 * `count(*)` asks for any one. A count of the rows that break a check (as of 2026-12-12) reads the
 * columns its expression reads, `[null]` for a check that reads none (`CHECK (true)`). A count of
 * the rows a foreign key refuses reads the key's columns of its own table (as of 2026-12-12).
 *
 * @param question - What is asked.
 * @returns The columns of the question's own table, by the names the target has; `[null]` for a
 * question that names none.
 */
export function columnsRead(question: TableQuestion): (string | null)[] {
  if (question.counted === 'failing_check') {
    return question.reads.length === 0 ? [null] : question.reads;
  }
  if (question.counted === 'orphan') return question.columns;
  if (question.counted !== 'duplicate') return [question.column];
  const own = question.columns.flatMap(({ source }) =>
    source.kind === 'column' ? [source.column] : []
  );
  const columns = [...new Set([...own, ...question.reads])];
  return columns.length === 0 ? [null] : columns;
}

/** One column a question reads, or one table when it reads no column in particular. */
export interface ReadPlace {
  /** The table, by the schema and name the target has. */
  table: TableName;
  /** The column, by the name the target has; `null` for any one column of the table. */
  column: string | null;
  /** Whether the table is the one a foreign key points at, not the question's own. */
  referenced: boolean;
  /**
   * The type the column must have on the target (as of 2026-12-12), as the head's snapshot printed
   * the equality's input there: set for a referenced column of a table the gate does not compare
   * (`ForeignKeyTarget.compared`), whose type the snapshots do not hold, so the target's is held
   * against it; `null` for any other place and for a pseudo-type, which holds no type to match.
   */
  type: string | null;
}

/**
 * The places a question reads, each one row of the rights query (as of 2026-12-12): the columns of
 * its own table (`columnsRead`), then, for a foreign key to a table the target has, the referenced
 * columns of that table, which the role must read too and whose row security must not hide a row.
 *
 * @param question - What is asked.
 * @returns The places, own columns first, in the order of the question's columns.
 */
export function placesRead(question: TableQuestion): ReadPlace[] {
  // 1. The columns of the question's own table
  const own = columnsRead(question).map((column) => ({
    table: question.table,
    column,
    referenced: false,
    type: null
  }));

  // 2. A foreign key reads the referenced columns of the table it points at, unless the change
  // adds that table; a table the gate does not compare has each column's type held against the
  // equality's
  if (question.counted !== 'orphan') return own;
  const { referenced } = question;
  if (referenced.added) return own;
  return [
    ...own,
    ...referenced.equalities.map(({ column, referencedType }) => ({
      table: referenced.table,
      column,
      referenced: true,
      type: referenced.compared ? null : referencedType
    }))
  ];
}

/**
 * Writes the one query that tells what the role may read of everything the questions name. It
 * asks the catalog and nothing else: no table of the target is read, so it takes no lock on one.
 * The tables and columns are found by their names in `pg_class` and `pg_attribute`, not by
 * `to_regclass` or by name in the privilege functions, which fail the whole query for a schema the
 * role may not use or a column that is not there, where this answers each question apart. Each
 * name is written as an escape string literal, and no other value is in the query.
 *
 * One row for each place a question reads (`placesRead`: one for a count of NULLs or of every
 * row, one per column the key, its expressions and its condition read for a count of duplicates,
 * as of 2026-12-11, and for a foreign key one per column of its own table and one per referenced
 * column of the table it points at, as of 2026-12-12), ordered by the question's
 * finding and then the place's order, with these columns:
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
 * | `collation`      | The column's collation, `quote_ident(schema).quote_ident(name)`; none for a column of a type without one, or one the target lacks (as of 2026-12-12) |
 * | `column_type`    | The column's type with a domain read as its base type and `format_type`'s own writing, none for a column the target lacks (as of 2026-12-12) |
 * | `type_same`      | Whether the column has the type the place says it must (`ReadPlace.type`); true for a place that says none (as of 2026-12-12) |
 * | `has_input_check` | Whether the catalog has `pg_catalog.pg_input_is_valid(text, text)` (`to_regprocedure`, as of 2026-12-20) |
 * | `server_major`   | The server's major version, from `server_version_num`, for words only (as of 2026-12-20) |
 *
 * A type a place says it must have is held against the column's as the type the equality takes
 * (`to_regtype` of the text the snapshot printed, against the column's type with a domain read as
 * its base type and `varchar` as `text`, whose operator it is), never by the text, which depends on
 * the search path.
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
 * of the rows that break it (as of 2026-12-12), on each column of a foreign key and each
 * referenced column of the table it points at, and `SELECT` on the table or on any one column for
 * a count of every row (`count(*)` names no column, and PostgreSQL asks for any), so a role granted
 * one column may count over it.
 *
 * @param questions - What is asked, at least one, none of them `unasked`.
 * @returns The statement, without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function rightsSql(questions: readonly TableQuestion[]): string {
  // 1. The places the questions read as a list of values: the finding, the place's order, then the
  // schema, the table and the column (none for a question of every row) as literals
  if (questions.length === 0) {
    throw new Error('rightsSql needs at least one question to ask the catalog about.');
  }
  const places = questions.flatMap((question) =>
    placesRead(question).map((read, place) => ({ finding: question.finding, place, ...read }))
  );
  const asked = places.map(({ finding, place, table, column }) => {
    const named = column === null ? 'NULL::text' : escapedLiteral(column);
    return `(${finding}, ${place}, ${escapedLiteral(table.namespace)}, ${escapedLiteral(table.name)}, ${named})`;
  });

  // 2. The type each place says it must have (as of 2026-12-12), as a list of values of its own: the
  // finding, the place's order and the type; none at all for a run of questions that hold none
  const typed = places.flatMap(({ finding, place, type }) =>
    type === null ? [] : [`(${finding}, ${place}, ${escapedLiteral(type)})`]
  );
  const types =
    typed.length === 0
      ? 'SELECT NULL::int, NULL::int, NULL::text WHERE false'
      : `VALUES ${typed.join(', ')}`;

  // 3. Each column's table, column, rights and size, found by name, so a name the target lacks
  // gives a row with nothing found rather than an error; the column's type, a domain read as its
  // base type and `varchar` as the `text` whose equality it uses, held against the type a place says
  return `WITH asked (finding, place, namespace, name, column_name) AS (
  VALUES ${asked.join(', ')}
), typed (finding, place, column_type) AS (
  ${types}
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
  EXISTS (SELECT 1 FROM pg_inherits i WHERE i.inhparent = c.oid) AS has_children,
  quote_ident(cn.nspname) || '.' || quote_ident(co.collname) AS collation,
  CASE WHEN bt.oid IS NOT NULL THEN format_type(bt.oid, NULL) END AS column_type,
  typed.column_type IS NULL OR a.attnum IS NULL
    OR to_regtype(typed.column_type)::oid IS NOT DISTINCT FROM
      CASE WHEN bt.oid = 'pg_catalog.varchar'::regtype::oid THEN 'pg_catalog.text'::regtype::oid ELSE bt.oid END AS type_same,
  to_regprocedure('pg_catalog.pg_input_is_valid(text, text)') IS NOT NULL AS has_input_check,
  current_setting('server_version_num')::int / 10000 AS server_major
FROM asked
LEFT JOIN typed ON typed.finding = asked.finding AND typed.place = asked.place
LEFT JOIN pg_namespace n ON n.nspname = asked.namespace
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = asked.name AND c.relkind IN ('r', 'p')
LEFT JOIN pg_attribute a
  ON a.attrelid = c.oid AND a.attname = asked.column_name AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN pg_type ct ON ct.oid = a.atttypid
LEFT JOIN pg_type bt ON bt.oid = CASE WHEN ct.typtype = 'd' THEN ct.typbasetype ELSE ct.oid END
LEFT JOIN pg_collation co ON co.oid = a.attcollation
LEFT JOIN pg_namespace cn ON cn.oid = co.collnamespace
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
  collation: string | null;
  columnType: string | null;
  typeSame: boolean;
  hasInputCheck: boolean;
  major: number;
}

// A row of the query read as its types, or undefined when it is not one: a finding that is no whole
// number, a flag that is no boolean, or, for a table that is there, a right, an estimate, a kind of
// table, a foreign descendant, a child or a collation that is not what the query gives
function answeredOf(
  row: Record<string, unknown>
): { finding: number; answered: Answered } | undefined {
  // 1. The finding, and whether the table and the column are there
  const { finding, table_found: tableFound, column_found: columnFound } = row;
  if (typeof finding !== 'number' || typeof tableFound !== 'boolean') return undefined;
  if (typeof columnFound !== 'boolean') return undefined;

  // 1.1 What the server says of itself, whatever the table: whether it has the function that tests
  // a text, and its major version
  const { has_input_check: hasInputCheck, server_major: major } = row;
  if (typeof hasInputCheck !== 'boolean' || typeof major !== 'number') return undefined;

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
        hasChildren: false,
        collation: null,
        columnType: null,
        typeSame: true,
        hasInputCheck,
        major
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
    has_children: hasChildren,
    collation,
    column_type: columnType,
    type_same: typeSame
  } = row;
  if (typeof canUseSchema !== 'boolean' || typeof rowSecurity !== 'boolean') return undefined;
  if (typeof tuples !== 'number' || typeof foreignBelow !== 'boolean') return undefined;
  if (typeof hasChildren !== 'boolean' || typeof typeSame !== 'boolean') return undefined;
  if (collation !== null && typeof collation !== 'string') return undefined;
  if (columnType !== null && typeof columnType !== 'string') return undefined;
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
      hasChildren,
      collation,
      columnType,
      typeSame,
      hasInputCheck,
      major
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

// What one question's answer comes to, from the rows of the places it reads, in order: the target
// lacks a table or a column, the role may not read one, row security would show it only some rows,
// or it may be counted
function rightOf(question: TableQuestion, answered: readonly Answered[] | undefined): Right {
  // 1. No answer, or not one row for each place the question reads
  const places = placesRead(question);
  const [first] = answered ?? [];
  if (answered?.length !== places.length || first === undefined) {
    return { found: 'failed', problem: ANSWER_NOT_UNDERSTOOD };
  }

  // 2. What the target lacks, said by the names the question has: the first table it lacks, then
  // the first column it lacks, each with the table it belongs to
  const absent = places.find((_, at) => !answered[at]?.tableFound);
  if (absent !== undefined) {
    return {
      found: 'failed',
      problem: say`${asName(nameOfTable(absent.table))} is not in the database`
    };
  }
  const missing = places.find(({ column }, at) => column !== null && !answered[at]?.columnFound);
  if (missing !== undefined && missing.column !== null) {
    const table = asName(nameOfTable(missing.table));
    return { found: 'failed', problem: say`${table} has no column ${asName(missing.column)}` };
  }

  // 3. A right the role lacks on any column, which comes before row security, and row security
  // that shows the role only some rows (a count would be smaller than the table, and no number is
  // better than that one): the one rule `withheldOf` says, with whether it is of the table a
  // foreign key points at
  const withheld = answered.map(withheldOf);
  for (const notCounted of ['no_read_right', 'row_security'] as const) {
    const at = withheld.indexOf(notCounted);
    if (at >= 0) {
      return { found: 'withheld', notCounted, referenced: places[at]?.referenced === true };
    }
  }

  // 4. A key column of a table the gate does not compare that has another type on the target than
  // the replay's equality takes (as of 2026-12-12)
  const retyped = places.findIndex(
    ({ type }, at) => type !== null && answered[at]?.typeSame === false
  );
  const place = places[retyped];
  const actual = answered[retyped]?.columnType;
  if (place !== undefined && place.type !== null && place.column !== null) {
    if (typeof actual === 'string') {
      const { table, column, type: expected } = place;
      return { found: 'differs', table, column, actual, expected };
    }
  }

  // 5. What the table is, and the table a foreign key points at, and each column's collation
  const pointed = answered.find((_, at) => places[at]?.referenced === true);
  return {
    found: 'readable',
    tuples: first.tuples,
    relkind: first.relkind,
    foreignBelow: first.foreignBelow,
    hasChildren: first.hasChildren,
    referencedKind: pointed?.relkind ?? null,
    collations: answered.map(({ collation }) => collation),
    hasInputCheck: first.hasInputCheck,
    major: first.major
  };
}

/**
 * Reads what the catalog answered (`rightsSql`) as what each question may be given.
 *
 * **Order of the checks,** the first that holds being the answer: the table is not there (`failed`,
 * in words), a column is not there (`failed`, naming the first), the role may not use the schema
 * or read every column the question reads (`withheld`, `no_read_right`), row security applies to
 * the role (`withheld`, `row_security`), a key column of a table the gate does not compare has
 * another type than the equality takes (`differs`, naming the column, as of 2026-12-12), and else
 * the count may be made (`readable`, with the table's kind, whether a foreign table is among its
 * partitions or children and whether it has any child; for a foreign key also the kind of the table
 * it points at and each place's collation, as of 2026-12-12). A table or a column of the table a
 * foreign key points at is judged like the question's own, in the order of the places
 * (`placesRead`), and a `withheld` says whether it is that table's. A question without one row for
 * each place it reads, or with a row that is not what the query gives, is `failed` too.
 *
 * @param questions - What was asked.
 * @param rows - The rows the query gave, as `pg` parses them, in the query's order.
 * @returns What each question may be given, by its finding.
 */
export function rightsOf(
  questions: readonly TableQuestion[],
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
  questions: readonly TableQuestion[],
  limits: ReadLimits
): Promise<{ rights: Map<number, Right> } | { unanswered: Unanswered }> {
  const answer = await session.read(rightsSql(questions), limits);
  return 'rows' in answer ? { rights: rightsOf(questions, answer.rows) } : { unanswered: answer };
}
