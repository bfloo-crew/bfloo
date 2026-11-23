// What a report says about what the run checked and what it did not, once, for both of its texts:
// the two sentences, told from the snapshot's two lists (`snapshot/constants.ts`), the sentence
// that says which PostgreSQL the replay ran on, and the warning of a repository with git
// submodules. The terminal's footer (`report/footer.ts`) and the
// pull request comment (`report/comment.ts`) both take them from here (as of 2026-11-23)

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

/**
 * Which PostgreSQL the replay ran on, said before what was checked: the version the throwaway
 * server named, in full, so a reader knows which server judged the change.
 *
 * @param postgresVersion - The server's version as it names it, such as `16.11`.
 * @returns The words, ended with a stop: `Replayed on PostgreSQL 16.11.`
 */
export function replayedWords(postgresVersion: string): Words {
  return say`Replayed on PostgreSQL ${postgresVersion}.`;
}

/**
 * What a report says of a repository that has git submodules: the replay checks out the base and
 * the head as worktrees, which leave a submodule's folder empty, so a migration inside one is not
 * run and the pass does not speak for it. The terminal's footer puts the warning mark before it,
 * the comment's italic line its own; both say these words (as of 2026-11-23).
 *
 * @returns The words, with no stop and no mark: `this repository has git submodules; the replay
 * does not check them out, so migrations inside one are not run`.
 */
export function submodulesWords(): Words {
  return say`this repository has git submodules; the replay does not check them out, so migrations inside one are not run`;
}
