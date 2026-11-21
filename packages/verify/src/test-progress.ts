// How far the tests have come, for the Tests line while they run, and what they came to when they
// end. Bun prints nothing of a passing test when its output isn't a terminal, so two things are
// read: the lines `bun run --workspaces` carries from each package's test script (a `(fail)` line
// for each failed test, and the `N pass` summary when a package ends), and the progress file the
// test script's setup adds a line to as each test ends (`PROGRESS_VARIABLE` in the harness). How
// many spec files have run, out of how many, is not shown yet: the harness doesn't list the files
// it runs, so there is no total to count against (as of 2026-11-21)

import { withoutControlCodes } from './plain-text.ts';
import { FAILED_TEST, PACKAGE_LINE } from './workspace-lines.ts';

// A package's summary line of how many tests passed
const PASS_COUNT = /^\s*(\d+) pass$/;
// A package's summary line of how many tests failed
const FAIL_COUNT = /^\s*(\d+) fail$/;

/** What the tests came to, from the summary each package printed when it ended. */
export interface TestResult {
  /** How many tests passed, summed over the packages. */
  passed: number;
  /** How many tests failed, summed over the packages. */
  failed: number;
  /** How many packages printed a summary: the ones that ran their tests to the end. */
  packages: number;
}

/** A reader of a test run, fed what the run writes while it runs. */
export interface TestProgress {
  /**
   * Takes some of what a stream of the run wrote; a line cut in two chunks is joined.
   *
   * @param source - Which stream it came from, as each has its own cut lines.
   * @param text - What was written, as it came.
   */
  output: (source: 'stdout' | 'stderr', text: string) => void;
  /**
   * Takes the progress file as it stands: one line for each test that ended, the name of its
   * package. A last line not yet ended is left out.
   *
   * @param text - The whole file so far.
   */
  ticks: (text: string) => void;
  /**
   * Says how far the run has come, for the Tests line while it runs.
   *
   * A failed test is subtracted only once its package prints its `(fail)` lines, at the end of its
   * run, so until then the count can include failures.
   *
   * @returns The package being tested and the tests passed so far, as
   * `@bfloo/cli · 1,367 passed`: only what this run knows, never a count remembered from an earlier
   * run; or nothing while no test has ended.
   */
  live: () => string | undefined;
  /**
   * Says what the run came to, once it has ended.
   *
   * @returns The sums of the packages' summaries.
   */
  result: () => TestResult;
}

/**
 * Writes a count with its thousands separated, as `3,176`.
 *
 * @param n - The count.
 * @returns The count in words.
 */
export function thousands(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * Says what the Tests line shows once the run has ended: the tests passed, and failed if any. A run
 * that failed with no failed test counted (a build, a file that didn't load) adds `run failed`, so
 * a count alone never reads as a pass.
 *
 * @param succeeded - Whether the test script exited 0.
 * @param result - What the packages' summaries came to.
 * @returns The words, or none when no package ended.
 */
export function testsDetail(succeeded: boolean, result: TestResult): string | undefined {
  // 1. No package ended: no count, but a failed run still says so
  const { passed, failed, packages } = result;
  const counted =
    packages === 0
      ? undefined
      : `${thousands(passed)} passed${failed > 0 ? `, ${thousands(failed)} failed` : ''}`;

  // 2. A count that stands for a failed run, with no failed test in it, gets the words
  return succeeded || failed > 0 ? counted : [counted, 'run failed'].filter(Boolean).join(', ');
}

/**
 * Starts reading a test run.
 *
 * @returns The reader, with nothing read.
 */
export function createTestProgress(): TestProgress {
  // 1. What is read so far: the lines of a stream not yet ended, the failed tests seen, how many
  // tests ended and the package of the last, and each package's summary
  const partial = { stdout: '', stderr: '' };
  let failures = 0;
  let ended = 0;
  let current: string | undefined;
  const summaries = new Map<string, { passed: number; failed: number }>();

  // 2. One line of the run: a failed test, or a number of a package's summary
  const read = (line: string) => {
    const match = PACKAGE_LINE.exec(line);
    if (match === null) {
      return;
    }
    const [, name = '', text = ''] = match;
    if (FAILED_TEST.test(text)) {
      failures += 1;
      return;
    }
    const passed = PASS_COUNT.exec(text)?.[1];
    const failed = FAIL_COUNT.exec(text)?.[1];
    if (passed !== undefined || failed !== undefined) {
      const summary = summaries.get(name) ?? { passed: 0, failed: 0 };
      summaries.set(name, {
        passed: passed === undefined ? summary.passed : Number(passed),
        failed: failed === undefined ? summary.failed : Number(failed)
      });
    }
  };

  // 3. A stream's text added to what it held, its whole lines read and its last piece kept
  const take = (source: 'stdout' | 'stderr', text: string) => {
    const lines = `${partial[source]}${text}`.split('\n');
    partial[source] = lines.pop() ?? '';
    // Colour codes would hide a line from the patterns, as `FORCE_COLOR` makes Bun colour them
    lines.map(withoutControlCodes).forEach(read);
  };

  return {
    output: take,

    ticks(text) {
      // The whole lines, each a package's folder; the count and the last one's package
      const lines = text.split('\n').slice(0, -1);
      ended = lines.length;
      current = lines.at(-1);
    },

    live() {
      // 1. Nothing to show before the first test ends
      if (current === undefined) {
        return undefined;
      }

      // 2. The tests that passed: those that ended, less the failures seen
      const passed = Math.max(0, ended - failures);
      return `${current} · ${thousands(passed)} passed`;
    },

    result() {
      // The lines left unread at the end of a stream, then the sums
      take('stdout', '\n');
      take('stderr', '\n');
      const all = [...summaries.values()];
      return {
        passed: all.reduce((sum, { passed }) => sum + passed, 0),
        failed: all.reduce((sum, { failed }) => sum + failed, 0),
        packages: all.length
      };
    }
  };
}
