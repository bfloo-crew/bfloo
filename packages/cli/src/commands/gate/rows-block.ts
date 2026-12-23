// The block of the gate's text that tells what it counted of the target's rows, under the findings
// (as of 2026-12-10): a heading that names the environment, and a line for each finding counted, in
// the findings' order, with a mark, the finding's name as the findings' tree names it and what was
// found (the NULLs, the rows, the duplicates, and, as of 2026-12-12, what a dropped column or table
// loses, with the partitions a sum is over, the rows a new check refuses, and the rows a new foreign
// key refuses, with the table it points at, and, as of 2026-12-20, the rows a narrower type does not
// fit and those it changes, with what PostgreSQL then tries again), or why nothing was counted. It
// is the gate's own, as a review never reads a row

import { displayWidth, printableLine } from '@bfloo/terminal';
import { asName, joinedWords, say, sentence, type Word, type Words } from '@bfloo/words';

import { type Narrowing, narrowingOfFacts } from '../../findings/type-changes.ts';
import type { FindingCode, FindingFacts } from '../../findings/types.ts';
import { COLUMN_GAP } from '../../output/constants.ts';
import { columnLine } from '../../output/layout.ts';
import { asDim, mark } from '../../output/spans.ts';
import type { Line, MarkName, Span, StyledSpan } from '../../output/types.ts';
import { findingParts } from '../../report/finding-parts.ts';
import { wordFor } from '../../report/plural.ts';
import type { FindingRows, GateFinding, GateRecord, NotCountedReason } from '../../review/types.ts';
import type { CountedRows } from '../../rows/count.ts';
import { sequenceSetting } from '../../rows/identity-sequence.ts';
import type {
  CheckedAgain,
  LabelCount,
  LabelEntry,
  ObjectName,
  Overflow
} from '../../rows/types.ts';

// What a line of a replaced check, key or foreign key says after its name (as of 2026-12-18): its
// count is of the rule after the change
const CHANGED_RULE = ' (changed rule)';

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
// when the count failed, or of the gate when it names what a key lacks (as of 2026-12-11) or a
// partition it does not compare (as of 2026-12-12)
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
  row_security: ({ problem }) => problem ?? say`row security shows the role only some rows`,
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
  partition_not_compared: ({ problem }) =>
    problem ?? say`a partition is in a schema the gate does not compare`,
  column_not_compared: ({ problem }) =>
    problem ?? say`a column of the type is in a schema the gate does not compare`,
  nested_type: ({ problem }) =>
    problem ?? say`a column holds the type inside another type, which the count does not read`,
  no_safe_test: ({ problem }) =>
    problem ?? say`the target's PostgreSQL cannot test whether text converts to integer`,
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

// A number of rows with its word, and, for the sum over a partitioned table's partitions (as of
// 2026-12-12), how many it was over: `1,204,511 rows in 2 partitions`, `1 row in 1 partition`
function rowsInText(count: number, partitions: number | undefined): string {
  return `${rowsText(count)}${partitionsText(partitions)}`;
}

// What a sum over a table's partitions or local tables adds after its rows: ` in 2 partitions`, or
// ` in 3 tables` for a plain table's own and its children's; nothing for a count of one table, nor
// for a table with no local table at all, which has none to count them of
function partitionsText(count: number | undefined, noun = 'partition'): string {
  if (count === undefined || count === 0) return '';
  return ` in ${numberText(count)} ${wordFor(count, noun)}`;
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
// rows that hold them, of all the table's rows, as every other line says it (`1 value is held by 2
// of 48,310 rows`, as of 2026-12-23), or none of the table's rows (a count of duplicates always
// has its values; one without is a bug)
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
    words: say`${held} held by ${numberText(count)} of ${rowsText(tableRows)}: the migration fails unless it changes them first`
  };
}

// The mark and the words of a count of the rows that break a check (as of 2026-12-12): of all the
// table's rows, those whose expression is false, which the migration fails on unless they change
// first; a check on a table counted over its local tables says how many it summed, as a drop does
// (`1,204,511 rows in 3 partitions`, or `in 3 tables` for a plain table with a foreign child)
function checkWords(
  counts: { count: number; tableRows: number },
  summed: { partitions: number | undefined; tables: number | undefined }
): { mark: MarkName; words: Words } {
  const { count, tableRows } = counts;
  const held = `${rowsText(tableRows)}${partitionsText(summed.partitions)}${partitionsText(summed.tables, 'table')}`;
  if (count === 0) {
    return { mark: 'ok', words: say`no row breaks the check (${held})` };
  }
  const breaks = count === 1 ? 'breaks' : 'break';
  const them = count === 1 ? 'it changes' : 'they change';
  return {
    mark: 'fail',
    words: say`${numberText(count)} of ${held} ${breaks} the check: the migration fails unless ${them} first`
  };
}

// The mark and the words of a count of the rows a foreign key refuses (as of 2026-12-12): of all the
// table's rows, those whose key points at no row of the table it names, which the migration fails
// unless they change first; for a table the change adds, those that have a key, which it fails on
// unless it fills that table first
function orphanWords(
  counts: { count: number; tableRows: number },
  referenced: { table: string; added: boolean } | undefined
): { mark: MarkName; words: Words } {
  // 1. A foreign key counted always names the table it points at
  if (referenced === undefined) {
    throw new Error('A foreign key counted has no table it points at: no name for its line');
  }
  const { count, tableRows } = counts;
  const table = asName(referenced.table);
  const held = rowsText(tableRows);

  // 2. A table the change adds: the rows that have a key, as none can match a row of it
  if (referenced.added) {
    if (count === 0) return { mark: 'ok', words: say`no row has a key (${held})` };
    const has = count === 1 ? 'has' : 'have';
    const fails = say`the migration fails unless it fills ${table} first`;
    return {
      mark: 'fail',
      words: say`${numberText(count)} of ${held} ${has} a key, and ${table} is new: ${fails}`
    };
  }

  // 3. A table that is there: the rows whose key points at none of its rows
  if (count === 0) {
    return { mark: 'ok', words: say`every row with a key points at a row of ${table} (${held})` };
  }
  const points = count === 1 ? 'points' : 'point';
  const them = count === 1 ? 'it changes' : 'they change';
  return {
    mark: 'fail',
    words: say`${numberText(count)} of ${held} ${points} at no row of ${table}: the migration fails unless ${them} first`
  };
}

// How many names a line of a label's columns, or of the objects PostgreSQL tries again, shows
// before it says how many more (as of 2026-12-20)
const NAMES_SHOWN = 3;

// The columns a line of a label names (as of 2026-12-18): the first three, each name in bold, with
// its own count after it when `counts` is set (`orders.status 200`, and `in 2 partitions` for a
// column of partitions), then how many are left out: `orders.status 200, refunds.tags 14 and 2
// more columns`
function labelColumns(entries: readonly LabelEntry[], counts: boolean): Words {
  const shown = entries.slice(0, NAMES_SHOWN);
  const words: Word[] = [];
  for (const [at, { name, count, partitions }] of shown.entries()) {
    const after = counts ? ` ${numberText(count)}${partitionsText(partitions)}` : '';
    const last = at === shown.length - 1;
    words.push(asName(name), `${after}${last ? '' : ', '}`);
  }
  const more = entries.length - shown.length;
  if (more > 0) words.push(` and ${numberText(more)} more ${wordFor(more, 'column')}`);
  return words;
}

// The mark and the words of a count of the rows that hold an enum label the change removes (as of
// 2026-12-18): of all the rows of the columns read, each row once, those that hold the label, which
// the migration fails on unless they change first, with each column's own count; none of them
// when no row holds it, with the columns read; or that no column of the type exists, or none the
// change keeps (`LabelCount.none`)
function labelWords(
  counts: { count: number; tableRows: number },
  label: LabelCount | undefined,
  type: { name: string; environment: string }
): { mark: MarkName; words: Words } {
  // 1. A label counted always has its columns
  if (label === undefined) throw new Error('A label counted has no columns: no names for its line');

  // 2. A type no column holds, or none the change keeps converting
  const { count, tableRows } = counts;
  const name = asName(type.name);
  if (label.none === 'target') {
    return { mark: 'ok', words: say`no column in ${asName(type.environment)} uses ${name}` };
  }
  if (label.none === 'kept') {
    return { mark: 'ok', words: say`no column the change keeps uses ${name}` };
  }

  // 3. No row holds the label: the columns read, with the rows of them
  if (count === 0) {
    const columns = labelColumns(label.entries, false);
    return { mark: 'ok', words: say`no row holds it (${columns}; ${rowsText(tableRows)})` };
  }

  // 4. The rows that hold it, and the columns that hold them, each with its own count
  const columns = labelColumns(
    label.entries.filter((entry) => entry.count > 0),
    true
  );
  const found = say`${numberText(count)} of ${rowsText(tableRows)}`;
  const fails = count === 1 ? 'it changes' : 'they change';
  const holds = say`${count === 1 ? 'holds' : 'hold'} it (${columns})`;
  return { mark: 'fail', words: say`${found} ${holds}: the migration fails unless ${fails} first` };
}

// What a value the pair of types cannot hold is, after `hold`: `a value integer cannot hold`,
// `a value numeric(8,2) cannot hold`, `a value longer than 50 characters`, and for a text made an
// integer `a value code::integer fails on`, where `code` is the column
function cannotHold(narrowing: Narrowing, column: string): Words {
  // 1. An integer type: its own name
  if (narrowing.kind === 'range') return say`a value ${narrowing.type} cannot hold`;

  // 2. Fewer digits: the type with its precision and scale
  if (narrowing.kind === 'digits') {
    return say`a value ${`numeric(${narrowing.precision},${narrowing.scale})`} cannot hold`;
  }

  // 3. A shorter length: the limit in characters
  if (narrowing.kind === 'length') {
    return say`a value longer than ${numberText(narrowing.limit)} ${wordFor(narrowing.limit, 'character')}`;
  }

  // 4. A text made an integer: the cast of the column that fails
  return say`a value ${asName(`${column}::integer`)} fails on`;
}

// What the migration changes without failing, in the words of `count` rows: what the rows hold
// (`hold a fraction`, `have more than 2 decimals`, `end in spaces past 50 characters`) and what the
// migration does to them (`rounds`, `cuts`); a pair that changes no value has none to say, so a
// count of rows changed for one is a bug
function changeOf(narrowing: Narrowing, count: number): { holds: string; does: string } {
  // 1. A shorter length: trailing spaces past the limit are cut
  if (narrowing.kind === 'length') {
    const ends = count === 1 ? 'ends' : 'end';
    const past = `${numberText(narrowing.limit)} ${wordFor(narrowing.limit, 'character')}`;
    return { holds: `${ends} in spaces past ${past}`, does: 'cuts' };
  }

  // 2. Fewer decimals: the decimals past the new scale are rounded
  if (narrowing.kind === 'digits' && narrowing.scale > 0) {
    const has = count === 1 ? 'has' : 'have';
    const decimals = `${narrowing.scale} ${wordFor(narrowing.scale, 'decimal')}`;
    return { holds: `${has} more than ${decimals}`, does: 'rounds' };
  }

  // 3. A whole number (a scale of 0, or an integer type): a fraction is rounded
  if (narrowing.kind === 'digits' || (narrowing.kind === 'range' && narrowing.rounds)) {
    return { holds: `${count === 1 ? 'holds' : 'hold'} a fraction`, does: 'rounds' };
  }
  throw new Error('A pair of types that changes no value has rows changed: no words for them');
}

// The objects a line of a narrower type names (as of 2026-12-20), each bold and whole, an object of
// another table with its table (`invoices.invoices_rate_fkey`): `a`, `a and b`, `a, b and c`, and
// for more than three the first three and how many are left: `a, b, c and 2 more`
function objectNames(objects: readonly ObjectName[]): Words {
  const shown = objects
    .slice(0, NAMES_SHOWN)
    .map(({ name, table }) => asName(table === null ? name : `${table}.${name}`));
  const more = objects.length - shown.length;
  return joinedWords(more > 0 ? [...shown, `${numberText(more)} more`] : shown);
}

// What a count of rows changed adds after its words when the head holds objects PostgreSQL tries
// again over the converted values (as of 2026-12-20): they can fail on the rows that were only
// rounded or cut, which no count says: `, and can fail on a_key, which it checks again after`, with
// `it` before `can` where the words that come before have the migration for their subject already
// and `subject` is `it ` (`; 31 more hold a fraction, which it rounds, and it can fail on ...`).
// Nothing for none
function checkedAfter(again: readonly ObjectName[], subject: '' | 'it '): Words {
  if (again.length === 0) return [];
  return say`, and ${subject}can fail on ${objectNames(again)}, which it checks again after`;
}

// The words of a line of no row failing and none changing, when the head holds a check or an index
// that computes with the column in a narrower integer than it had (as of 2026-12-20): which of them
// compute in which type, which can overflow on a value that fits. The type is the narrowest of the
// objects'. Nothing for none
function overflowWords(overflows: readonly Overflow[]): Words {
  const type = overflows.some((overflow) => overflow.type === 'smallint') ? 'smallint' : 'integer';
  const compute = overflows.length === 1 ? 'computes' : 'compute';
  const names = objectNames(overflows.map(({ name }) => name));
  return say`but ${names} then ${compute} in ${type}, which can overflow`;
}

// What a line says of a sequence outside the new type (as of 2026-12-20): its last value with its
// thousands set apart, and which way it is to be set (`sequenceSetting`); null for a count with no
// sequence outside
function sequenceWords(
  value: string | null,
  narrowing: Narrowing
): { at: string; side: 'lower' | 'higher' } | null {
  if (value === null) return null;
  return { at: NUMBER_FORMAT.format(BigInt(value)), side: sequenceSetting(value, narrowing) };
}

// The mark and the words of a count of the rows whose value a narrower type does not fit (as of
// 2026-12-20): those it fails on, which the migration fails on unless they change first (or, for a
// text made an integer, unless its USING converts them), and those it changes without failing, which
// it rounds or cuts, told after them or alone when none fails, each with the keys, checks, foreign
// keys and indexes PostgreSQL tries again over the changed values, which can fail on them; none of
// either, with the table's rows, or `warn` and the objects that then compute in a narrower integer
// when the head holds any. For an identity column whose sequence is outside the new type it says
// that the migration fails unless the sequence is set lower (or higher): after the rows that fail,
// or alone when none does, in place of the `warn`
function notFittingWords(
  counts: {
    count: number;
    changed: number | null;
    sequenceValue: string | null;
    tableRows: number;
  },
  narrowing: Narrowing | null,
  column: string | null,
  checkedAgain: CheckedAgain | undefined
): { mark: MarkName; words: Words } {
  // 1. A count of a narrower type always has its pair, its column and the rows it changes
  const { count, changed, sequenceValue, tableRows } = counts;
  if (narrowing === null || column === null || changed === null) {
    throw new Error(
      'A narrower type counted has no pair or no rows changed: no words for its line'
    );
  }
  const what = cannotHold(narrowing, column);
  const held = rowsText(tableRows);

  // 1.1 A sequence outside the new type is of an integer type made a narrower one, so no row
  // changes, and which way it is to be set comes from the range the type holds
  const sequence = sequenceWords(sequenceValue, narrowing);
  if (sequence !== null && changed !== 0) {
    throw new Error('A sequence outside the type has rows changed: no words for its line');
  }

  // 2. No row fails and none changes: `ok`, `fail` when the sequence of the column is outside the
  // new type, or `warn` when a check or an index of the head computes with the column in a
  // narrower integer than it had, which can overflow on a value that fits
  const again = checkedAgain?.again ?? [];
  const overflows = checkedAgain?.overflows ?? [];
  if (count === 0 && changed === 0 && sequence !== null) {
    const none = say`no row holds ${what} (${held}), but its sequence is at ${sequence.at}`;
    const fix = `the sequence is set ${sequence.side} first`;
    return { mark: 'fail', words: say`${none}: the migration fails unless ${fix}` };
  }
  if (count === 0 && changed === 0) {
    const none = say`no row holds ${what} (${held})`;
    if (overflows.length === 0) return { mark: 'ok', words: none };
    return { mark: 'warn', words: say`${none}, ${overflowWords(overflows)}` };
  }

  // 3. No row fails, some change: what the migration does to them, and what it checks again after
  if (count === 0) {
    const { holds, does } = changeOf(narrowing, changed);
    const them = changed === 1 && does === 'rounds' ? 'it' : 'them';
    const rounded = say`${numberText(changed)} of ${held} ${holds}: the migration ${does} ${them}`;
    return { mark: 'fail', words: say`${rounded}${checkedAfter(again, '')}` };
  }

  // 4. Rows fail, and the migration fails unless they change first, or its USING converts them
  const holds = count === 1 ? 'holds' : 'hold';
  const first = count === 1 ? 'it changes first' : 'they change first';
  const using = count === 1 ? 'its USING converts it' : 'its USING converts them';
  const converts = narrowing.kind === 'text' ? `${first} or ${using}` : first;
  const lowered =
    sequence === null ? '' : ` and its sequence, at ${sequence.at}, is set ${sequence.side}`;
  const fix = `${converts}${lowered}`;
  const fails = say`${numberText(count)} of ${held} ${holds} ${what}: the migration fails unless ${fix}`;

  // 5. Those it changes without failing, after them, and what it checks again after
  if (changed === 0) return { mark: 'fail', words: fails };
  const more = changeOf(narrowing, changed);
  const changes = say`${fails}; ${numberText(changed)} more ${more.holds}, which it ${more.does}`;
  return { mark: 'fail', words: say`${changes}${checkedAfter(again, 'it ')}` };
}

// The mark and the words of a count of what dropping a table loses (as of 2026-12-12): every row of
// it, and of its partitions when it is a partitioned one (`1,204,511 rows in 2 partitions`)
function droppedTableWords(
  count: number,
  partitions: number | undefined
): { mark: MarkName; words: Words } {
  if (count === 0) {
    const none = `no rows${partitionsText(partitions)}`;
    return { mark: 'ok', words: say`${none}: dropping the table loses nothing` };
  }
  const them = count === 1 ? 'it' : 'them';
  return {
    mark: 'fail',
    words: say`${rowsInText(count, partitions)}: dropping the table loses ${them}`
  };
}

// The mark and the words of a count of what dropping a column loses (as of 2026-12-12): the rows
// that hold a value in it, of all the table holds, where `dropping` says what the change does
// (`dropping the column`, or `dropping and adding the column again` for one replaced)
function droppedColumnWords(
  counts: { count: number; tableRows: number; partitions: number | undefined },
  dropping: string
): { mark: MarkName; words: Words } {
  const { count, tableRows, partitions } = counts;
  const held = rowsInText(tableRows, partitions);
  if (count === 0) {
    return { mark: 'ok', words: say`no row holds a value (${held}): ${dropping} loses nothing` };
  }
  const holds = count === 1 ? 'holds' : 'hold';
  const them = count === 1 ? 'it' : 'them';
  return {
    mark: 'fail',
    words: say`${numberText(count)} of ${held} ${holds} a value: ${dropping} loses ${them}`
  };
}

// The mark of a line and the words that follow the name: what was found when a count was made, with
// the facts of the numbers narrowed (a record with neither a number nor a reason is a bug); a count
// of every row is of a table dropped (as of 2026-12-12) when the finding's code says so
function foundWords(
  rows: FindingRows,
  place: Place,
  finding: {
    code: FindingCode;
    facts: FindingFacts;
    partitions: number | undefined;
    tables: number | undefined;
    referenced: { table: string; added: boolean } | undefined;
    label: LabelCount | undefined;
    checkedAgain: CheckedAgain | undefined;
    environment: string;
  }
): { mark: MarkName; words: Words } {
  // 1. A count made always has both numbers
  const { count, tableRows } = rows;
  if (count === null || tableRows === null) {
    throw new Error('A finding counted has no number: its rows hold neither a count nor a reason');
  }

  // 1.1 The rows that hold an enum label the change removes
  if (rows.counted === 'label') {
    const type = { name: place.table, environment: finding.environment };
    return labelWords({ count, tableRows }, finding.label, type);
  }

  // 2. What dropping a column or a table loses: told by the finding's code, as the record's
  // `counted` is the same `all` for a table dropped and for a column added NOT NULL
  if (rows.counted === 'value') {
    const again = finding.code === 'column-replaced';
    const dropping = again ? 'dropping and adding the column again' : 'dropping the column';
    return droppedColumnWords({ count, tableRows, partitions: finding.partitions }, dropping);
  }
  if (rows.counted === 'all' && finding.code === 'table-dropped') {
    return droppedTableWords(count, finding.partitions);
  }

  // 3. The rows that break a check
  if (rows.counted === 'failing_check') return checkWords({ count, tableRows }, finding);

  // 4. The rows whose foreign key points at no row of the table it names
  if (rows.counted === 'orphan') return orphanWords({ count, tableRows }, finding.referenced);

  // 5. Every row of the table counted, as each would hold NULL in the new column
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

  // 6. The rows that share a value of a key, and the values they share
  if (rows.counted === 'duplicate') return duplicateWords(rows.values, count, tableRows);

  // 6.1 The rows whose value a narrower type does not fit, and those it changes (as of 2026-12-20)
  if (rows.counted === 'not_fitting') {
    const counts = { count, changed: rows.changed, sequenceValue: rows.sequenceValue, tableRows };
    const narrowing = narrowingOfFacts(finding.facts);
    return notFittingWords(counts, narrowing, place.column, finding.checkedAgain);
  }

  // 7. The rows that hold NULL, of all the table holds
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
  finding: {
    code: FindingCode;
    facts: FindingFacts;
    leaf: string | undefined;
    partitions: number | undefined;
    tables: number | undefined;
    referenced: { table: string; added: boolean } | undefined;
    label: LabelCount | undefined;
    checkedAgain: CheckedAgain | undefined;
  }
): { mark: MarkName; text: readonly Span[] } {
  // 1. A reason: what the role would have to read is the target's name for what was counted,
  // else the column's name for a count of NULLs or of values, or the table's for a count of every
  // row and of a key's duplicates. A count owed to one leaf of its table (as of 2026-12-11) names
  // the leaf, a name, before the reason: `not counted: public.fp1: the time for counting ran out`
  const { leaf } = finding;
  if (rows.notCounted !== null) {
    const byColumn =
      rows.counted === 'null' || rows.counted === 'value' || rows.counted === 'not_fitting';
    const read = rows.nameInTarget ?? (byColumn ? nameOf(place) : place.table);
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
  const found = foundWords(rows, place, { ...finding, environment: facts.environment });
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
 * the lines, what was found. A replaced check, key or foreign key (`constraint-replaced`, as of
 * 2026-12-18) has `(changed rule)` after all that, dim, as its count is of the rule after the
 * change (`products.price_range (changed rule)`). All numbers have their thousands set apart with
 * commas, whatever the machine's language.
 *
 * | Mark | The line says                                                                                                            |
 * | ---- | ------------------------------------------------------------------------------------------------------------------------ |
 * | `✗`  | rows were found: `12 of 48,310 rows hold NULL`, the rows of a table to fill, or `3 values are held by 7 of 48,310 rows`  |
 * | `✓`  | none was found: `no row holds NULL (48,310 rows)`, a table with no rows, or `no value is held by two rows (48,310 rows)` |
 * | `–`  | nothing was counted: `not counted:` and the reason, dim (`NotCountedReason`)                                             |
 *
 * A count of what a drop loses (as of 2026-12-12) is told by the finding's code, as the record's
 * `counted` is `all` for a table dropped and for a column added `NOT NULL` alike: `column-dropped`
 * and `column-replaced` say `48,102 of 48,310 rows hold a value: dropping the column loses them`
 * (`dropping and adding the column again` for the second), and `table-dropped` says `1,204,511
 * rows: dropping the table loses them`; `✗` when rows would be lost, `✓` when none. The sum over a
 * partitioned table's partitions adds ` in 2 partitions` after its rows.
 *
 * A count of a check (as of 2026-12-12) is named as the findings' tree names its place, the table
 * and the constraint (`products.price_positive`), and says `7 of 9,120 rows break the check: the
 * migration fails unless they change first` (`1 of 9,120 rows breaks the check: the migration
 * fails unless it changes first`), `✓` `no row breaks the check (9,120 rows)` when none does. A check
 * counted over the local tables of its table says how many it summed after the rows, as a drop
 * does: `7 of 1,204,511 rows in 3 partitions break the check`, `in 3 tables` for a plain table with
 * a foreign child.
 *
 * A count of a foreign key (as of 2026-12-12) is named the same way (`orders.orders_customer_id_fkey`)
 * and says `3 of 48,310 rows point at no row of public.customers: the migration fails unless they
 * change first` (`1 of 48,310 rows points at no row of ...: ... unless it changes first`), `✓`
 * `every row with a key points at a row of public.regions (48,310 rows)` when none does. The table
 * is the one the target has (`CountedRows.referenced`). A key to a table the change adds says `3,120
 * of 48,310 rows have a key, and public.shops is new: the migration fails unless it fills
 * public.shops first`, `✓` `no row has a key (48,310 rows)` when none has.
 *
 * A count of an enum label (as of 2026-12-18) is named as the findings' tree names it, the type and
 * the label (`order_status.cancelled`), and says `214 of 57,430 rows hold it (orders.status 200,
 * refunds.tags 14): the migration fails unless they change first` (`1 of 1,000 rows holds it
 * (events.status 1 in 2 partitions): ... unless it changes first`): each column read with its own
 * count, the first three and then `and 2 more columns`, a column of a partitioned table once, by
 * its root, with the partitions it sums. `✓` says `no row holds it (accounts.plan, accounts.plans;
 * 9,120 rows)`, or that no column in the environment uses the type, or none the change keeps.
 *
 * A count of a narrower type (as of 2026-12-20) is named as a NULL's is, the table and the column,
 * and says `3 of 48,310 rows hold a value integer cannot hold: the migration fails unless they
 * change first` (`a value numeric(8,2) cannot hold`, `a value longer than 50 characters`, and for
 * text made an integer `a value code::integer fails on`, which ends `first or its USING converts
 * them`), then, when others change without failing, `; 31 more hold a fraction, which it rounds`
 * (`have more than 2 decimals`, `end in spaces past 50 characters, which it cuts`). With none
 * failing, `31 of 9,120 rows hold a fraction: the migration rounds them` (`✗` still), and with
 * neither `no row holds a value integer cannot hold (48,310 rows)` (`✓`). A line that tells rows
 * changed ends with the keys, checks, foreign keys and indexes PostgreSQL tries again over the
 * changed values (`CountedRows.checkedAgain`, as of 2026-12-20), which can fail on them: `, and can
 * fail on rates_value_key, which it checks again after` (`a_key, b_key and c_check`, and for more
 * than three `a_key, b_key, c_check and 2 more`; after rows that fail too, `, and it can fail on
 * ...`), a foreign key of another table with its table (`invoices.invoices_rate_fkey`). With none
 * failing and none changed, a check or an index that computes with the column in a narrower integer
 * than it had makes the mark `⚠`: `no row holds a value integer cannot hold (3,120 rows), but
 * jobs_size_check then computes in integer, which can overflow` (`a_check and b_idx then compute
 * in`), in the narrowest type of them. A line of rows that fail alone stays as it is, and no count
 * of them is a count of failures. An identity column whose sequence is outside the new type
 * (`FindingRows.sequenceValue`, as of 2026-12-20) fails the migration though every row fits: `✗`
 * `no row holds a value integer cannot hold (48,310 rows), but its sequence is at 3,000,000,000:
 * the migration fails unless the sequence is set lower first` (`higher` for a value below the
 * lowest the type holds), which comes before the `⚠` words; with rows failing it ends the words of
 * the rows, `2 of 48,310 rows hold a value integer cannot hold: the migration fails unless they
 * change first and its sequence, at 3,000,000,000, is set lower` (`it changes first and ...` for
 * one row).
 *
 * It never shows a row's contents, and a count never changes the verdict.
 *
 * @param record - The gate record: its environment, and its findings with their `rows`.
 * @param counted - What the count told besides the findings' `rows`, the seven maps that travel
 * together (`CountedRows`), by the finding's place among the findings.
 * @param counted.problems - The sentence of each count that failed (`failed`), as the server said
 * it, or that names what a key, a check or a foreign key lacks (`new_column`, `renamed`,
 * `not_same`, `operator_class`), or the right a scan lacked, or the table a foreign key points at
 * that the role may not read or whose row security hides rows (`no_read_right`, `row_security`), or
 * the sequence of an identity column that it may not read (`no_read_right`, as of 2026-12-20);
 * such a count with no sentence says it in general words.
 * @param counted.leafNames - The leaf table a count was not made because of (as of 2026-12-11), as
 * `schema.table`: a table with a foreign partition or child is counted over its local tables, and
 * the line names the one whose reason it tells, as a name before the reason. The reason's own words
 * are the same, whatever the leaf; none for a count of one table, and none for a partition the gate
 * does not compare (`partition_not_compared`, as of 2026-12-12), whose words in `problems` name the
 * partition and its table themselves.
 * @param counted.partitions - How many partitions the sum of a partitioned table's drop was over
 * (as of 2026-12-12), which the line says after the rows (`1,204,511 rows in 2 partitions`), as
 * for a check on a partitioned table counted over its partitions; none for any other count.
 * @param counted.tables - How many local tables the sum of a check on a plain table with a foreign
 * child was over (as of 2026-12-12), which the line says after the rows (`9,120 rows in 3 tables`);
 * none for any other count.
 * @param counted.referenced - The table each foreign key counted points at, as `schema.table`, and
 * whether the change adds it (as of 2026-12-12), which the line names; none for any other count.
 * @param counted.labels - The columns each enum label counted was read in, each with its own count,
 * or that no column holds the type or none the change keeps (as of 2026-12-18), which the line
 * names; none for any other count.
 * @param counted.checkedAgain - What PostgreSQL tries again over the converted values of each
 * narrower type counted, and what of it can overflow (as of 2026-12-20), which the line names;
 * none for any other count, and none for a count that was not made.
 * @returns The lines, none when no finding has `rows`.
 * @throws {Error} When a finding's `rows` hold neither a count nor a reason, or a count of
 * duplicates has no values, or a count of a foreign key has no table it points at, or a count of a
 * label has no columns, or a count of a narrower type has no pair of types that narrows in its
 * finding's facts: a bug in what made them.
 */
export function rowsLines(
  record: GateRecord,
  counted: Pick<
    CountedRows,
    'problems' | 'leafNames' | 'partitions' | 'tables' | 'referenced' | 'labels' | 'checkedAgain'
  >
): Line[] {
  // 1. Each finding counted, with its label (the mark, the name, the target's name for it when the
  // change renames it, and, dim, `(changed rule)` for a constraint the change replaces, as its
  // count is of the rule after the change) and what is said of it
  const { environment } = record;
  const entries = record.findings.flatMap((finding, place) => {
    const { rows } = finding;
    if (rows === null) return [];
    const where = placeOf(finding);
    const said = lineWords(
      rows,
      where,
      { environment, problem: counted.problems.get(place) },
      {
        code: finding.code,
        facts: finding.facts,
        leaf: counted.leafNames.get(place),
        partitions: counted.partitions.get(place),
        tables: counted.tables.get(place),
        referenced: counted.referenced.get(place),
        label: counted.labels.get(place),
        checkedAgain: counted.checkedAgain.get(place)
      }
    );
    const target =
      rows.nameInTarget === null
        ? []
        : say` (${asName(rows.nameInTarget)} in ${asName(environment)})`;
    const name = rows.counted === 'duplicate' ? (where.column ?? where.table) : nameOf(where);
    const changed = finding.code === 'constraint-replaced' ? [asDim(CHANGED_RULE)] : [];
    const label = [
      ' '.repeat(ROW_INDENT),
      mark(said.mark),
      ' ',
      asName(name),
      ...target,
      ...changed
    ];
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
