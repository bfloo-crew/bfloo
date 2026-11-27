// Test only: how the test script (run.ts) tells that a lane's `bun test` ran to its end. A test
// that calls `process.exit(0)` ends the lane's `bun test` with exit code 0 and no summary, the files
// after it never run, and without this check the run passes (runner/lane-end.unit.spec.ts,
// run.integration.spec.ts)

import { withoutEscapes } from '@bfloo/terminal';

// The summary Bun prints when it ran the lane to its end, whether the tests passed or not, in the
// output's lines: `Ran 3 tests across 4 files.`, the files' count captured (as of 2026-11-27, Bun
// 1.4.4)
const SUMMARY_LINE = /^Ran \d+ tests? across (\d+) files?\./gm;

// What Bun prints instead when the test name pattern matches no test in any file of the lane, which
// ends with exit code 0 only under `--pass-with-no-tests`, the flag the script adds to a pattern:
// `error: regex "x" matched 0 tests. Searched 4 files (skipping 3 tests)`, the files' count
// captured (as of 2026-11-27, Bun 1.4.4)
const FILTERED_LINE = /^error: .*matched 0 tests\. Searched (\d+) files? \(skipping \d+ tests?\)/gm;

/**
 * Says whether a lane's `bun test` ended without having run the lane to its end, which is how a
 * test that calls `process.exit(0)` shows: Bun then exits with 0 and prints no summary, and the
 * files after the test never run. A lane ran to its end when its output holds Bun's summary line
 * (`Ran N tests across M files.`), or, when the test name pattern matched nothing in the lane, the
 * line that says so (`matched 0 tests. Searched M files (…)`), counting as many files as the lane
 * was given. Every such line in the output is read, so a line a test printed itself with another
 * count neither ends the lane nor hides Bun's own; a test that prints a line with the right count
 * and then exits is not caught.
 *
 * @param exitCode - The code `bun test` ended with. Only 0 can be an early end: any other code is
 *   already a failure, and the check leaves it as it is.
 * @param output - What the lane wrote on both streams, which may hold colour codes.
 * @param fileCount - How many spec files the lane was given.
 * @returns True when the code is 0 and the output holds neither line for `fileCount` files.
 */
export function endedEarly(exitCode: number, output: string, fileCount: number): boolean {
  // 1. A lane that failed already says so, and a lane's code is only ever turned from 0 to 1
  if (exitCode !== 0) {
    return false;
  }

  // 2. The counts of files on every line Bun's end of a lane writes, found with no colour codes in
  // the way; a test may have printed such a line too, so all of them are read
  const plain = withoutEscapes(output);
  const counts = [...plain.matchAll(SUMMARY_LINE), ...plain.matchAll(FILTERED_LINE)].map(
    (line) => line[1]
  );

  // 3. A lane with a line for its own count of files ran to its end
  return !counts.includes(String(fileCount));
}
