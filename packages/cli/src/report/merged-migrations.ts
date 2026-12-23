// What a report says of the migrations the base has that the head removed or edited (as of
// 2026-12-23). A database that ran one skips it from then on, so the replay sees no change, and
// only these words tell the reader that the file no longer does what its author means. The block
// under a verdict and the verdict's clause are the terminal's, shared by `bfloo review` and
// `bfloo gate`; the sentences are the pull request comment's too (`comment-boxes.ts`). It is a
// warning: it changes no result and no exit code

import { asName, asPath, say } from '@bfloo/words';

import { hung } from '../output/layout.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import type { RecordRun } from '../review/types.ts';
import { SHOWN_MERGED_MIGRATIONS } from './constants.ts';
import { howMany } from './plural.ts';

/** What was done to a migration the base has. */
export type MergedWay = 'removed' | 'edited';

// How far the sentences under the warning are moved in: past its mark and the space after it
const TEXT_INDENT = '  ';

// How far a file is moved in, past the sentences
const FILE_INDENT = '    ';

/**
 * What it means for a database that ran a merged migration which was then removed or edited, and
 * the way to do what its author meant.
 *
 * @param way - What was done to the migration.
 * @param count - How many there are; 1 gives the singular.
 * @returns The two sentences: `A database that ran it keeps what it did. To undo it, add a new
 * migration.` for one removed, `A database that ran it does not run it again. To change what it
 * did, add a new migration.` for one edited.
 */
export function mergedAdvice(way: MergedWay, count: number): string {
  if (way === 'removed') {
    return count === 1
      ? 'A database that ran it keeps what it did. To undo it, add a new migration.'
      : 'A database that ran them keeps what they did. To undo one, add a new migration.';
  }
  return count === 1
    ? 'A database that ran it does not run it again. To change what it did, add a new migration.'
    : 'A database that ran them does not run them again. To change what one did, add a new migration.';
}

/**
 * The files a list of merged migrations shows, the first {@link SHOWN_MERGED_MIGRATIONS}, and how
 * many more there are.
 *
 * @param paths - The files' paths.
 * @returns The paths to show, and the words for the rest: `and 14 more`, or `undefined` when all
 * are shown.
 */
export function shownMigrations(paths: readonly string[]): {
  shown: readonly string[];
  more: string | undefined;
} {
  const rest = paths.length - SHOWN_MERGED_MIGRATIONS;
  return {
    shown: paths.slice(0, SHOWN_MERGED_MIGRATIONS),
    more: rest > 0 ? `and ${rest} more` : undefined
  };
}

// The block of the migrations removed, or of those edited: the warning, the files, and what to do
function blockOf(
  way: MergedWay,
  paths: readonly string[],
  base: string,
  via: 'review' | 'gate'
): Line[] {
  // 1. The files to show, and the gate's own last sentence: the commit it deploys no longer makes
  // what the database holds
  const { shown, more } = shownMigrations(paths);
  const drift = via === 'gate' ? ' The next gate can then report drift.' : '';

  // 2. The warning, the files, and what to do
  return [
    hung(
      [mark('warn'), ' '],
      say`${howMany(paths.length, 'migration')} that ${asName(base)} has ${paths.length === 1 ? 'is' : 'are'} ${way} here`
    ),
    ...shown.map((path) => hung([FILE_INDENT], [asPath(path)])),
    ...(more === undefined ? [] : [[FILE_INDENT, more]]),
    hung([TEXT_INDENT], [`${mergedAdvice(way, paths.length)}${drift}`])
  ];
}

/**
 * The block of a report that warns of the migrations the base has and the head removed or edited,
 * one for each of the two, a blank line between them:
 *
 * ```text
 * ⚠ 1 migration that main has is removed here
 *     db/migrations/20260105120000_drop_phone.sql
 *   A database that ran it keeps what it did. To undo it, add a new migration.
 * ```
 *
 * A gate's ends with `The next gate can then report drift.` The first
 * {@link SHOWN_MERGED_MIGRATIONS} files are listed, the rest counted.
 *
 * @param run - The two lists of the record's `run`.
 * @param base - The name of the commit that has them: a review's base, a gate's deployed commit.
 * @param via - `review` or `gate`: whose report it is.
 * @returns The lines; none when no merged migration was removed or edited.
 */
export function mergedMigrationsLines(
  run: Pick<RecordRun, 'migrationsRemoved' | 'migrationsEdited'>,
  base: string,
  via: 'review' | 'gate'
): Line[] {
  const removed = run.migrationsRemoved;
  const edited = run.migrationsEdited;
  return [
    ...(removed.length === 0 ? [] : blockOf('removed', removed, base, via)),
    ...(removed.length === 0 || edited.length === 0 ? [] : [[]]),
    ...(edited.length === 0 ? [] : blockOf('edited', edited, base, via))
  ];
}

/**
 * What a pass says after its sentence when merged migrations were removed or edited, so that the
 * first line of a report never reads as if there were nothing to see.
 *
 * @param run - The two lists of the record's `run`.
 * @returns The clause: `; 1 merged migration removed`, `; 3 merged migrations edited`, or for both
 * `; 1 merged migration removed and 2 edited`; empty when there is none.
 */
export function mergedMigrationsClause(
  run: Pick<RecordRun, 'migrationsRemoved' | 'migrationsEdited'>
): string {
  // 1. None, or one of the two alone
  const removed = run.migrationsRemoved.length;
  const edited = run.migrationsEdited.length;
  if (removed === 0) {
    return edited === 0 ? '' : `; ${howMany(edited, 'merged migration')} edited`;
  }

  // 2. Those removed, and how many were edited beside them
  const beside = edited === 0 ? '' : ` and ${edited} edited`;
  return `; ${howMany(removed, 'merged migration')} removed${beside}`;
}
