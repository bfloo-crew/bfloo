// The facts a report ends with, dim: the warnings of a repository with git submodules and of a
// config a review could not read, which PostgreSQL it ran on and where its major came from, what
// was checked and what was not, the tables left out, the files written and a gate's note

import { asPath, say, type Words } from '@bfloo/words';

import { footerLines } from '../output/footer.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { configProblemsLine } from './config-notes.ts';
import { SHOWN_LEFT_OUT } from './constants.ts';
import { leftOutName, leftOutReason } from './report-words.ts';
import { checkedWords, notCheckedWords, replayedWords, submodulesWords } from './scope-words.ts';

/**
 * What a footer says beyond a record's own facts, which the command knows and the record does not
 * (as of 2026-11-25): where the replay's PostgreSQL major came from, a config it passed over, and
 * lines to end with. The record and its JSON hold none of it.
 */
export interface FooterNotes {
  /**
   * Where the major came from, in parentheses (`majorSourceWords`), put after the version;
   * left out for the default's and a gate's.
   */
  source?: Words;
  /**
   * Whether the project's config could not be used, as it has problems or can't be read, so a
   * review passed over it (`configProblemsLine`).
   */
  configProblems?: boolean;
  /** Lines to end the footer with, such as a gate's note of a config key it did not follow. */
  after?: readonly Line[];
}

/**
 * The footer of a report: for a repository with git submodules, the warning that the replay does
 * not check them out (`⚠ this repository has git submodules; …`, as of 2026-11-23), once and
 * above the rest, and under it, for a config a review could not use, the warning that it was
 * not read (`configProblemsLine`, as of 2026-11-25); the line that says which PostgreSQL it was
 * replayed on, with where the major came from when it is not the default, the two that say what
 * was checked and what was not (as of 2026-11-23), a line for each table left out (the first
 * {@link SHOWN_LEFT_OUT}, the rest counted), then a line for each file written, then the lines
 * the command ends it with, all dim but the marks of the warnings and the note.
 *
 * @param leftOut - The tables a record left out, with why.
 * @param files - What was written, as `Wrote the record to <path>.` lines.
 * @param postgresVersion - The version the replay ran on, as the server names it (`16.11`).
 * @param submodules - Whether the repository has git submodules (`ReviewRecord.submodules`).
 * @param notes - What the command adds ({@link FooterNotes}); left out: none.
 * @returns The lines: always the three of the replay and what was checked, as a report that was
 * made says them whatever its verdict, and the warnings above them when there are any.
 */
export function reportFooter(
  leftOut: readonly SnapshotLeftOut[],
  files: readonly Line[],
  postgresVersion: string,
  submodules: boolean,
  notes: FooterNotes = {}
): Line[] {
  // 1. The warnings of submodules and of a config not read, then which PostgreSQL it ran on, and
  // what was checked and what was not, first: they hold for the whole report
  const warnings: Line[] = [
    ...(submodules ? [[mark('warn'), ' ', ...submodulesWords()]] : []),
    ...(notes.configProblems === true ? [configProblemsLine()] : [])
  ];
  const scope = [
    ...warnings,
    replayedWords(postgresVersion, notes.source),
    checkedWords(),
    notCheckedWords()
  ];

  // 2. A line for each table left out, and the rest counted
  const lines = leftOut
    .slice(0, SHOWN_LEFT_OUT)
    .map((item): Line => say`Not compared: ${asPath(leftOutName(item))} (${leftOutReason(item)})`);
  const more = leftOut.length - SHOWN_LEFT_OUT;
  if (more > 0) lines.push([`and ${more} more`]);

  // 3. The files written, after them, and last what the command ends the footer with
  return footerLines([...scope, ...lines, ...files, ...(notes.after ?? [])]);
}
