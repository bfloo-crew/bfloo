// The count of a question about an enum label over the tables that hold its type (as of 2026-12-18):
// which columns of the target the migration converts and the count reads, and may be read, and the
// answer the scans of their tables sum to, each table read once, `FROM ONLY`, with the numbers added
// as the scans give them. What reads them is `count.ts`; the catalog's answer is `label-columns.ts`

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import { tableText } from '../review/names.ts';
import { byBytes } from '../snapshot/order.ts';
import { type Answer, notANumber, numberOf } from './answer.ts';
import { TABLE_ROWS_COLUMN } from './constants.ts';
import { countedLabelRows } from './finding-rows.ts';
import {
  LABEL_COLUMNS_NOT_UNDERSTOOD,
  type LabelColumns,
  readLabelColumns
} from './label-columns.ts';
import type { NotCounted, Unanswered } from './not-counted.ts';
import { labelColumn, labelRowsQuery } from './sql.ts';
import { nameOfTable, tableKey } from './table-name.ts';
import type {
  LabelColumn,
  LabelCount,
  LabelEntry,
  LabelQuestion,
  LabelTableRead,
  RowQuestion,
  TargetLabelColumn
} from './types.ts';

/**
 * One table a question about a label reads: the table, its estimated rows, which order the reads,
 * the columns of it the scan tests, and for each the entry of the line it counts to.
 */
export interface LabelTable {
  /** The table, by the schema and name the target has. */
  table: TableName;
  /** The table's estimated rows (`pg_class.reltuples`); `null` for none. */
  tuples: number | null;
  /** The question and the columns of this table the scan tests for it. */
  read: LabelTableRead;
  /**
   * For each column of `read`, in its order, the entry of the line the column counts to: the
   * column's name as the line names it, `orders.status`, and whether the table is a partition of
   * the table the name is of.
   */
  entries: LabelEntryOf[];
}

/** The entry of the line a column counts to (as of 2026-12-18). */
export interface LabelEntryOf {
  /** The entry's name: the root table as the tree names it, and the column (`events.status`). */
  name: string;
  /** Whether the column is of a partition, so the entry sums partitions. */
  partition: boolean;
}

/**
 * A question about a label that may be scanned: the question and every table it reads, each of
 * which the role may read, with the columns of it the migration converts.
 */
export interface LabelReading {
  /** The question. */
  question: LabelQuestion;
  /** The tables to read for it, in byte order of their names. */
  tables: LabelTable[];
}

/**
 * What the tables of a question about a label have given so far, which its answer is made from: the
 * sums of its count and of the rows read, how many tables are still to read, and each table's own
 * count, which the query to copy lists.
 */
export interface LabelSum {
  /** The rows that hold the label so far, each row once, over the tables read. */
  count: number;
  /** The rows the tables read held, in the same reads. */
  tableRows: number;
  /** How many tables are still to read. */
  left: number;
  /** The rows of each column's entry that hold the label so far, by the entry's name. */
  entries: Map<string, number>;
  /** The rows that hold the label in each table read so far, by the table's key. */
  own: Map<string, number>;
}

/**
 * Starts the sum of a question about a label, with nothing counted and every table still to read.
 *
 * @param reading - The question and its tables.
 * @returns The sum.
 */
export function labelSumOf(reading: LabelReading): LabelSum {
  return {
    count: 0,
    tableRows: 0,
    left: reading.tables.length,
    entries: new Map(),
    own: new Map()
  };
}

// The words of the column a question is not counted for, as the line names it: `orders.status`, the
// table without `public.` and the column
function columnText({ table, column }: Pick<TargetLabelColumn, 'table' | 'column'>): string {
  return `${tableText(table)}.${column}`;
}

// The columns in byte order of their table's name and then their own
function inOrder(columns: readonly TargetLabelColumn[]): TargetLabelColumn[] {
  return columns.toSorted(
    (first, second) =>
      byBytes(nameOfTable(first.table), nameOfTable(second.table)) ||
      byBytes(first.column, second.column)
  );
}

// A column of the question, by the names the target has, as one key to find it by
function questionKey({ namespace, table, column }: LabelColumn): string {
  return JSON.stringify([namespace, table, column]);
}

// A column the catalog found on the target, as the key the question names its columns by
function targetKey({ table, column }: TargetLabelColumn): string {
  return questionKey({ namespace: table.namespace, table: table.name, column });
}

// What the kind of a nested column says it is held inside: `a range`, `a multirange`, `a composite
// type`
const INSIDE = {
  range: 'a range',
  multirange: 'a multirange',
  composite: 'a composite type'
};

// What a question about a label comes to once the catalog has said which columns hold its type: a
// count that is not made, its answer without a read, or the tables to read
type LabelDecision = { why: NotCounted } | { settled: Answer } | { reading: LabelReading };

// A count of nothing, as there is no column to read: no rows of no tables, with why there is none
function nothingToRead(question: LabelQuestion, none: 'target' | 'kept'): Answer {
  const label: LabelCount = { entries: [], none };
  return { rows: countedLabelRows(question, { count: 0, tableRows: 0 }, null), label };
}

/**
 * Decides what a question about a label comes to, from the columns of the target that hold its type
 * (as of 2026-12-18), the first that applies deciding the whole finding, never a smaller sum:
 *
 * | The target has                                               | The question is                           |
 * | ------------------------------------------------------------ | ----------------------------------------- |
 * | no answer that was understood, or no such type               | `failed`, with words                      |
 * | a column of the type in a schema the gate does not compare   | `column_not_compared`, naming the first   |
 * | a column the migration converts that holds the type nested   | `nested_type`, naming the first           |
 * | no column of the type                                        | 0 of 0 rows, `target` (`LabelCount.none`) |
 * | no column the migration converts, but for a pending detach   | 0 of 0 rows, `kept`                       |
 * | a column the role may not read, or row security on its table | `no_read_right`, `row_security`           |
 * | else                                                         | the tables to read, one scan each         |
 *
 * The first column of the type is the first in byte order of its table's name and its own, nested
 * is inside a range, a multirange or a composite type, and the table named for a right or row
 * security (`leaf`) is the first table that lacks it.
 *
 * A column of a table the migration converts is one the question holds (`converted`); a column of
 * the target that the question lacks is one the change drops or gives another type. A column of a
 * partition whose detach is pending is left out, as the conversion through its parent never reaches
 * it.
 *
 * @param question - The question.
 * @param answer - What the catalog said of the columns of its type.
 * @param compared - Whether the gate compares a table, by the names the target has.
 * @returns The reason it is not counted, its answer when no scan is needed, or the tables to read.
 */
export function decideLabel(
  question: LabelQuestion,
  answer: LabelColumns | undefined,
  compared: (table: TableName) => boolean
): LabelDecision {
  // 1. An answer that was not understood, or a type the target does not have
  if (answer === undefined || answer.found === 'failed') {
    const problem = answer?.problem ?? LABEL_COLUMNS_NOT_UNDERSTOOD;
    return { why: { reason: 'failed', problem, over: false } };
  }
  if (!answer.typeFound) {
    const problem = say`${asName(nameOfTable(question.enumType))} is not in the database`;
    return { why: { reason: 'failed', problem, over: false } };
  }
  const columns = inOrder(answer.columns);
  const type = asName(tableText(question.enumType));

  // 2. A column in a schema the gate does not compare, whatever it holds the type in: what the
  // change does to it cannot be seen
  const uncompared = columns.find(({ table }) => !compared(table));
  if (uncompared !== undefined) {
    const column = asName(columnText(uncompared));
    const problem = say`${column} uses ${type}, in a schema the gate does not compare`;
    return { why: { reason: 'column_not_compared', problem, over: false } };
  }

  // 3. A column the migration converts that holds the type inside a range, a multirange or a
  // composite type
  const converts = new Set(question.nested.map(questionKey));
  const nested = columns.find(
    (column) => column.kind !== 'plain' && converts.has(targetKey(column))
  );
  if (nested !== undefined && nested.kind !== 'plain') {
    const column = asName(columnText(nested));
    const inside = INSIDE[nested.kind];
    const problem = say`${column} holds ${type} inside ${inside}, which the count does not read`;
    return { why: { reason: 'nested_type', problem, over: false } };
  }

  // 4. The columns the count reads: those the migration converts, but for a partition whose detach
  // is pending. Of none, there is nothing to count
  if (columns.length === 0) return { settled: nothingToRead(question, 'target') };
  const converted = new Set(question.converted.map(questionKey));
  const counted = columns.filter(
    (column) => column.kind === 'plain' && !column.pending && converted.has(targetKey(column))
  );
  if (counted.length === 0) return { settled: nothingToRead(question, 'kept') };

  // 5. A table the role may not read, or whose row security shows it only some rows, withholds the
  // whole count: a right first, as for every table, then row security; the first table says it
  const unreadable = counted.find(({ readable }) => !readable);
  const secured = counted.find(({ rowSecurity }) => rowSecurity);
  const withheld = unreadable ?? secured;
  if (withheld !== undefined) {
    const leaf = nameOfTable(withheld.table);
    if (unreadable === undefined) return { why: { reason: 'row_security', leaf, over: false } };
    const problem = say`the gate's role may not read a column that uses ${type}`;
    return { why: { reason: 'no_read_right', problem, leaf, over: false } };
  }

  // 6. One read for each table, with its columns in the order of their names
  const tables = new Map<string, LabelTable>();
  for (const column of counted) {
    const key = tableKey(column.table);
    const held = tables.get(key) ?? {
      table: column.table,
      tuples: column.tuples,
      read: { question, columns: [] },
      entries: []
    };
    held.read = {
      question,
      columns: [...held.read.columns, { column: column.column, array: column.array }]
    };
    held.entries.push({
      name: columnText({ table: column.root, column: column.column }),
      partition: column.partition
    });
    tables.set(key, held);
  }
  return { reading: { question, tables: [...tables.values()] } };
}

/**
 * Asks the target which columns hold the types of the questions about a label, and makes each ready
 * to be scanned, or answers it (as of 2026-12-18): the columns of every question's type asked once
 * for all, with what the role may read of each (`readLabelColumns`).
 *
 * @param session - The session the counts run in.
 * @param questions - The questions about a label to count.
 * @param context - What the count lends this: the time left, the limits and the reason of a read
 * that gave no rows at this moment of the budget, whether the gate compares a table, and where an
 * answer goes: `give` for a question not counted, `settle` for one counted without a read.
 * @param context.left - The milliseconds the budget has left.
 * @param context.limits - The limits of the next read, from the time left.
 * @param context.notCounted - The reason a read that gave no rows comes to, at this moment.
 * @param context.compared - Whether the gate compares a table, by the names the target has.
 * @param context.give - Gives a question the answer of a count not made.
 * @param context.settle - Gives a question the answer of a count made without a read.
 * @returns The questions to scan table by table; the others are answered.
 */
export async function labelQuestions(
  session: WatchedSession,
  questions: readonly LabelQuestion[],
  context: {
    left: () => number;
    limits: () => ReadLimits;
    notCounted: (read: Unanswered) => NotCounted;
    compared: (table: TableName) => boolean;
    give: (question: RowQuestion, why: NotCounted) => void;
    settle: (question: RowQuestion, answer: Answer) => void;
  }
): Promise<LabelReading[]> {
  // 1. The columns of every question's type asked of the target at once, with the time there is
  if (questions.length === 0) return [];
  if (context.left() <= 0) {
    for (const question of questions) {
      context.give(question, { reason: 'time_limit', over: false });
    }
    return [];
  }
  const asked = await readLabelColumns(session, questions, context.limits());
  if ('unanswered' in asked) {
    for (const question of questions) context.give(question, context.notCounted(asked.unanswered));
    return [];
  }

  // 2. Each question by its columns: not counted, answered without a read, or ready to be read
  const ready: LabelReading[] = [];
  for (const question of questions) {
    const decided = decideLabel(question, asked.columns.get(question.finding), context.compared);
    if ('why' in decided) {
      context.give(question, decided.why);
    } else if ('settled' in decided) {
      context.settle(question, decided.settled);
    } else {
      ready.push(decided.reading);
    }
  }
  return ready;
}

// The statements that list the rows of a count above 0, as the person copies them: a statement for
// each table whose own count is above 0, in the order of the entries (by byte order of their names),
// the tables of an entry in byte order of theirs, each table once
function queryOf(reading: LabelReading, sum: LabelSum, entries: readonly LabelEntry[]): string {
  const listed = new Map<string, { table: TableName; read: LabelTableRead }>();
  for (const { name } of entries) {
    const holding = reading.tables
      .filter(({ entries: held }) => held.some((entry) => entry.name === name))
      .filter(({ table }) => (sum.own.get(tableKey(table)) ?? 0) > 0)
      .toSorted((first, second) => byBytes(nameOfTable(first.table), nameOfTable(second.table)));
    for (const { table, read } of holding) {
      if (!listed.has(tableKey(table))) listed.set(tableKey(table), { table, read });
    }
  }
  return labelRowsQuery([...listed.values()]);
}

// The line's entries from a finished sum: every column read, in byte order of its name, with its
// own count and, for a column of partitions, how many tables it was summed over
function entriesOf(reading: LabelReading, sum: LabelSum): LabelEntry[] {
  const partitions = new Map<string, number>();
  for (const { entries } of reading.tables) {
    for (const { name, partition } of entries) {
      partitions.set(name, (partitions.get(name) ?? 0) + (partition ? 1 : 0));
    }
  }
  return [...partitions]
    .map(([name, summed]) => ({
      name,
      count: sum.entries.get(name) ?? 0,
      partitions: summed === 0 ? undefined : summed
    }))
    .toSorted((first, second) => byBytes(first.name, second.name));
}

/**
 * Adds what the scan of one table gave to the sum of a question about a label, and, once the last of
 * its tables is read, gives its answer (as of 2026-12-18): the rows that hold the label, each once,
 * over the tables, the rows the tables held, each column's own count in byte order, and the query
 * that lists the rows when there are any. A row with no number the record can hold, or a sum that
 * is no longer one the record can hold exactly, is its answer at once, naming the table.
 *
 * @param answers - The answers so far, by the question's finding; this adds the question's.
 * @param reading - The question and its tables.
 * @param sum - Its sum so far; updated here.
 * @param read - The table the scan was of and the row it gave, if any.
 * @param read.table - The table read.
 * @param read.row - The row, if any.
 */
export function addLabelTable(
  answers: Map<number, Answer>,
  reading: LabelReading,
  sum: LabelSum,
  read: { table: LabelTable; row: Record<string, unknown> | undefined }
): void {
  // 1. The numbers the scan gave: the table's rows, the rows that hold the label in any column and
  // in each; one that is no number ends the question's count
  const { question } = reading;
  const { table, row } = read;
  const tableRows = numberOf(row?.[TABLE_ROWS_COLUMN]);
  const own = numberOf(row?.[labelColumn(question.finding)]);
  const columns = table.read.columns.map((_, at) =>
    numberOf(row?.[labelColumn(question.finding, at)])
  );
  const count = sum.count + (own ?? 0);
  const rows = sum.tableRows + (tableRows ?? 0);
  const leaf = nameOfTable(table.table);
  if (
    tableRows === undefined ||
    own === undefined ||
    columns.some((one) => one === undefined) ||
    !Number.isSafeInteger(count) ||
    !Number.isSafeInteger(rows)
  ) {
    answers.set(question.finding, { ...notANumber(question), leaf });
    return;
  }

  // 2. The sums, each column's own count under its entry, and this table's own count
  sum.count = count;
  sum.tableRows = rows;
  sum.own.set(tableKey(table.table), own);
  for (const [at, entry] of table.entries.entries()) {
    const sums = (sum.entries.get(entry.name) ?? 0) + (columns[at] ?? 0);
    if (!Number.isSafeInteger(sums)) {
      answers.set(question.finding, { ...notANumber(question), leaf });
      return;
    }
    sum.entries.set(entry.name, sums);
  }

  // 3. The answer when no table is left to read
  sum.left -= 1;
  if (sum.left === 0) {
    const entries = entriesOf(reading, sum);
    const query = count > 0 ? queryOf(reading, sum, entries) : null;
    answers.set(question.finding, {
      rows: countedLabelRows(question, { count, tableRows: rows }, query),
      label: { entries, none: null }
    });
  }
}
