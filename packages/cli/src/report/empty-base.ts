// What a report says when the base has no migrations yet and was taken as an empty database (as of
// 2026-12-23): a project's first pull request with migrations, whose base commit has none to run.
// The note is the terminal's, shared by `bfloo review` and `bfloo gate`, and stands right under the
// direction lines; the pull request comment says the same in its own note (`comment-boxes.ts`). It
// changes no result and no exit code

import { asName, say, type Words } from '@bfloo/words';

import { hung } from '../output/layout.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import type { RecordRun } from '../review/types.ts';

/**
 * The words of the note: that the base has no migrations yet, and what the run compared with
 * instead.
 *
 * @param base - The name of the commit that has none: a review's base, a gate's deployed commit.
 * @returns The sentence, as `main has no migrations yet: compared with an empty database`, the
 * name marked as a name.
 */
export function emptyBaseWords(base: string): Words {
  return say`${asName(base)} has no migrations yet: compared with an empty database`;
}

/**
 * The note of a report whose base was taken as an empty database, to stand under the direction
 * lines, a blank line before it:
 *
 * ```text
 * • main has no migrations yet: compared with an empty database
 * ```
 *
 * @param run - The record's `run`, whose `baseTakenAsEmpty` says whether the base was.
 * @param base - The name of the commit that has no migrations: a review's base, a gate's deployed
 * commit, as the report's other lines name it.
 * @returns The line, marked as a note and wrapped under its text; none when the base was not taken
 * as an empty database.
 */
export function emptyBaseLines(run: Pick<RecordRun, 'baseTakenAsEmpty'>, base: string): Line[] {
  return run.baseTakenAsEmpty ? [hung([mark('note'), ' '], emptyBaseWords(base))] : [];
}
