// What a report says about what the run checked and what it did not, once, for both of its texts:
// the two sentences, told from the snapshot's two lists (`snapshot/constants.ts`), the sentence
// that says which PostgreSQL the replay ran on and where its major came from, the warning of a
// repository with git submodules, the warning of a config a review could not read and the note of
// a config key a gate did not follow. The terminal's footer (`report/footer.ts`) and the
// pull request comment (`report/comment.ts`) both take them from here (as of 2026-11-23)

import { asCommand, asName, asPath, joinedWords, say, type Words } from '@bfloo/words';

import { CONFIG_FILE } from '../project/constants.ts';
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
 * server named, in full, so a reader knows which server judged the change, and, when the major
 * was not the default, where it came from (as of 2026-11-25).
 *
 * @param postgresVersion - The server's version as it names it, such as `16.11`.
 * @param source - Where the major came from, in parentheses (`majorSourceWords`); left out for the
 * default's and a gate's, which say nothing.
 * @returns The words, ended with a stop: `Replayed on PostgreSQL 16.11.`, or `Replayed on
 * PostgreSQL 17.4 (--postgres-version).`
 */
export function replayedWords(postgresVersion: string, source?: Words): Words {
  return source === undefined
    ? say`Replayed on PostgreSQL ${postgresVersion}.`
    : say`Replayed on PostgreSQL ${postgresVersion} ${source}.`;
}

/**
 * What a review says when the project's config has problems or can't be read, and it passes over
 * it (as of 2026-11-25): the keys it holds, such as a database's `postgres_version`, were not read, so a run
 * may not have replayed as the config says. The terminal's footer puts the warning mark before it
 * and the link after; the comment's italic line does the same in its own way.
 *
 * @returns The words, with a stop and no mark: `bfloo/config.yaml has problems, so it was not
 * read: run bfloo to see them.`
 */
export function configProblemsWords(): Words {
  return say`${asPath(CONFIG_FILE)} has problems, so it was not read: run ${asCommand('bfloo')} to see them.`;
}

/** What a gate's note says: the major the config names for its target's database, and the target's. */
export interface GateMajorNote {
  /** The major the database's `postgres_version` says. */
  configured: number;
  /** The major the target runs, which the gate replayed on. */
  running: number;
  /** The database's name in the config. */
  database: string;
  /** The target's environment, which the words call the database's server by. */
  environment: string;
}

/**
 * What a gate says when the config names another PostgreSQL major for its target's database than
 * the one the target runs: the gate replays on the target's, as it always does, and says so (as
 * of 2026-11-25).
 *
 * @param note - What the config says and the target runs ({@link GateMajorNote}).
 * @returns The words, with a stop and no mark: `bfloo/config.yaml says PostgreSQL 17 for main;
 * production runs 16, which the gate replayed on.`
 */
export function gateMajorNoteWords(note: GateMajorNote): Words {
  const { configured, running, database, environment } = note;
  return say`${asPath(CONFIG_FILE)} says PostgreSQL ${String(configured)} for ${asName(database)}; ${asName(environment)} runs ${String(running)}, which the gate replayed on.`;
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
