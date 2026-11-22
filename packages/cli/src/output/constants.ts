// The settings of what bfloo prints: the limits on how much of one thing it shows, and the exit
// codes: every code of a run's outcome, those of the signals, and that of a run not made; and what
// every output is drawn with: its marks, and the spaces between its parts

import { MARKS } from '@bfloo/terminal';

/**
 * Every code a run's own outcome can exit with, the list `ExitCode` is made from (its doc tells
 * what each means). The manual's `exit-codes.md` lists the same codes, and a spec holds the two
 * together (`output/exit-codes-docs.unit.spec.ts`).
 */
export const EXIT_CODES = [0, 1, 2, 3, 4] as const;

/**
 * The signals that cut a run short, each with the exit code a shell gives it, 128 and its number.
 * The entry point exits with these, and `exit-codes.md` lists them.
 */
export const SIGNAL_EXIT_CODES = [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129]
] as const;

/**
 * The exit code of a `bfloo review` or `bfloo gate` that could not be made (as of 2026-11-19): the
 * run could not be completed (a verdict may still have been printed, when only a file could not be
 * written), so a pipeline tells it from a verdict of no (`1`). The one place that spells it;
 * `refusal` and `withoutConfig` use it.
 */
export const COULD_NOT_BE_MADE = 4;

/**
 * The most problems of one file shown in full; past them, the rest are counted on a last line. A
 * hostile or mangled file can hold thousands, and the first ones are where to start.
 */
export const SHOWN_PROBLEMS = 20;

/**
 * The five marks every command's output is drawn with, one meaning each, the same in every
 * command (as of 2026-11-20): the glyph, which style paints it, and what it says. The glyphs of
 * four are the spinner's (`MARKS`, in `@bfloo/terminal`), so a step that ran and a line that
 * reports it read the same.
 *
 * | Key    | Mark | Style     | Means                                           |
 * | ------ | ---- | --------- | ----------------------------------------------- |
 * | `fail` | ✗    | `fail`    | A failure, or a danger                          |
 * | `warn` | ⚠    | `warn`    | A warning                                       |
 * | `note` | •    | `note`    | A note: information, nothing to do              |
 * | `ok`   | ✓    | `succeed` | Fine                                            |
 * | `skip` | –    | `skip`    | Not applicable, or skipped (gray, as the spinner's) |
 */
export const OUTPUT_MARKS = {
  fail: { glyph: MARKS.fail.mark, style: 'fail' },
  warn: { glyph: MARKS.warn.mark, style: 'warn' },
  note: { glyph: '•', style: 'note' },
  ok: { glyph: MARKS.succeed.mark, style: 'succeed' },
  skip: { glyph: MARKS.skip.mark, style: 'skip' }
} as const;

/**
 * The folder of the user manual on GitHub, with its closing slash, until the manual has a site
 * (as of 2026-11-21): every link to a page of `manual/cli/` is this and the page's name, so one
 * line moves them all when the manual does (`CONFIG_DOCS`, `FINDINGS_DOCS`, the help's `Manual`
 * line). It sits here because the areas that name a page (`config`, `review`, `program`) may all
 * import `output`.
 */
export const MANUAL_FOLDER = 'https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/';

/** The arrow between where a change starts and where it ends (`directionLines`). */
export const CHANGE_ARROW = '──▶';

/** The sign between two things that should be the same and are not: drift (`directionLines`). */
export const DRIFT_SIGN = '≠';

/** The word between two things that are the same: `production matches main` (`directionLines`). */
export const MATCH_WORD = 'matches';

/** The spaces between one count and the next on a line of counts (`countsLine`). */
export const COUNTS_GAP = 3;

/**
 * The spaces between a column's names and the texts after them: a tree's, a numbered list's
 * commands and an error block's field labels.
 */
export const COLUMN_GAP = 3;

/**
 * What a tree's branches are drawn with, each three columns wide: `middle` before a node that has
 * a sibling after it, `last` before the last one; and the guide that goes on under them, `open`
 * under a `middle` branch, where the next sibling's branch will come, `closed` under a `last`.
 */
export const TREE_BRANCHES = {
  middle: '├─ ',
  last: '└─ ',
  open: '│  ',
  closed: '   '
} as const;

/** The columns a mark and the space after it take, in a tree whose nodes have marks. */
export const MARK_SLOT_WIDTH = 2;

/** The words a next step begins with (`nextStep`). */
export const NEXT_WORD = 'Next';

/** What each line of a tool's output starts with, in an error block: the block's left edge. */
export const OUTPUT_EDGE = '│ ';

/** The spaces an error block's fields, output and next step are indented by. */
export const ERROR_INDENT = 2;
