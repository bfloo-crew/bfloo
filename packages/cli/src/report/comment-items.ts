// The items of the pull request comment (as of 2026-11-30): each finding of a record, and each
// change no finding judges, as one numbered entry of a group, with the lines that go under it,
// ordered by the schema's place in the config and then as the diff gives them

import type { Accepting } from '../acceptance/accepting.ts';
import type { Change } from '../diff/types.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { AcceptedWay, RecordChange, RecordFinding, ReviewRecord } from '../review/types.ts';
import { changeWords, findingWords } from './comment-item-words.ts';
import { ACCEPT_DANGER_FLAG, COMMENT_GROUP_ORDER } from './constants.ts';
import { markdownText, markdownWords } from './markdown-words.ts';
import { findingEntries, partitionNote } from './tree-entries.ts';
import type { CommentGroup } from './types.ts';

/** One item of a group of the comment. */
export interface CommentItem {
  /** The schema the item is listed under, which the heading over the item names. */
  schema: string;
  /** The item's words, ending with the finding's code as a link when it is a finding's. */
  text: string;
  /** The lines that go under the item, each one bullet nested in it. */
  notes: string[];
  /** The finding the item is, for the entries to copy; left out for a change. */
  finding?: RecordFinding;
  /**
   * The changes the item stands for (as of 2026-11-30): a finding's, which hold the ones it takes
   * in, or the one change of a plain item. The Equivalent SQL puts each statement under its item.
   */
  changes: readonly RecordChange[];
}

/** The items of one group of the comment, in the order the comment lists them. */
export interface CommentItems {
  /** Which group. */
  group: CommentGroup;
  /** Its items, by the schema's place in the config and then as the diff gives them. */
  items: CommentItem[];
}

/**
 * A key of a change that tells it apart from every other: all it says, the SQL included, which the
 * record writes the same for the same change wherever it is held (the record's own list, or a
 * finding's).
 *
 * @param change - The change, as the record holds it.
 * @returns The key.
 */
export function changeKey(change: Change): string {
  return JSON.stringify(change);
}

// How a danger was accepted, as the line under its item says it: the entry's file and line and the
// reason it gives, a person's text made safe (`markdownText`), or the option that accepted it
function acceptedLine(way: AcceptedWay): string {
  if (way.by === 'flag') return `Accepted by ${inlineCode(ACCEPT_DANGER_FLAG)}`;
  const { path, line, reason, new: fresh } = way.entry;
  const at = `${inlineCode(path)} line ${line}`;
  const quoted = `“${markdownText(reason)}”`;
  return fresh
    ? `Accepted in ${at}: ${quoted}`
    : `Accepted earlier, by an entry from before this pull request (${at}): ${quoted}`;
}

// A finding as an item: its words and its code as a link to its section of the findings page, then
// under it the partitions it also holds for, how it was accepted, and the notes of a near miss or
// an entry for another database
function findingItem(finding: RecordFinding, notes: readonly string[]): CommentItem {
  const { schema, sentence } = findingWords(finding);
  const way = finding.accepted;
  const partitions = partitionNote(finding);
  return {
    schema,
    text: `${sentence} [${inlineCode(finding.code)}](${finding.docs})`,
    notes: [
      ...(partitions === undefined ? [] : [markdownWords(partitions)]),
      ...(way === null ? [] : [acceptedLine(way)]),
      ...notes
    ],
    finding,
    changes: finding.changes
  };
}

// The notes under each finding's item that are not its acceptance, from the terminal's rows: a
// danger an entry nearly names, or an entry for another database names, in the terminal's words
// with every name in a code span
function notesOf(record: ReviewRecord, accepting: Accepting): Map<RecordFinding, string[]> {
  const rows = findingEntries(record.findings, {
    file: accepting.file,
    nearMisses: accepting.nearMisses,
    skipped: accepting.skipped,
    removed: accepting.removed,
    marks: CODE_MARKS,
    withoutPartitionNote: true
  });
  return new Map(
    rows.flatMap((row) =>
      row.finding === undefined ? [] : [[row.finding, (row.after ?? []).map(markdownWords)]]
    )
  );
}

// The order of the schemas the items are listed in: the config's order (the record's compared
// schemas), then any other schema in the order an item of it is first met
function schemaOrder(record: ReviewRecord, met: readonly string[]): string[] {
  const order = [...record.schemas.compared];
  for (const schema of met) if (!order.includes(schema)) order.push(schema);
  return order;
}

/**
 * Makes the groups of the comment's items from a record: Dangers, Warnings and Notes from its
 * findings, and Removed, Changed and Added from the changes no finding judges. The changes a
 * finding takes in (a key or an index dropped with its column) are told in the finding's item and
 * are no item of their own. Each group lists its items by the order of the config's schemas, and
 * inside a schema as the diff gives them; a group with no item is left out.
 *
 * @param record - The review record.
 * @param accepting - What the run tells of the accepted dangers beyond the record: the notes of a
 * near miss, and of an entry for another database ({@link Accepting}).
 * @returns The groups that have items, in the comment's order.
 */
export function commentItems(record: ReviewRecord, accepting: Accepting): CommentItems[] {
  // 1. The items of the findings, each in the group of its severity
  const notes = notesOf(record, accepting);
  const found = record.findings.map((finding) => ({
    group: finding.severity,
    item: findingItem(finding, notes.get(finding) ?? [])
  }));

  // 2. The items of the changes no finding takes in, each in the group its sign gives
  const taken = new Set(record.findings.flatMap((finding) => finding.changes.map(changeKey)));
  const plain = record.changes
    .filter((change) => !taken.has(changeKey(change)))
    .map((change) => {
      const { group, schema, sentence } = changeWords(change);
      return { group, item: { schema, text: sentence, notes: [], changes: [change] } };
    });

  // 3. The groups in the comment's order, each item by the config's order of its schema; the sort
  // is stable, so the diff's order stays inside a schema
  const all = [...found, ...plain];
  const order = schemaOrder(
    record,
    all.map(({ item }) => item.schema)
  );
  return COMMENT_GROUP_ORDER.flatMap((group): CommentItems[] => {
    const items = all
      .filter((entry) => entry.group === group)
      .map(({ item }) => item)
      .sort((a, b) => order.indexOf(a.schema) - order.indexOf(b.schema));
    return items.length === 0 ? [] : [{ group, items }];
  });
}
