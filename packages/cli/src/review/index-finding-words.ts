// The words for each index finding code: one plain sentence for a developer reviewing the pull
// request

import type { IndexFinding, IndexFindingCode } from '../findings/types.ts';
import { STORED_CHANGE } from './constraint-words.ts';
import { fact } from './finding-facts.ts';
import { CODE_MARKS, type Marks } from './finding-marks.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode } from './names.ts';

// The index with its table: "`i` on `t`"
function subject(finding: IndexFinding): string {
  return `${inlineCode(finding.index)} on ${tableCode(finding.table)}`;
}

/**
 * What an index replaced says after its name: the definition before and after, or, where those
 * print the same (a column made again under its name), that only its stored form changes; then
 * what it does: a unique one fails on rows that share a value, one that stops being unique no
 * longer refuses them, any other waits for writes while it is built. A record from before
 * `uniqueBefore` was a fact holds none, and is told as if the old index was not unique. It follows
 * the index in the sentence of `index-replaced` and in its row in the tree.
 *
 * @param finding - An `index-replaced` finding.
 * @param marks - How a table and a definition are shown.
 * @returns The kind of index it is (`Unique index` or `Index`) and what happens to it, ended with
 * its stop.
 */
export function replacedRest(
  finding: IndexFinding,
  marks: Marks = CODE_MARKS
): { noun: string; rest: string } {
  // 1. What the old and new index enforced
  const unique = finding.facts.unique === true;
  const wasUnique = finding.facts.uniqueBefore === true;

  // 2. The change, as the two printed forms, or as its cause when they are the same
  const before = fact(finding, 'before');
  const after = fact(finding, 'after');
  const told =
    before === after
      ? `, because ${STORED_CHANGE}`
      : ` from ${marks.definition(before)} to ${marks.definition(after)}`;

  // 3. What it does to the rows and the table
  const noun = unique || wasUnique ? 'Unique index' : 'Index';
  let effect: string;
  if (unique) effect = 'the migration fails if two rows share a value under the new one';
  else if (wasUnique) effect = 'the database no longer refuses rows that share a value';
  else {
    effect = `unless it is built CONCURRENTLY, writes to ${marks.table(finding.table)} wait while it is built`;
  }
  return { noun, rest: `changes${told}: ${effect}.` };
}

// The sentence of an index replaced
function replaced(finding: IndexFinding): string {
  const { noun, rest } = replacedRest(finding);
  return `${noun} ${subject(finding)} ${rest}`;
}

// The sentences of the findings about an index, one function per code, held as the constraints' are
const INDEX_SENTENCES: Record<IndexFindingCode, (finding: IndexFinding) => string> = {
  'unique-index-added': (finding) =>
    `Unique index ${subject(finding)} is added: the migration fails if two rows share a value. Unless it is built CONCURRENTLY, writes to ${tableCode(finding.table)} wait while it is built.`,
  'index-added': (finding) =>
    `${finding.facts.unique === true ? 'Unique index' : 'Index'} ${subject(finding)} is added: unless it is built CONCURRENTLY, writes to ${tableCode(finding.table)} wait while it is built.`,
  'index-invalid': (finding) =>
    `Index ${subject(finding)} is INVALID: queries do not use it. If a CONCURRENTLY build failed, drop it and build it again; if it is a partitioned table's ON ONLY index, attach an index for every partition.`,
  'unique-index-removed': (finding) =>
    `Unique index ${subject(finding)} is removed: the database no longer refuses rows that share a value.`,
  'index-removed': (finding) =>
    `Index ${subject(finding)} is removed: queries that used it may get slower.`,
  'index-replaced': replaced
};

/**
 * Tells an index finding as a sentence.
 *
 * @param finding - The finding.
 * @returns The sentence, ended with its stop, on one line.
 */
export function indexFindingSentence(finding: IndexFinding): string {
  return INDEX_SENTENCES[finding.code](finding);
}
