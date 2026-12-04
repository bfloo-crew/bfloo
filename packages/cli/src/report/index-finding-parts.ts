// The words of each index finding code for a report's rows: what happens to the index, without its
// name or its table (the row shows the name, the table is its group), its table and definitions
// shown as the given marks show them (plain for the terminal's tree, in code spans for the
// comment). Its full sentence for the record is `review/index-finding-words.ts`'s

import type { IndexFinding, IndexFindingCode } from '../findings/types.ts';
import type { Marks } from '../review/finding-marks.ts';
import { builtEffect, replacedRest } from '../review/index-finding-words.ts';
import { unstopped } from './plain-marks.ts';

// What an index replaced says: its kind, and what happens to it
function replacedPredicate(finding: IndexFinding, marks: Marks): string {
  const { noun, rest } = replacedRest(finding, marks);
  return `${noun.toLowerCase()} ${unstopped(rest)}`;
}

// The predicates of the findings about an index, one function per code, held as the constraints'
// are
const INDEX_PREDICATES: Record<IndexFindingCode, (finding: IndexFinding, marks: Marks) => string> =
  {
    'unique-index-added': (finding, marks) =>
      `unique index added: the migration fails if two rows share a value. ${builtEffect(marks.table(finding.table), true)}`,
    'index-added': (finding, marks) =>
      `${finding.facts.unique === true ? 'unique index' : 'index'} added: ${builtEffect(marks.table(finding.table))}`,
    'index-invalid': () =>
      "index is INVALID: queries do not use it. If a CONCURRENTLY build failed, drop it and build it again; if it is a partitioned table's ON ONLY index, attach an index for every partition",
    'unique-index-removed': () =>
      'unique index removed: the database no longer refuses rows that share a value',
    'index-removed': () => 'index removed: queries that used it may get slower',
    'index-replaced': replacedPredicate
  };

/**
 * Tells what happens to an index, as a report's text beside its name.
 *
 * @param finding - The finding.
 * @param marks - How the table and the definitions in it are shown: plain for the terminal's tree,
 * in code spans for the comment.
 * @returns The predicate, such as `index added: if it is not built CONCURRENTLY, writes to users
 * wait until it is done`, without the index's name or a closing stop.
 */
export function indexPredicate(finding: IndexFinding, marks: Marks): string {
  return INDEX_PREDICATES[finding.code](finding, marks);
}
