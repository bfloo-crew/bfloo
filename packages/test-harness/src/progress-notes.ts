// Test only: the one writer of `verify`'s progress file (PROGRESS_VARIABLE), which the test script
// (run.ts) and every spec file's setup (setup.ts) add their lines through: the one place that reads
// the variable, once as it loads, and the one place that knows a line's form (as of 2026-11-27)

import { appendFileSync } from 'node:fs';

import {
  PROGRESS_FAILURE_LOG,
  PROGRESS_FAILURES,
  PROGRESS_FILE,
  PROGRESS_FILES,
  PROGRESS_LANE,
  PROGRESS_TEST,
  PROGRESS_VARIABLE
} from './harness-env.ts';

/** What a progress line can say happened: one of the `PROGRESS_` words of `harness-env.ts`. */
export type ProgressWord =
  | typeof PROGRESS_FAILURE_LOG
  | typeof PROGRESS_FAILURES
  | typeof PROGRESS_FILE
  | typeof PROGRESS_FILES
  | typeof PROGRESS_LANE
  | typeof PROGRESS_TEST;

// The progress file `verify` named, read once as the module loads, as a test may change the
// environment after: none when `verify` did not ask
const progressFile = process.env[PROGRESS_VARIABLE];

/**
 * Says whether `verify` asked for progress lines: whether {@link PROGRESS_VARIABLE} named a file
 * when this module loaded. The setup asks before it reads its package's name, so a run `verify` did
 * not start reads nothing.
 *
 * @returns `true` when {@link noteProgress} would write.
 */
export function progressAsked(): boolean {
  return progressFile !== undefined;
}

/**
 * Adds one line to the progress file, when `verify` asked for it: the package's name, a tab, the
 * word, and, when there is a value, a tab and the value, then a newline. The line is one short
 * append in one call, which holds whole at the end of the file on the systems the specs run on
 * (held by `progress-notes.integration.spec.ts`), so the lines of the test script and of spec files
 * running in other processes, and of other packages' test scripts running at the same time, do not
 * mix.
 *
 * @param name - The package's name, such as `@bfloo/cli`.
 * @param word - What happened.
 * @param value - What goes with the word, such as a number of files or a path, holding no tab and
 * no newline, which would break the line; left out for a word that has none.
 */
export function noteProgress(name: string, word: ProgressWord, value?: string): void {
  // 1. Nothing to write when `verify` did not ask
  if (progressFile === undefined) {
    return;
  }

  // 2. The whole line in one append
  appendFileSync(progressFile, `${name}\t${word}${value === undefined ? '' : `\t${value}`}\n`);
}
