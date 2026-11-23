// What a report says about what the run checked and what it did not, once, for both of its texts:
// the two sentences, told from the snapshot's two lists (`snapshot/constants.ts`). The terminal's
// footer (`report/footer.ts`) and the pull request comment (`report/comment.ts`) both take them
// from here (as of 2026-11-23)

import { joinedWords, say, type Words } from '@bfloo/words';

import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import type { SnapshotScopeItem } from '../snapshot/types.ts';

// A list of the words of a snapshot's kinds of things, as a sentence lists them
function wordsOf(items: readonly SnapshotScopeItem[]): Words {
  return joinedWords(items.map((item) => item.word));
}

/**
 * What the run checked: the kinds of things a snapshot reads, listed as a sentence does.
 *
 * @returns The words, ended with a stop: `Checked: tables, columns, constraints, indexes and enum
 * types.`
 */
export function checkedWords(): Words {
  return say`Checked: ${wordsOf(SNAPSHOT_CHECKED)}.`;
}

/**
 * What the run did not check: the kinds of things a snapshot does not read, listed as a sentence
 * does. A pass speaks only for what was checked, and this is what it leaves unsaid.
 *
 * @returns The words, ended with a stop: `Not checked: views, functions, triggers, sequences,
 * policies, roles, grants and rows.`
 */
export function notCheckedWords(): Words {
  return say`Not checked: ${wordsOf(SNAPSHOT_NOT_CHECKED)}.`;
}
