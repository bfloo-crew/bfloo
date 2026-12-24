// What a report says about what the run checked and what it did not, for the terminal's texts of
// `bfloo review` and `bfloo gate`: the two sentences, told from the snapshot's two lists
// (`snapshot/constants.ts`), the sentence that says which PostgreSQL the replay ran on and where
// its major came from, the warnings of a repository with git submodules and of a checkout that
// stores a token, the note of a config key a gate did not follow, the note of a gate that read no
// rows and the words of the schemas a run compared and did not and the headings of the references
// not checked. The terminal's footer (`report/footer.ts`) takes them from here (as of 2026-11-23);
// the pull request comment words them in its own parts (`comment-checked.ts`, `comment-run.ts`,
// as of 2026-11-30)

import {
  asCommand,
  asKey,
  asName,
  asPath,
  asTyped,
  asVariable,
  joinedWords,
  say,
  type Words
} from '@bfloo/words';

import { CONFIG_FILE } from '../project/constants.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import type { SnapshotScopeItem } from '../snapshot/types.ts';
import { NO_ROWS_FLAG, NOT_CHECKED_NAMED, USUAL_ENCODING } from './constants.ts';
import { wordFor } from './plural.ts';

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
 * The kinds of things a snapshot reads, listed as a sentence does and with no label, which a
 * verdict says what it speaks for with (as of 2026-11-30).
 *
 * @returns The words, with no stop: `tables, columns, constraints, indexes and enum types`.
 */
export function checkedKindsWords(): Words {
  return wordsOf(SNAPSHOT_CHECKED);
}

/**
 * What the run did not check, short (as of 2026-12-23): four of the kinds a snapshot does not read
 * (`NOT_CHECKED_NAMED`) and how many others there are, counted from `SNAPSHOT_NOT_CHECKED`. A pass
 * speaks only for what was checked, and this is what it leaves unsaid. The whole list is in the
 * record's `not_checked`, the pull request comment and the manual, which the footer's line links
 * to (`reportFooter`); what each kind covers is said there, never here.
 *
 * @returns The words, ended with a colon, as a link follows them: `Not checked: functions,
 * triggers, views, grants and 25 other kinds:`
 */
export function notCheckedWords(): Words {
  const others = SNAPSHOT_NOT_CHECKED.length - NOT_CHECKED_NAMED.length;
  return say`Not checked: ${joinedWords([...NOT_CHECKED_NAMED, `${others} other ${wordFor(others, 'kind')}`])}:`;
}

/**
 * Which PostgreSQL the replay ran on, said before what was checked: the version the throwaway
 * server named, in full, so a reader knows which server judged the change, and, when the major
 * was not the default, where it came from (as of 2026-11-25).
 *
 * @param engineVersion - The server's version as it names it, such as `16.11`.
 * @param source - Where the major came from, in parentheses (`majorSourceWords`); left out for the
 * default's and a gate's, which say nothing.
 * @param image - The image the config gave the throwaway, which bfloo started it from (as of
 * 2026-11-28); left out when the option or the pinned image did, or a database was given, which
 * say nothing.
 * @param encoding - The encoding of the database the replay ran in, as the server names it (as of
 * 2026-12-11), so a reader knows the constants were compared in the bytes of the target's own;
 * the words say nothing of {@link USUAL_ENCODING} or of none given.
 * @returns The words, ended with a stop: `Replayed on PostgreSQL 16.11.`, `Replayed on
 * PostgreSQL 17.4 (--engine-version).`, `Replayed on PostgreSQL 16.16, in the encoding LATIN1.`,
 * or `Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image
 * supabase/postgres:17.12.0.002 (bfloo/config.yaml).`
 */
export function replayedWords(
  engineVersion: string,
  source?: Words,
  image?: string,
  encoding?: string
): Words {
  // 1. The version, with where its major came from when something chose it, then the encoding
  // when the database is in another than UTF8
  const version =
    source === undefined
      ? say`PostgreSQL ${engineVersion}`
      : say`PostgreSQL ${engineVersion} ${source}`;
  const where =
    encoding === undefined || encoding === USUAL_ENCODING
      ? version
      : say`${version}, in the encoding ${encoding}`;

  // 2. The image, only when the config gave it: its name, then where it came from
  return image === undefined
    ? say`Replayed on ${where}.`
    : say`Replayed on ${where}, on the image ${asName(image)} (${asPath(CONFIG_FILE)}).`;
}

/** What a note says of an image the config names that the run did not use. */
export interface ImageNotUsedNote {
  /** The image the config names. */
  image: string;
  /** The databases whose `image` it is, in the config's order. */
  databases: readonly string[];
  /** The variable that gave the database the run used (`BFLOO_REPLAY_DATABASE_URL`). */
  variable: string;
}

/**
 * What a run says when the config names an image for the databases it replays and the run
 * replayed on the database given in `BFLOO_REPLAY_DATABASE_URL`, which no image started (as of
 * 2026-11-28).
 *
 * @param note - The image and the databases that name it ({@link ImageNotUsedNote}).
 * @returns The words, with a stop and no mark: `bfloo/config.yaml names the image
 * supabase/postgres:17.12.0.002 for main; the run used the database given in
 * BFLOO_REPLAY_DATABASE_URL, so the image was not used.`
 */
export function imageNotUsedWords(note: ImageNotUsedNote): Words {
  const names = joinedWords(note.databases.map((name) => asName(name)));
  return say`${asPath(CONFIG_FILE)} names the image ${asName(note.image)} for ${names}; the run used the database given in ${asVariable(note.variable)}, so the image was not used.`;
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
 * What a gate says when `--no-rows` kept it from counting the rows of its target (as of
 * 2026-12-10): which option did it, as a command.
 *
 * @returns The words, with no stop and no mark: `Rows not read: --no-rows`.
 */
export function rowsNotReadWords(): Words {
  return say`Rows not read: ${asCommand(NO_ROWS_FLAG)}`;
}

/**
 * The label of the schemas a run compared, before its names: `compared (2)`. The terminal's row
 * puts its mark before it (as of 2026-11-28). The count is of the listed schemas, those in no
 * database among them, as the texts show them all.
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
 * The label of the schemas a pull request took off the config's list (as of 2026-12-24): `taken
 * off (1)`.
 *
 * @param count - How many schemas.
 * @returns The label, plain text.
 */
export function takenOffLabel(count: number): string {
  return `taken off (${count})`;
}

/**
 * What a report says beside a listed schema that none of the databases has (the record's
 * `notFound`): `in no database`.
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
 * run and the pass does not speak for it. The terminal's footer puts the warning mark before it
 * (as of 2026-11-23); the pull request comment says it as a line of `Not checked` and a warning
 * box for the submodules a pull request moves (as of 2026-11-30).
 *
 * @returns The words, with no stop and no mark: `this repository has git submodules; the replay
 * does not check them out, so migrations inside one are not run`.
 */
export function submodulesWords(): Words {
  return say`this repository has git submodules; the replay does not check them out, so migrations inside one are not run`;
}

/**
 * What a gate says of a checkout whose git settings store a token (`storesToken`, as of
 * 2026-12-24): the team's commands run as the same user, so they can read it. The terminal's
 * footer puts the warning mark before it.
 *
 * @returns The words, with no stop and no mark: `this checkout stores a git token, which your
 * commands can read; its checkout step leaves it out with persist-credentials: false`.
 */
export function storedTokenWords(): Words {
  return say`this checkout stores a git token, which your commands can read; its checkout step leaves it out with ${asKey('persist-credentials: false')}`;
}
