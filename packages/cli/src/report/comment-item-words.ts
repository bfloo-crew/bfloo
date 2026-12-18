// The words of one item of the pull request comment (as of 2026-11-30): what a finding or a change
// says, in the terminal's words (`finding-parts.ts`, `change-parts.ts`), put as a sentence that
// starts with what the item is about, the object's name in bold code, and ends with a stop. A name
// is written without its schema, which the heading over the item gives, unless it is in another
// schema than the item's

import type { Change, TableName } from '../diff/types.ts';
import { constraintNoun } from '../review/constraint-words.ts';
import type { Marks } from '../review/finding-marks.ts';
import { inlineCode } from '../review/inline-code.ts';
import { identifierText, tableText } from '../review/names.ts';
import { shownDefinition } from '../review/shown-definition.ts';
import type { RecordChange, RecordFinding } from '../review/types.ts';
import type { ConstraintKind } from '../snapshot/types.ts';
import { changeParts } from './change-parts.ts';
import { findingParts } from './finding-parts.ts';
import type { CommentGroup } from './types.ts';

/** One item's sentence and the schema it is listed under. */
export interface ItemWords {
  /** The schema the item is about, which the comment's heading over the item names. */
  schema: string;
  /** The sentence, ending with a stop, with no number and no code. */
  sentence: string;
}

// What an item is about, which decides the word that starts its sentence
type Subject =
  | { about: 'enum'; name: string }
  | { about: 'table'; name: string; partition: boolean; parent?: string }
  | { about: 'column'; table: string }
  | { about: 'constraint' | 'index'; table: string };

// The nouns a text of a table-level item may start with, longest first
const TABLE_NOUNS = ['partitioned table', 'partition', 'table'];

// The kinds of a constraint, whose nouns a constraint's text starts with
const CONSTRAINT_KINDS: readonly ConstraintKind[] = [
  'primary-key',
  'unique',
  'foreign-key',
  'check',
  'exclusion'
];

// The nouns a text of a constraint's item may start with: each kind's, as the words write it, and
// the plain word, the longest first so `unique constraint` is met before `constraint`
const CONSTRAINT_NOUNS = [
  ...CONSTRAINT_KINDS.map((kind) => constraintNoun(kind).toLowerCase()),
  'constraint'
].sort((a, b) => b.length - a.length);

// The nouns a text of an index's item may start with, longest first
const INDEX_NOUNS = ['unique index', 'index'];

// The codes of the findings that take in the keys and indexes PostgreSQL drops with a table or a
// column (`findingsOf`): what they take in is told in their sentence
const DROP_CODES = ['table-dropped', 'column-dropped'];

// The noun a text starts with, as a whole word, and the text after it; none when it starts with
// no noun of the list
function splitNoun(
  text: string,
  nouns: readonly string[]
): { noun: string; rest: string } | undefined {
  const noun = nouns.find((candidate) => text === candidate || text.startsWith(`${candidate} `));
  return noun === undefined ? undefined : { noun, rest: text.slice(noun.length).trim() };
}

// A word with its first letter capital
function capitalized(text: string): string {
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

// A name as the comment draws an object: in bold, in a code span
function bold(name: string): string {
  return `**${inlineCode(name)}**`;
}

// What a list of phrases says as a sentence does: `a`, `a and b`, `a, b and c`
function listed(items: readonly string[]): string {
  const last = items.at(-1);
  if (last === undefined || items.length === 1) return last ?? '';
  return `${items.slice(0, -1).join(', ')} and ${last}`;
}

/**
 * The marks of a schema's items: every name in a code span, a table of the schema without its
 * schema's name and a table of another schema with it, as the heading over the items names the
 * schema once.
 *
 * @param schema - The schema the items are listed under.
 * @returns The marks `findingParts` and `changeParts` take.
 */
export function marksIn(schema: string): Marks {
  return {
    table: (table) =>
      inlineCode(table.namespace === schema ? identifierText(table.name) : tableText(table)),
    text: inlineCode,
    printed: inlineCode,
    definition: shownDefinition
  };
}

// The sentence of an item from what it is about, the object under it and the words of what
// happens: the word that starts it, the object in bold and the rest
function sentenceOf(subject: Subject, object: string | null, text: string): string {
  switch (subject.about) {
    case 'enum': {
      // An enum type, or one of its labels (the text starts with the word `label`)
      if (object === null) return `Enum type ${bold(subject.name)} ${text}`;
      const rest = text.startsWith('label ') ? text.slice('label '.length) : text;
      return `Enum type ${bold(subject.name)} label ${inlineCode(object)} ${rest}`;
    }
    case 'table': {
      // A table, a partitioned table or a partition: the noun the text starts with decides which
      const split = splitNoun(text, TABLE_NOUNS);
      const noun = subject.partition ? 'partition' : (split?.noun ?? 'table');
      const of = subject.parent === undefined ? '' : ` of ${subject.parent}`;
      return `${capitalized(noun)} ${bold(subject.name)}${of} ${split?.rest ?? text}`;
    }
    case 'column': {
      // A column, named with its table
      const rest = text.startsWith('column ') ? text.slice('column '.length) : text;
      return `Column ${bold(`${subject.table}.${identifierText(object ?? '')}`)} ${rest}`;
    }
    case 'constraint':
    case 'index': {
      // A constraint or an index: its kind (the noun the text starts with), its name, its table
      const constraint = subject.about === 'constraint';
      const split = splitNoun(text, constraint ? CONSTRAINT_NOUNS : INDEX_NOUNS);
      const noun = split?.noun ?? subject.about;
      return `${capitalized(noun)} ${bold(object ?? '')} on ${inlineCode(subject.table)} ${split?.rest ?? text}`;
    }
  }
}

// The sentence with its stop: a sentence that ends with one keeps it
function stopped(sentence: string): string {
  return sentence.endsWith('.') ? sentence : `${sentence}.`;
}

// The name of the table or enum type an item is about, without its schema, quoted where it holds a
// dot
function nameOf(place: TableName): string {
  return identifierText(place.name);
}

// What the finding of a table or column dropped takes in, told after `dropped`: the constraints
// and indexes PostgreSQL drops with it, and the foreign keys of other tables that point at it
function droppedWith(finding: RecordFinding, marks: Marks): string {
  // 1. Only the findings of a drop take anything in
  if (!DROP_CODES.includes(finding.code) || 'enumType' in finding) return '';
  const own = finding.table;

  // 2. Each key or index taken in, told as what it belongs to: the table's own as `its`, another
  // table's as the foreign key of that table that points at it
  const phrases = finding.changes.flatMap((change): string[] => {
    // A partition's own keys and indexes, which the finding takes in with it (as of 2026-12-18),
    // are told by the count of its partitions
    if (
      (change.type === 'index-removed' || change.type === 'constraint-removed') &&
      finding.partitions.some(
        (one) => one.namespace === change.table.namespace && one.name === change.table.name
      )
    ) {
      return [];
    }
    if (change.type === 'index-removed') {
      return [
        `its ${change.index.unique ? 'unique index' : 'index'} ${inlineCode(change.index.name)}`
      ];
    }
    if (change.type !== 'constraint-removed') return [];
    const noun = constraintNoun(change.constraint.kind).toLowerCase();
    const name = inlineCode(change.constraint.name);
    if (change.table.namespace === own.namespace && change.table.name === own.name) {
      return [`its ${noun} ${name}`];
    }
    return [`the ${noun} ${name} of ${marks.table(change.table)} that points at it`];
  });
  return phrases.length === 0 ? '' : `, with ${listed(phrases)}`;
}

// The start of the predicate of a table dropped with partitions, `dropped with its 6 partitions`
const DROPPED_WITH_PARTITIONS = /^dropped with its \d+ partitions?/;

// A finding's predicate with what a drop takes in put after its first words, `dropped`, or
// `dropped with its 6 partitions` for a partitioned table
function withDropped(predicate: string, taken: string): string {
  if (taken === '') return predicate;
  const partitioned = DROPPED_WITH_PARTITIONS.exec(predicate)?.[0];
  if (partitioned !== undefined)
    return `${partitioned}${taken}${predicate.slice(partitioned.length)}`;
  return predicate.startsWith('dropped')
    ? `dropped${taken}${predicate.slice('dropped'.length)}`
    : `${predicate}${taken}`;
}

// The partitioned table a dropped table was a partition of, from the removal its finding takes in
// (as of 2026-11-30); none for a table that was no partition or a finding of another code
function droppedParent(finding: RecordFinding): TableName | undefined {
  if (finding.code !== 'table-dropped' || 'enumType' in finding) return undefined;
  const { table } = finding;
  for (const change of finding.changes) {
    if (
      change.type === 'table-removed' &&
      change.table.namespace === table.namespace &&
      change.table.name === table.name
    ) {
      return change.parent;
    }
  }
  return undefined;
}

// What a finding is about: an enum type, a constraint or an index of a table, a column, or the
// table itself, a partition for the codes about partitions and for a partition dropped (told with
// the table it was a partition of)
function findingSubject(finding: RecordFinding, marks: Marks): Subject {
  if ('enumType' in finding) return { about: 'enum', name: nameOf(finding.enumType) };
  if ('constraint' in finding) return { about: 'constraint', table: nameOf(finding.table) };
  if ('index' in finding) return { about: 'index', table: nameOf(finding.table) };
  if (finding.column !== null) return { about: 'column', table: nameOf(finding.table) };
  const parent = droppedParent(finding);
  return {
    about: 'table',
    name: nameOf(finding.table),
    partition: finding.code.startsWith('partition-') || parent !== undefined,
    ...(parent === undefined ? {} : { parent: marks.table(parent) })
  };
}

/**
 * Tells a finding as the comment's item: its sentence, in the terminal's words, and the schema it
 * is listed under. A table or column is told as `Column **`orders.note`** dropped: its data is
 * lost`, a constraint or an index as `Unique index **`ticks_idx`** on `ticks` added: …`, an enum
 * type's label as `Enum type **`order_status`** label `new` removed: …`, a partition as
 * `Partition **`ticks_2026_11`** of `ticks` changes its bounds …`. The keys and indexes a dropped
 * table or column takes with it are told after `dropped` (`dropped, with its index `orders_note_idx`:
 * its data is lost`), and a foreign key of another table that points at it too.
 *
 * @param finding - The finding, as the record holds it.
 * @returns The sentence, ending with a stop, and its schema.
 */
export function findingWords(finding: RecordFinding): ItemWords {
  // 1. The schema, and the words of the finding with the names shown as that schema's items show
  const schema = 'enumType' in finding ? finding.enumType.namespace : finding.table.namespace;
  const marks = marksIn(schema);
  const parts = findingParts(finding, marks);

  // 2. What a drop takes in, then the sentence
  const predicate = withDropped(parts.predicate, droppedWith(finding, marks));
  const subject = findingSubject(finding, marks);
  return { schema, sentence: stopped(sentenceOf(subject, parts.object, predicate)) };
}

// The table or enum type a change is about, by the name it has after the change
function placeOf(change: Change): TableName {
  switch (change.type) {
    case 'table-renamed':
    case 'table-moved':
    case 'enum-renamed':
    case 'enum-moved':
      return change.after;
    case 'enum-added':
    case 'enum-removed':
    case 'enum-label-added':
    case 'enum-label-removed':
    case 'enum-label-renamed':
    case 'enum-labels-reordered':
      return change.enumType;
    default:
      return change.table;
  }
}

// What a change is about, as a finding's is: an enum type or one of its labels, a constraint or an
// index of a table, a column, or the table itself (a partition for the changes about partitions,
// and for a table added or removed that is one, told with the table it is a partition of)
function changeSubject(change: Change, marks: Marks): Subject {
  const name = nameOf(placeOf(change));
  if (change.type.startsWith('enum-')) return { about: 'enum', name };
  if (change.type.startsWith('constraint-')) return { about: 'constraint', table: name };
  if (change.type.startsWith('index-')) return { about: 'index', table: name };
  if (change.type.startsWith('column-')) return { about: 'column', table: name };
  if (
    (change.type === 'table-added' || change.type === 'table-removed') &&
    change.parent !== undefined
  ) {
    return { about: 'table', name, partition: true, parent: marks.table(change.parent) };
  }
  return { about: 'table', name, partition: change.type.startsWith('partition-') };
}

/**
 * Tells a change no finding judges as the comment's item, in the words of `changeParts` put as a
 * finding's are: `Table **`positions`** added.`, `Column **`trades.maker_side`** added (`ref.side`).`
 *
 * @param change - The change, as the record holds it.
 * @returns The sentence, ending with a stop, the schema it is listed under, and the group it is
 * in: `added` for a change that adds something, `removed` for one that removes something,
 * `changed` for the rest.
 */
export function changeWords(change: RecordChange): ItemWords & { group: CommentGroup } {
  // 1. The schema, and the words of the change with the names shown as that schema's items show
  const schema = placeOf(change).namespace;
  const marks = marksIn(schema);
  const parts = changeParts(change, marks);

  // 2. The sentence, and the group the sign puts the change in
  const subject = changeSubject(change, marks);
  const group = parts.sign === '+' ? 'added' : parts.sign === '-' ? 'removed' : 'changed';
  return { schema, sentence: stopped(sentenceOf(subject, parts.object, parts.text)), group };
}
