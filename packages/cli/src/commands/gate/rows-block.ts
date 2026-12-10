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

// How far the lines are moved in under the heading, in spaces, as the Schemas block's rows are
const ROW_INDENT = 2;

// The words that start every line of a count that was not made, before its reason
const NOT_COUNTED = 'not counted: ';

// A whole number as people write it, its thousands set apart by commas, whatever the language of
// the machine it runs on
const NUMBER_FORMAT = new Intl.NumberFormat('en-US');

// What a line names of the finding: the table, and the column when the finding is about one, each
// as the findings' tree shows it
interface Place {
  table: string;
  column: string | null;
}

// What the words of a reason may name: the environment the gate counted in, what the gate's role
// would have to read for the count (by the name the target has), and the sentence of the server
// when the count failed
interface ReasonFacts {
  environment: string;
  read: string;
  problem: Words | undefined;
}

// The words of each reason a count was not made, after `not counted: `, one for every code, so a
// code added without words is a type error; a spec holds each one
const REASON_WORDS: Record<NotCountedReason, (facts: ReasonFacts) => Words> = {
  drift: ({ environment }) => say`${asName(environment)} differs from the deployed commit`,
  no_read_right: ({ read }) => say`the gate's role may not read ${asName(read)}`,
  row_security: () => say`row security shows the role only some rows`,
  time_limit: () => say`the time for counting ran out`,
  gave_way: () => say`another session needed the table`,
  locked: () => say`another session held a lock on the table`,
  replica_conflict: () => say`the replica cancelled the read to apply changes`,
  no_watch: () =>
    say`no second connection could be opened to watch the counts, so nothing was counted`,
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

  // 3. The rows that hold NULL, of all the table holds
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
  facts: Omit<ReasonFacts, 'read'>
): { mark: MarkName; text: readonly Span[] } {
  // 1. A reason: what the role would have to read is the target's name for what was counted,
  // else the column's name, or the table's for a count of every row
  if (rows.notCounted !== null) {
    const read = rows.nameInTarget ?? (rows.counted === 'all' ? place.table : nameOf(place));
    const reason = REASON_WORDS[rows.notCounted]({ ...facts, read });
    return {
      mark: 'skip',
      text: sentence([NOT_COUNTED, reason]).map((word) =>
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
 * table and the column, in bold), the name the target has for it with the environment, in
 * parentheses, only when the change renames it (`FindingRows.nameInTarget`: `(public.orders.shipped
 * in production)`), and then, in one column for all the lines, what was found. All numbers have
 * their thousands set apart with commas, whatever the machine's language.
 *
 * | Mark | The line says                                                                    |
 * | ---- | -------------------------------------------------------------------------------- |
 * | `✗`  | rows were found: `12 of 48,310 rows hold NULL`, or the rows of a table to fill   |
 * | `✓`  | none was found: `no row holds NULL (48,310 rows)`, or a table with no rows       |
 * | `–`  | nothing was counted: `not counted:` and the reason, dim (`NotCountedReason`)     |
 *
 * It never shows a row's contents, and a count never changes the verdict.
 *
 * @param record - The gate record: its environment, and its findings with their `rows`.
 * @param problems - The sentence of each count that failed (`failed`), by the finding's place
 * among the findings, as the server said it; a `failed` count with no sentence says that the count
 * could not be made.
 * @returns The lines, none when no finding has `rows`.
 * @throws {Error} When a finding's `rows` hold neither a count nor a reason: a bug in what made
 * them.
 */
export function rowsLines(record: GateRecord, problems: ReadonlyMap<number, Words>): Line[] {
  // 1. Each finding counted, with its label (the mark, the name, and the target's name for it when
  // the change renames it) and what is said of it
  const { environment } = record;
  const entries = record.findings.flatMap((finding, place) => {
    const { rows } = finding;
    if (rows === null) return [];
    const where = placeOf(finding);
    const said = lineWords(rows, where, { environment, problem: problems.get(place) });
    const target =
      rows.nameInTarget === null
        ? []
        : say` (${asName(rows.nameInTarget)} in ${asName(environment)})`;
    const label = [' '.repeat(ROW_INDENT), mark(said.mark), ' ', asName(nameOf(where)), ...target];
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
