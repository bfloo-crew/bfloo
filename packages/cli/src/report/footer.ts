// The facts a report ends with, dim: the warnings of a repository with git submodules and of a
// checkout that stores a token, which PostgreSQL it ran on and where its major came from, the
// references not checked, the tables left out, what was checked and what was not, the files
// written and a gate's note

import { asPath, say, type Words } from '@bfloo/words';

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { footerLines } from '../output/footer.ts';
import { urlLink } from '../output/links.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { imageNotUsedLine } from './config-notes.ts';
import { MANUAL_NOT_CHECKED_ANCHOR, SHOWN_LEFT_OUT } from './constants.ts';
import { leftOutName, leftOutReason } from './report-words.ts';
import {
  checkedWords,
  type ImageNotUsedNote,
  notCheckedWords,
  replayedWords,
  rowsNotReadWords,
  storedTokenWords,
  submodulesWords
} from './scope-words.ts';

/**
 * What a footer says beyond a record's own facts, which the command knows and the record does not
 * (as of 2026-11-25): where the replay's PostgreSQL major came from, and lines to end with. The
 * record and its JSON hold none of it.
 */
export interface FooterNotes {
  /**
   * Where the major came from, in parentheses (`majorSourceWords`), put after the version;
   * left out for the default's and a gate's.
   */
  source?: Words;
  /**
   * The image the config gave the throwaway, which bfloo started it from, put after the version
   * with where it came from (as of 2026-11-28); left out when the option, the pinned image or a
   * database given set the throwaway.
   */
  image?: string;
  /**
   * The encoding of the database the replay ran in, as the server names it, which
   * `replayedWords` says after the version unless it is the usual one (as of 2026-12-11); left
   * out: the footer says nothing of it. The record holds none of it.
   */
  encoding?: string;
  /** Lines to end the footer with, such as a gate's note of a config key it did not follow. */
  after?: readonly Line[];
  /**
   * The image the config names that the run did not use, as it replayed on the database given in
   * `BFLOO_REPLAY_DATABASE_URL` (as of 2026-11-28). The footer ends with its line, after
   * `after`'s (`imageNotUsedLine`), and the pull request comment says it in "How it was run"
   * (`runLines`, as of 2026-11-30).
   */
  imageNotUsed?: ImageNotUsedNote;
  /**
   * The variable that gives the replay a database (`BFLOO_REPLAY_DATABASE_URL`), which the pull
   * request comment's "How it was run" names where the version or the database came from it (as of
   * 2026-11-30); left out: the words say `the database given` alone.
   */
  variable?: string;
  /**
   * Set when a gate was told not to count the rows of its target (`--no-rows`, as of 2026-12-10):
   * the footer says so in one dim note line, `• Rows not read: --no-rows`, with the option as a
   * command, after the files written and before the lines the command ends with; left out: no
   * line. The record holds nothing of it, as a finding's `rows` is `null` either way.
   */
  rowsNotRead?: true;
  /**
   * Set when the checkout a gate runs in stores a git token (`storesToken`, as of 2026-12-24): the
   * footer warns of it above the rest; left out: no line.
   */
  tokenStored?: true;
}

// The note of a gate that read no rows: a note mark and its words, which the footer dims but for
// the option, which is marked as a command
function rowsNotReadLine(): Line {
  return [mark('note'), ' ', ...rowsNotReadWords()];
}

// The line of what was not checked (as of 2026-12-23): the short words, then the link to the
// section of the manual that lists every kind, at the version that made the record, a space
// between, so the link moves whole to the next line where it does not fit and no stop touches it
function notCheckedLine(version: string): Line {
  return [
    ...notCheckedWords(),
    ' ',
    urlLink(manualPage(version, MANUAL_PAGES.howItWorks, MANUAL_NOT_CHECKED_ANCHOR))
  ];
}

/**
 * The footer of a report, in groups with a blank line between two and no title over any (as of
 * 2026-11-28), in this order, each left out when it has nothing to say:
 *
 * 1. the warning of a repository with git submodules (`⚠ this repository has git submodules; …`,
 *    once and above the rest), the warning of a checkout that stores a token
 *    (`⚠ this checkout stores a git token, …`, as of 2026-12-24), then the line that says which
 *    PostgreSQL the replay ran on, with where the major came from when it is not the default;
 * 2. the references not checked, which the command drew (`gateReferencesLines`,
 *    `reviewReferencesLines`): a dim heading and the trees under it, outside the dim;
 * 3. a line for each table left out (the first {@link SHOWN_LEFT_OUT}, the rest counted);
 * 4. the two lines that say what was checked and what was not, the second short, naming four kinds
 *    and counting the rest, and ending with the link to the manual's list of them all
 *    (`notCheckedLine`, as of 2026-12-23);
 * 5. a line for each file written, then the note of a gate that read no rows (`rowsNotRead`, as of
 *    2026-12-10), then the lines the command ends the footer with, then the note of an image the
 *    run did not use.
 *
 * All is dim but the marks of the warnings and the note, the option the rows note names, the links
 * and the references' trees.
 *
 * @param leftOut - The tables a record left out, with why.
 * @param files - What was written, as `Wrote the record to <path>.` lines.
 * @param engineVersion - The version the replay ran on, as the server names it (`16.11`).
 * @param submodules - Whether the repository has git submodules (`ReviewRecord.submodules`).
 * @param references - The references not checked, already drawn, a heading line and its trees:
 * the lines `gateReferencesLines` or `reviewReferencesLines` drew; none for none.
 * @param version - The version of bfloo that made the record, whose manual the note of an unused
 * image and the line of what was not checked link to (`ReviewRecord.bflooVersion`).
 * @param notes - What the command adds ({@link FooterNotes}); left out: none.
 * @returns The lines: always the version's and the two of what was checked, as a report that was
 * made says them whatever its verdict, and the other groups when there is anything for them.
 */
export function reportFooter(
  leftOut: readonly SnapshotLeftOut[],
  files: readonly Line[],
  engineVersion: string,
  submodules: boolean,
  references: readonly Line[],
  version: string,
  notes: FooterNotes = {}
): Line[] {
  // 1. The warnings of submodules and of a stored token, then which PostgreSQL it ran on: they hold
  // for the whole report
  const warnings = [
    ...(submodules ? [submodulesWords()] : []),
    ...(notes.tokenStored === true ? [storedTokenWords()] : [])
  ];
  const replayed = footerLines([
    ...warnings.map((words): Line => [mark('warn'), ' ', ...words]),
    replayedWords(engineVersion, notes.source, notes.image, notes.encoding)
  ]);

  // 2. A line for each table left out, and the rest counted
  const lines = leftOut
    .slice(0, SHOWN_LEFT_OUT)
    .map((item): Line => say`Not compared: ${asPath(leftOutName(item))} (${leftOutReason(item)})`);
  const more = leftOut.length - SHOWN_LEFT_OUT;
  if (more > 0) lines.push([`and ${more} more`]);

  // 3. What was checked and what was not, then the files written, the note of rows not read, what
  // the command ends the footer with and last the note of an image the run did not use
  const scope = [checkedWords(), notCheckedLine(version)];
  const ending = [
    ...files,
    ...(notes.rowsNotRead === true ? [rowsNotReadLine()] : []),
    ...(notes.after ?? []),
    ...(notes.imageNotUsed === undefined ? [] : [imageNotUsedLine(notes.imageNotUsed, version)])
  ];

  // 4. The groups that have anything, a blank line between two; the references are already drawn
  // and are not dimmed again
  return [replayed, references, footerLines(lines), footerLines(scope), footerLines(ending)]
    .filter((group) => group.length > 0)
    .flatMap((group, index): Line[] => (index === 0 ? [...group] : [[], ...group]));
}
