// The sequence of an identity column whose type the change narrows, read just before the scans (as
// of 2026-12-20): `ALTER COLUMN ... TYPE` gives the sequence the new type too, and fails (22023)
// when its last value is outside it, even when every row fits and even when the value was never
// handed out. The sequence is found by one query on the catalog and its last value read from the
// sequence itself, a read of its own for each, so one that is locked takes no other with it. The
// `ALTER` also fails when the sequence's `START`, or a `MAXVALUE` or `MINVALUE` that is not its
// type's own, is outside the new type. Those are its definition and not its data, so a migration
// that fails on them fails the gate's replay before any count; reading them here would call a
// migration that lowers them first a failure. Only ones set on the target by hand are missed, as a
// sequence's definition is not compared. The SQL is built apart from the run

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import type { Narrowing } from '../findings/type-changes.ts';
import { escapedLiteral, qualified } from '../lib/sql-names.ts';
import { PIN_SEARCH_PATH } from './constants.ts';
import type { NotCounted, Unanswered } from './not-counted.ts';
import { nameOfTable } from './table-name.ts';
import type { NotFittingQuestion, RowQuestion, SequenceRange } from './types.ts';

/**
 * The words of an answer about the sequences of identity columns that cannot be read: a row that
 * is not what the query gives.
 */
export const IDENTITY_SEQUENCE_NOT_UNDERSTOOD: Words = [
  `the server's answer to which sequence an identity column has was not understood`
];

/** The words of a sequence's last value that is not a whole number as text, or not one row. */
export const LAST_VALUE_NOT_UNDERSTOOD: Words = [
  `the server's answer to a sequence's last value was not understood`
];

/** A question whose sequence is to be read, with the range it has to stay in. */
export interface AskedSequence {
  /** The question about the identity column (`NotFittingQuestion.sequence` is set). */
  question: NotFittingQuestion;
  /** The range the sequence's last value has to be in (`NotFittingQuestion.sequence`). */
  range: SequenceRange;
}

/**
 * What the catalog says of one question's sequence: the sequence and whether the role may read it,
 * or that it is not found or the answer was not understood. Told by `found`.
 */
export type IdentitySequence =
  | {
      /** The sequence was found. */
      found: 'sequence';
      /** The sequence by its schema and name. */
      sequence: TableName;
      /** Whether the role may use its schema and read the sequence. */
      readable: boolean;
    }
  | {
      /** The sequence cannot be known. */
      found: 'failed';
      /** What is wrong, in words for the text, never the record. */
      problem: Words;
    };

/**
 * Says on which side of a range a sequence's last value is, with the value held as a `BigInt`, as
 * a sequence's value can pass what a number holds exactly.
 *
 * @param value - The last value as text: a whole number, negative or not.
 * @param range - The range the new type holds.
 * @returns `above` when the value is higher than the highest the type holds (the sequence is to be
 * set lower), `below` when it is lower than the lowest (to be set higher), `null` when it fits: a
 * value exactly at either end does.
 */
export function sequenceSide(value: string, range: SequenceRange): 'above' | 'below' | null {
  const last = BigInt(value);
  if (last > BigInt(range.max)) return 'above';
  return last < BigInt(range.min) ? 'below' : null;
}

/**
 * Says which way a sequence outside the new type is to be set (as of 2026-12-20), as the gate's
 * words and next step say it.
 *
 * @param value - The sequence's last value as text, which is outside the range of `narrowing`.
 * @param narrowing - What the pair of types narrows to: an integer range.
 * @returns `lower` for a value above the highest the type holds, `higher` for one below the lowest.
 * @throws {Error} When the pair is no integer range, or the value fits it: a record that holds a
 * sequence outside the type has both, so this is a bug in what made it.
 */
export function sequenceSetting(value: string, narrowing: Narrowing | null): 'lower' | 'higher' {
  const side = narrowing?.kind === 'range' ? sequenceSide(value, narrowing) : null;
  if (side === null) {
    throw new Error('A sequence outside the type has no integer range it is outside: no words');
  }
  return side === 'above' ? 'lower' : 'higher';
}

/**
 * Writes the one query that finds the sequence of each question's identity column and says whether
 * the role may read it (as of 2026-12-20). It asks the catalog and nothing else, so it takes no
 * lock on a table; the search path is pinned to `pg_catalog, pg_temp` for its transaction
 * (`PIN_SEARCH_PATH`), every name in it is written with its schema and each name it is given as an
 * escape string literal, no other value being in it.
 *
 * It finds the table by the schema and name the target has, its column by name, and the sequence
 * the column owns as an identity: the `pg_depend` row whose object is a sequence (`relkind` `S`)
 * and whose referenced object is the table's column, with the dependency type `i` (internal), which
 * a `serial` column's sequence (type `a`, automatic) never has. One row for each question, in the
 * order of its finding, with these columns, all `NULL` but the finding for a question whose
 * sequence is not found:
 *
 * | Column               | Holds                                                                 |
 * | -------------------- | --------------------------------------------------------------------- |
 * | `finding`            | The question's finding                                                |
 * | `sequence_namespace` | The sequence's schema                                                 |
 * | `sequence_name`      | The sequence                                                          |
 * | `can_read`           | Whether the role may use its schema and `SELECT` the sequence         |
 *
 * @param questions - What is asked, at least one.
 * @returns The statements, the last without a closing `;`.
 * @throws {Error} When there is no question: a bug of the caller, which has nothing to ask.
 */
export function identitySequencesSql(questions: readonly NotFittingQuestion[]): string {
  // 1. No question is a bug of the caller, which has nothing to ask
  if (questions.length === 0) {
    throw new Error('identitySequencesSql needs at least one question to ask the catalog about.');
  }

  // 2. The columns asked about as a list of values: the finding, then the schema, the table and
  // the column as literals
  const asked = questions.map(({ finding, table, column }) => {
    const names = [table.namespace, table.name, column].map(escapedLiteral);
    return `(${finding}, ${names.join(', ')})`;
  });

  // 3. The sequence each column owns as an identity, and what the role may do with it: it may use
  // the schema and select the sequence
  return `${PIN_SEARCH_PATH}
SELECT
  asked.finding,
  s.nspname AS sequence_namespace,
  s.relname AS sequence_name,
  pg_catalog.has_schema_privilege(s.relnamespace, 'USAGE')
    AND pg_catalog.has_sequence_privilege(s.oid, 'SELECT') AS can_read
FROM (VALUES ${asked.join(', ')}) AS asked (finding, namespace, name, column_name)
LEFT JOIN (
  SELECT n.nspname AS table_namespace, c.relname AS table_name, a.attname AS column_name,
    sc.oid, sc.relname, sc.relnamespace, sn.nspname
  FROM pg_catalog.pg_namespace n
  JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid
  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND NOT a.attisdropped
  JOIN pg_catalog.pg_depend d
    ON d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
    AND d.refobjid = c.oid
    AND d.refobjsubid = a.attnum
    AND d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
    AND d.deptype = 'i'
  JOIN pg_catalog.pg_class sc ON sc.oid = d.objid AND sc.relkind = 'S'
  JOIN pg_catalog.pg_namespace sn ON sn.oid = sc.relnamespace
) AS s
  ON s.table_namespace = asked.namespace AND s.table_name = asked.name
  AND s.column_name = asked.column_name
ORDER BY asked.finding`;
}

// A row of the query read as its types, with the finding it is for and its sequence when it found
// one; undefined when the row is not one: a field of another type than the query gives
function sequenceOf(
  row: Record<string, unknown>
): { finding: number; sequence: IdentitySequence | null } | undefined {
  // 1. The finding, and a row with no sequence: the catalog does not find it
  const { finding, sequence_namespace: namespace, sequence_name: name, can_read: canRead } = row;
  if (typeof finding !== 'number') return undefined;
  if (namespace === null) return { finding, sequence: null };

  // 2. A sequence by its names, and whether the role may read it
  if (typeof namespace !== 'string' || typeof name !== 'string') return undefined;
  if (typeof canRead !== 'boolean') return undefined;
  return {
    finding,
    sequence: { found: 'sequence', sequence: { namespace, name }, readable: canRead }
  };
}

/**
 * Reads what the catalog answered (`identitySequencesSql`) as the sequence of each question.
 *
 * A row that is not what the query gives cannot be told from a sequence that was left out, so the
 * answer is not understood for every question (`failed`). A question with no row, or whose row
 * holds no sequence, is `failed` too, in words that name its column: an identity column always has
 * one.
 *
 * @param questions - What was asked.
 * @param rows - The rows the query gave, as `pg` parses them, in the query's order.
 * @returns The sequence of each question, by its finding.
 */
export function identitySequencesOf(
  questions: readonly NotFittingQuestion[],
  rows: readonly Record<string, unknown>[]
): Map<number, IdentitySequence> {
  // 1. Each row as its types; one that is not understood leaves nothing known of any question
  const read = rows.map(sequenceOf);
  if (read.some((one) => one === undefined)) {
    const failed: IdentitySequence = { found: 'failed', problem: IDENTITY_SEQUENCE_NOT_UNDERSTOOD };
    return new Map(questions.map(({ finding }) => [finding, failed]));
  }

  // 2. The sequence of each question, or the words of its absence
  return new Map(
    questions.map(({ finding, table, column }) => {
      const found = read.find((one) => one?.finding === finding)?.sequence;
      const name = asName(`${nameOfTable(table)}.${column}`);
      const missing: IdentitySequence = {
        found: 'failed',
        problem: say`${name} has no identity sequence on the target`
      };
      return [finding, found ?? missing];
    })
  );
}

/**
 * Writes the statement that reads a sequence's last value, as text: the value is a `bigint`, which
 * a number of the record cannot hold exactly. It reads the sequence itself and never
 * `pg_sequence_last_value()` or the `pg_sequences` view, which give NULL for a value never handed
 * out and for a role without the right, though the `ALTER` fails on the value all the same. A
 * sequence's row holds `last_value` also before the first `nextval`, when `is_called` is false.
 *
 * @param sequence - The sequence by its schema and name, as the catalog gave them.
 * @returns The statement, without a closing `;`.
 */
export function lastValueSql(sequence: TableName): string {
  return `SELECT last_value::pg_catalog.text AS last_value FROM ${qualified(sequence)}`;
}

/**
 * Reads the answer to `lastValueSql`: one row whose `last_value` is a whole number as text.
 *
 * @param rows - The rows the read gave, as `pg` parses them.
 * @returns The value as text, or `undefined` when the answer is not one row of one whole number.
 */
export function lastValueOf(rows: readonly Record<string, unknown>[]): string | undefined {
  const [row] = rows;
  const value = row?.last_value;
  return rows.length === 1 && typeof value === 'string' && /^-?\d+$/.test(value)
    ? value
    : undefined;
}

/**
 * Reads the sequence of each question just before the scans (as of 2026-12-20): one query of the
 * catalog finds them all, then each sequence the role may read has its last value read by a read of
 * its own, each with the time left. A question whose sequence cannot be read is given its reason
 * and is not scanned by the caller: `no_read_right` when the role may not use the schema or select
 * the sequence (its words name it), the reason of a read that gave no rows (`time_limit` once none
 * is left), and `failed` for a sequence the catalog does not find or an answer not understood.
 *
 * @param session - The session the counts run in.
 * @param asked - The questions whose sequence is to be read, each with its range; none gives an
 * empty map and reads nothing.
 * @param context - What the count lends this: the time left, the limits of the next read, the
 * reason a read that gave no rows comes to at this moment, and where a reason goes.
 * @param context.left - The milliseconds the budget has left.
 * @param context.limits - The limits of the next read, from the time left.
 * @param context.notCounted - The reason a read that gave no rows comes to, at this moment.
 * @param context.give - Gives a question the answer of a count not made.
 * @returns The last value, as text, of each sequence read that is outside its range, by the
 * question's finding; a sequence that fits is not in it.
 */
export async function readSequences(
  session: WatchedSession,
  asked: readonly AskedSequence[],
  context: {
    left: () => number;
    limits: () => ReadLimits;
    notCounted: (read: Unanswered) => NotCounted;
    give: (question: RowQuestion, why: NotCounted) => void;
  }
): Promise<Map<number, string>> {
  // 1. The sequences of every question found at once, with the time there is
  const outside = new Map<number, string>();
  if (asked.length === 0) return outside;
  const questions = asked.map(({ question }) => question);
  if (context.left() <= 0) {
    for (const question of questions) context.give(question, { reason: 'time_limit', over: false });
    return outside;
  }
  const catalog = await session.read(identitySequencesSql(questions), context.limits());
  if (!('rows' in catalog)) {
    for (const question of questions) context.give(question, context.notCounted(catalog));
    return outside;
  }
  const found = identitySequencesOf(questions, catalog.rows);

  // 2. Each sequence by what the catalog said: not found, or not readable, is its question's
  // reason; the others have their last value read, one read each, held against the range. A
  // session that cannot be read any more is every later question's reason
  let over: NotCounted | undefined;
  for (const { question, range } of asked) {
    const sequence = found.get(question.finding);
    if (sequence === undefined || sequence.found === 'failed') {
      const problem = sequence?.problem ?? IDENTITY_SEQUENCE_NOT_UNDERSTOOD;
      context.give(question, { reason: 'failed', problem, over: false });
    } else if (!sequence.readable) {
      const name = asName(nameOfTable(sequence.sequence));
      const problem = say`the gate's role may not read the sequence ${name}`;
      context.give(question, { reason: 'no_read_right', problem, over: false });
    } else if (over !== undefined) {
      context.give(question, over);
    } else if (context.left() <= 0) {
      context.give(question, { reason: 'time_limit', over: false });
    } else {
      const read = await session.read(lastValueSql(sequence.sequence), context.limits());
      const value = 'rows' in read ? lastValueOf(read.rows) : undefined;
      if (!('rows' in read)) {
        const why = context.notCounted(read);
        context.give(question, why);
        over = why.over ? why : undefined;
      } else if (value === undefined) {
        context.give(question, {
          reason: 'failed',
          problem: LAST_VALUE_NOT_UNDERSTOOD,
          over: false
        });
      } else if (sequenceSide(value, range) !== null) {
        outside.set(question.finding, value);
      }
    }
  }
  return outside;
}
