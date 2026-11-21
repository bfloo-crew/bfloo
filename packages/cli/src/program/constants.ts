// What the help of `bfloo` itself says, and where the manual is: the settings of `help.ts`

import type { ExitCodeMeaning } from './types.ts';

/**
 * The page of the manual that opens it, the one `bfloo --help` links (in `MANUAL_FOLDER`, as a
 * command's help links its own page, `review.md` for `bfloo review`).
 */
export const MANUAL_INDEX = 'README.md';

/**
 * What `bfloo` is, in one line after `bfloo:` at the top of its help: the manual's opening
 * (`manual/cli/README.md`), in the voice of a command's summary.
 */
export const BFLOO_SUMMARY = "review a pull request's database migrations, and gate a deploy";

/** The calls `bfloo --help` gives as examples: the first thing to do, and where to start. */
export const BFLOO_EXAMPLES: readonly string[] = [
  'bfloo review --base main --migrate "npx drizzle-kit migrate"',
  'bfloo init'
];

/**
 * What the codes `bfloo` ends with mean, as `bfloo --help` says them on one line (the crash's `3`
 * is left out, as in every command's help). `exit-codes.md` tells them whole.
 */
export const BFLOO_EXIT_CODES: readonly ExitCodeMeaning[] = [
  [0, 'done'],
  [1, 'a problem or a no'],
  [2, 'a wrong call'],
  [4, 'a review or gate could not be made']
];
