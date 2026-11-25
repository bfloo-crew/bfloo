// How far the tests have come, for the Tests line while they run, and what they came to when they
// end. Bun prints nothing of a passing test when its output isn't a terminal, so two things are
// read: the lines `bun run --workspaces` carries from each package's test script (a `(fail)` line
// for each failed test, and the `N pass` summary when a lane of a package ends), and the progress
// file the test script and its setup add lines to (`PROGRESS_VARIABLE` in the harness): the
// package's name, a tab and `files`, a tab and a number as a run starts, which says how many spec
// files the lanes of all passes will run, then `test` as each test ends and `file` as each spec
// file ends, and, when a run failed, `failure-log` and the path of its log (as of 2026-11-23). The
// files done are counted against the sum of the numbers announced, so the total is the run's own
// (as of 2026-11-21)

import { withoutControlCodes } from './plain-text.ts';
import {
  TEST_PROGRESS_FAILURE_LOG,
  TEST_PROGRESS_FILE,
  TEST_PROGRESS_FILES,
  TEST_PROGRESS_TEST
} from './test-notes.ts';
import { FAILED_TEST, PACKAGE_LINE } from './workspace-lines.ts';

// A package's summary line of how many tests passed
const PASS_COUNT = /^\s*(\d+) pass$/;
// A package's summary line of how many tests failed
const FAIL_COUNT = /^\s*(\d+) fail$/;

/** What the tests came to, from the summaries each package printed when its lanes ended. */
export interface TestResult {
  /** How many tests passed, summed over the packages and their lanes. */
  passed: number;
  /** How many tests failed, summed over the packages and their lanes. */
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
   * Takes the progress file as it stands: a line for the files a package's run will run (the
   * package's name, `files` and their number, the lanes' of all passes, as the run starts), for
   * each test that ended (the name and `test`) and for each spec file that ended (the name and
   * `file`), the fields separated by a tab. A last line not yet ended is left out.
   *
   * @param text - The whole file so far.
   */
  ticks: (text: string) => void;
  /**
   * Says where the logs of the failed runs are, from the lines the progress file holds for them
   * (the package's name, `failure-log` and the log's path), as of the last {@link ticks}.
   *
   * @returns The paths, in the order the runs wrote them; none when no run failed.
   */
  failureLogs: () => string[];
  /**
   * Says how far the run has come, for the Tests line while it runs.
   *
   * A failed test is subtracted only once its package prints its `(fail)` lines, at the end of its
   * run, so until then the count can include failures.
   *
   * @returns The package being tested, the tests passed so far and the spec files done out of the
   * package's total, as `@bfloo/cli · 1,367 passed · 42 of 127 files`: only what this run knows,
   * never a count remembered from an earlier run, and no files part before the test script has
   * announced its files; or nothing while the progress file is empty. A spec file that fails to
   * load never runs its `afterAll`, so it is never counted as done and the count can stay below
   * the total at the end of a run.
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
  // tests ended and the package of the last line of the progress file, the files each package
  // announced and finished, and each package's summaries added up
  const partial = { stdout: '', stderr: '' };
  let failures = 0;
  let ended = 0;
  let current: string | undefined;
  const filesAnnounced = new Map<string, number>();
  const filesEnded = new Map<string, number>();
  let logs: string[] = [];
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
    // A package prints one summary for each lane it ran, so they are added up
    if (passed !== undefined || failed !== undefined) {
      const summary = summaries.get(name) ?? { passed: 0, failed: 0 };
      summaries.set(name, {
        passed: summary.passed + Number(passed ?? 0),
        failed: summary.failed + Number(failed ?? 0)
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
      // 1. The whole lines of the file, read afresh as it stands
      const lines = text.split('\n').slice(0, -1);
      ended = 0;
      current = undefined;
      filesAnnounced.clear();
      filesEnded.clear();
      logs = [];

      // 2. Each line: the package, what happened, and for a run that started, how many files, or
      // for one that failed, where its log is
      for (const line of lines) {
        const [name, what, value] = line.split('\t');
        if (name === undefined || name === '') {
          continue;
        }
        current = name;
        if (what === TEST_PROGRESS_FAILURE_LOG && value !== undefined && value !== '') {
          logs.push(value);
        } else if (what === TEST_PROGRESS_TEST) {
          ended += 1;
        } else if (what === TEST_PROGRESS_FILE) {
          filesEnded.set(name, (filesEnded.get(name) ?? 0) + 1);
        } else if (what === TEST_PROGRESS_FILES && /^\d+$/.test(value ?? '')) {
          filesAnnounced.set(name, (filesAnnounced.get(name) ?? 0) + Number(value));
        }
      }
    },

    failureLogs: () => [...logs],

    live() {
      // 1. Nothing to show before the progress file holds a line
      if (current === undefined) {
        return undefined;
      }

      // 2. The tests that passed: those that ended, less the failures seen
      const passed = Math.max(0, ended - failures);
      const tests = `${current} · ${thousands(passed)} passed`;

      // 3. The files done out of the package's total, once a lane has announced it
      const total = filesAnnounced.get(current) ?? 0;
      return total === 0
        ? tests
        : `${tests} · ${thousands(filesEnded.get(current) ?? 0)} of ${thousands(total)} ${total === 1 ? 'file' : 'files'}`;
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
