// The block of the gate's text that tells what it counted of the target's rows, under the findings
// (as of 2026-12-10): a heading that names the environment, and a line for each finding counted, in
// the findings' order, with a mark, the finding's name as the findings' tree names it and what was
// found, or why nothing was counted. It is the gate's own, as a review never reads a row

import { displayWidth, printableLine } from '@bfloo/terminal';
import { asName, say, sentence, type Words } from '@bfloo/words';

import { COLUMN_GAP } from '../../output/constants.ts';
import { columnLine } from '../../output/layout.ts';
import { asDim, mark } from '../../output/spans.ts';
import type { Line, MarkName, Span, StyledSpan } from '../../output/types.ts';
import { findingParts } from '../../report/finding-parts.ts';
import { wordFor } from '../../report/plural.ts';
import type { FindingRows, GateFinding, GateRecord, NotCountedReason } from '../../review/types.ts';
import type { CountedRows } from '../../rows/count.ts';

// How far the lines are moved in under the heading, in spaces, as the Schemas block's rows are
const ROW_INDENT = 2;

// The words that start every line of a count that was not made, before its reason
const NOT_COUNTED = 'not counted: ';

// A whole number as people write it, its thousands set apart by commas, whatever the language of
// the machine it runs on
const NUMBER_FORMAT = new Intl.NumberFormat('en-US');

// What a line names of the finding: the table, and the column, index or constraint when the
// finding is about one, each as the findings' tree shows it
interface Place {
  table: string;
  column: string | null;
}

// What the words of a reason may name: the environment the gate counted in, what the gate's role
// would have to read for the count (by the name the target has), and the sentence of the server
// when the count failed, or of the gate when it names what a key lacks (as of 2026-12-11)
interface ReasonFacts {
  environment: string;
  read: string;
  problem: Words | undefined;
}

// The words of each reason a count was not made, after `not counted: `, one for every code, so a
// code added without words is a type error; a spec holds each one
const REASON_WORDS: Record<NotCountedReason, (facts: ReasonFacts) => Words> = {
  drift: ({ environment }) => say`${asName(environment)} differs from the deployed commit`,
  no_read_right: ({ read, problem }) =>
    problem ?? say`the gate's role may not read ${asName(read)}`,
  row_security: () => say`row security shows the role only some rows`,
  time_limit: () => say`the time for counting ran out`,
  gave_way: () => say`another session needed the table`,
  locked: () => say`another session held a lock on the table`,
  replica_conflict: () => say`the replica cancelled the read to apply changes`,
  no_watch: () =>
    say`no second connection could be opened to watch the counts, so nothing was counted`,
  new_column: ({ problem }) => problem ?? say`a column of the key is new in this change`,
  renamed: ({ problem }) =>
    problem ?? say`the key's expression or condition reads a column this change renames`,
  not_same: ({ environment, problem }) =>
    problem ?? say`what the key uses is not the same in ${asName(environment)}`,
  operator_class: ({ problem }) =>
    problem ?? say`the key uses an operator class whose equality the count cannot follow`,
  foreign_partition: ({ read }) =>
    say`${asName(read)} has a foreign partition, so the key cannot be made on it`,
  failed: ({ problem }) => problem ?? say`the count could not be made`
};

// A number with its thousands set apart: `48,310`
function numberText(count: number): string {
  return NUMBER_FORMAT.format(count);
}

// A number of rows with its word: `1 row`, `48,310 rows`
function rowsText(count: number): string {
  return `${numberText(count)} ${wordFor(count, 'row')}`;
}

// The columns a label takes on a terminal, as `columnLine` counts them to pad it
function widthOf(label: readonly (string | StyledSpan)[]): number {
  return label.reduce(
    (sum, span) => sum + displayWidth(printableLine(typeof span === 'string' ? span : span.text)),
    0
  );
}

// The table and the column a finding is about, as the findings' tree names them: the group, and
// the object under it
function placeOf(finding: GateFinding): Place {
  const { group, object } = findingParts(finding);
  return { table: group.name, column: object };
}

// A place as one name, `orders.shipped_at`, or the table's alone for a finding about the table
function nameOf({ table, column }: Place): string {
  return column === null ? table : `${table}.${column}`;
}

// The mark and the words of a count of duplicates: the values held by more than one row and the
// rows that hold them (`1 value is held by 2 rows`), or none of the table's rows (a count of
// duplicates always has its values; one without is a bug)
function duplicateWords(
  values: number | null,
  count: number,
  tableRows: number
): { mark: MarkName; words: Words } {
  if (values === null) {
    throw new Error('A count of duplicates has no values: its rows hold a count but no values');
  }
  if (count === 0) {
    return { mark: 'ok', words: say`no value is held by two rows (${rowsText(tableRows)})` };
  }
  const held = `${numberText(values)} ${wordFor(values, 'value')} ${values === 1 ? 'is' : 'are'}`;
  return {
    mark: 'fail',
    words: say`${held} held by ${rowsText(count)}: the migration fails unless it changes them first`
  };
}

// The mark of a line and the words that follow the name: what was found when a count was made, with
// the facts of the numbers narrowed (a record with neither a number nor a reason is a bug)
function foundWords(rows: FindingRows, place: Place): { mark: MarkName; words: Words } {
  // 1. A count made always has both numbers
  const { count, tableRows } = rows;
  if (count === null || tableRows === null) {
    throw new Error('A finding counted has no number: its rows hold neither a count nor a reason');
  }

  // 2. Every row of the table counted, as each would hold NULL in the new column
  if (rows.counted === 'all') {
    const table = asName(place.table);
    if (count === 0) {
      return { mark: 'ok', words: say`${table} has no rows: the column can be added` };
    }
    const column = place.column === null ? 'the column' : asName(place.column);
    return {
      mark: 'fail',
      words: say`${table} has ${rowsText(count)}: the migration fails unless it fills ${column} itself`
    };
  }

  // 3. The rows that share a value of a key, and the values they share
  if (rows.counted === 'duplicate') return duplicateWords(rows.values, count, tableRows);

  // 4. The rows that hold NULL, of all the table holds
  if (count === 0) return { mark: 'ok', words: say`no row holds NULL (${rowsText(tableRows)})` };
  const holds = count === 1 ? 'holds' : 'hold';
  const them = count === 1 ? 'that row' : 'them';
  return {
    mark: 'fail',
    words: say`${numberText(count)} of ${rowsText(tableRows)} ${holds} NULL: the migration fails unless it fills ${them} first`
  };
}

// The words of a line for a finding counted, and its mark: what was found, or `not counted:` and
// the reason, dim as the mark is
function lineWords(
  rows: FindingRows,
  place: Place,
  facts: Omit<ReasonFacts, 'read'>,
  leaf: string | undefined
): { mark: MarkName; text: readonly Span[] } {
  // 1. A reason: what the role would have to read is the target's name for what was counted,
  // else the column's name, or the table's for a count of every row and of a key's duplicates. A
  // count owed to one leaf of its table (as of 2026-12-11) names the leaf, a name, before the
  // reason: `not counted: public.fp1: the time for counting ran out`
  if (rows.notCounted !== null) {
    const read = rows.nameInTarget ?? (rows.counted === 'null' ? nameOf(place) : place.table);
    const reason = REASON_WORDS[rows.notCounted]({ ...facts, read });
    const named = leaf === undefined ? [] : say`${asName(leaf)}: `;
    return {
      mark: 'skip',
      text: sentence([NOT_COUNTED, named, reason]).map((word) =>
        typeof word === 'string' ? asDim(word) : word
      )
    };
  }

  // 2. A number
  const found = foundWords(rows, place);
  return { mark: found.mark, text: found.words };
}

/**
 * The block of a gate's text that tells what it counted of the target's rows, under the findings:
 * the heading `Rows in production` (the environment's name), and under it a line for each finding
 * the run counted, those whose `rows` is not `null`, in the findings' order.
 *
 * A line is its mark, the finding's name as the findings' tree names it (`orders.shipped_at`, the
 * table and the column, in bold; for a count of duplicates the index's or the constraint's name
 * alone, `orders_number_key`, as of 2026-12-11), the name the target has for it with the
 * environment, in parentheses, only when the change renames it (`FindingRows.nameInTarget`:
 * `(public.orders.shipped in production)`, the table's for a key), and then, in one column for all
 * the lines, what was found. All numbers have their thousands set apart with commas, whatever the
 * machine's language.
 *
 * | Mark | The line says                                                                                                            |
 * | ---- | ------------------------------------------------------------------------------------------------------------------------ |
 * | `✗`  | rows were found: `12 of 48,310 rows hold NULL`, the rows of a table to fill, or `3 values are held by 7 rows`            |
 * | `✓`  | none was found: `no row holds NULL (48,310 rows)`, a table with no rows, or `no value is held by two rows (48,310 rows)` |
 * | `–`  | nothing was counted: `not counted:` and the reason, dim (`NotCountedReason`)                                             |
 *
 * It never shows a row's contents, and a count never changes the verdict.
 *
 * @param record - The gate record: its environment, and its findings with their `rows`.
 * @param counted - What the count told besides the findings' `rows`, the two maps that travel
 * together (`CountedRows`), by the finding's place among the findings.
 * @param counted.problems - The sentence of each count that failed (`failed`), as the server said
 * it, or that names what a key lacks (`new_column`, `renamed`, `not_same`, `operator_class`), or the
 * right a scan lacked (`no_read_right`); such a count with no sentence says it in general words.
 * @param counted.leafNames - The leaf table a count was not made because of (as of 2026-12-11), as
 * `schema.table`: a table with a foreign partition or child is counted over its local tables, and
 * the line names the one whose reason it tells, as a name before the reason. The reason's own words
 * are the same, whatever the leaf; none for a count of one table.
 * @returns The lines, none when no finding has `rows`.
 * @throws {Error} When a finding's `rows` hold neither a count nor a reason, or a count of
 * duplicates has no values: a bug in what made them.
 */
export function rowsLines(
  record: GateRecord,
  counted: Pick<CountedRows, 'problems' | 'leafNames'>
): Line[] {
  // 1. Each finding counted, with its label (the mark, the name, and the target's name for it when
  // the change renames it) and what is said of it
  const { environment } = record;
  const entries = record.findings.flatMap((finding, place) => {
    const { rows } = finding;
    if (rows === null) return [];
    const where = placeOf(finding);
    const said = lineWords(
      rows,
      where,
      { environment, problem: counted.problems.get(place) },
      counted.leafNames.get(place)
    );
    const target =
      rows.nameInTarget === null
        ? []
        : say` (${asName(rows.nameInTarget)} in ${asName(environment)})`;
    const name = rows.counted === 'duplicate' ? (where.column ?? where.table) : nameOf(where);
    const label = [' '.repeat(ROW_INDENT), mark(said.mark), ' ', asName(name), ...target];
    return [{ label, width: widthOf(label), text: said.text }];
  });
  if (entries.length === 0) return [];

  // 2. The lines under their heading, the texts in one column: after the widest label and a gap
  const column = Math.max(...entries.map(({ width }) => width)) + COLUMN_GAP;
  return [
    [{ text: `Rows in ${environment}`, style: 'heading' }],
    ...entries.map(({ label, text }) => columnLine(label, column, text))
  ];
}
