// What a report says about what the run checked and what it did not, once, for both of its texts:
// the two sentences, told from the snapshot's two lists (`snapshot/constants.ts`), the sentence
// that says which PostgreSQL the replay ran on and where its major came from, the warning of a
// repository with git submodules, the note of a config key a gate did not follow and the words of
// the schemas a run compared and did not and the headings of the references not checked. The
// terminal's footer (`report/footer.ts`) and the pull request comment (`report/comment.ts`) both
// take them from here (as of 2026-11-23)

import { asName, asPath, asTyped, joinedWords, say, type Words } from '@bfloo/words';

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
 * @param engineVersion - The server's version as it names it, such as `16.11`.
 * @param source - Where the major came from, in parentheses (`majorSourceWords`); left out for the
 * default's and a gate's, which say nothing.
 * @returns The words, ended with a stop: `Replayed on PostgreSQL 16.11.`, or `Replayed on
 * PostgreSQL 17.4 (--engine-version).`
 */
export function replayedWords(engineVersion: string, source?: Words): Words {
  return source === undefined
    ? say`Replayed on PostgreSQL ${engineVersion}.`
    : say`Replayed on PostgreSQL ${engineVersion} ${source}.`;
}

/** What a gate's note says: the major the config names for its target's database, and the target's. */
export interface GateMajorNote {
  /** The major the database's `version` says. */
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
 * The label of the schemas a run compared, before its names: `compared (2)`. The terminal's row
 * puts its mark before it (as of 2026-11-28).
 *
 * @param count - How many schemas.
 * @returns The label, plain text.
 */
export function comparedLabel(count: number): string {
  return `compared (${count})`;
}

/**
 * The label of the schemas a run did not compare: `not compared (8)`.
 *
 * @param count - How many schemas.
 * @returns The label, plain text.
 */
export function notComparedLabel(count: number): string {
  return `not compared (${count})`;
}

/**
 * What a report says beside a compared schema that none of the databases has: `in no database`.
 *
 * @returns The words, plain text.
 */
export function inNoDatabaseLabel(): string {
  return 'in no database';
}

/**
 * What a report says of a schema the config lists that is in none of the databases the run read,
 * a typo or a schema no migration makes (as of 2026-11-28): the value quoted as one that bfloo
 * could not use, the config's path marked.
 *
 * @param name - The schema, as the config lists it.
 * @returns The words, ended with a stop: `'pubic' is in bfloo/config.yaml but in none of the
 * databases: check its spelling.`
 */
export function schemaTypoWords(name: string): Words {
  return say`${asTyped(asName(name))} is in ${asPath(CONFIG_FILE)} but in none of the databases: check its spelling.`;
}

/**
 * The heading over a gate's references not checked, which lists every reference of the replayed
 * head (as of 2026-11-28).
 *
 * @param total - How many references there are, in every schema they point into.
 * @returns The words, ended with a colon: `References not checked (4), as their schemas are not
 * compared:`
 */
export function gateReferencesWords(total: number): Words {
  return say`References not checked (${String(total)}), as their schemas are not compared:`;
}

/**
 * The heading over a review's references not checked, which lists the ones the change adds and
 * counts the rest (as of 2026-11-28). A part that is zero is dropped.
 *
 * @param added - How many references the change adds.
 * @param unchanged - How many references the base already had.
 * @returns The words, with no stop: `References not checked, as their schemas are not compared: 2
 * this change adds, 18 more unchanged`, or `20 unchanged` after the colon when the change adds
 * none, or `2 this change adds` when it leaves none unchanged.
 */
export function reviewReferencesWords(added: number, unchanged: number): Words {
  const parts = [
    ...(added > 0 ? [`${added} this change adds`] : []),
    ...(unchanged > 0 ? [`${unchanged} ${added > 0 ? 'more ' : ''}unchanged`] : [])
  ];
  return say`References not checked, as their schemas are not compared: ${parts.join(', ')}`;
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
