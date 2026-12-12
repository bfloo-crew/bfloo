// How far the tests have come, for the Tests line while they run, and what they came to when they
// end. Bun prints nothing of a passing test when its output isn't a terminal, so two things are
// read: the lines `bun run --workspaces` carries from each package's test script, told by the names
// the manifests give (`workspace-lines.ts`; a `(fail)` line for each failed test, and the `N pass`
// summary when a lane of a package ends), and the progress file the test script and its setup add
// lines to (`PROGRESS_VARIABLE` in the harness): the package's name, a tab and `files`, a tab and
// a number as a run starts, which says how many spec files the lanes of all passes will run, then
// `test` as each test ends, `file` as each spec file ends, `lane` and a number after each lane's
// `bun test` ends (the files the lane was given, after every `file` line of that lane, also when
// the lane failed or crashed), and, when a run failed, `failure-log` and the path of its log (as
// of 2026-11-27) and `failures` and the path of the JSON of its failures (as of 2026-11-28), both
// kept with the package that wrote them. A package's files done are the files of its ended lanes
// plus its `file` lines since its last `lane` line, never more than it announced: a file that dies
// before its end is noted is counted when its lane ends. The packages run at the same time, so
// their lines interleave, but each package's own are in order. Both the spinner's live line and CI's shares
// count the files done, across all packages, against the run's total: for each package, what a
// count only run of the test script announced (`announcedByPackage`), replaced by the package's
// real announcement once it comes, so the total can move as the run goes on. The live line shows
// the run's percent (never going back, never 100), those files and the tests passed; each tenth
// of the run is told to CI once, in order and never going back, each of them even when several
// are crossed between two polls

import { withoutControlCodes } from './plain-text.ts';
import {
  TEST_PROGRESS_FAILURE_LOG,
  TEST_PROGRESS_FAILURES,
  TEST_PROGRESS_FILE,
  TEST_PROGRESS_FILES,
  TEST_PROGRESS_LANE,
  TEST_PROGRESS_TEST
} from './test-notes.ts';
import { FAILED_TEST, packageLinesOf } from './workspace-lines.ts';

// A package's summary line of how many tests passed
const PASS_COUNT = /^\s*(\d+) pass$/;
// A package's summary line of how many tests failed
const FAIL_COUNT = /^\s*(\d+) fail$/;

// How many tenths in a whole
const TENTHS = 10;

// How many percent one tenth is
const PERCENT_PER_TENTH = 10;

/** What the tests came to, from the summaries each package printed when its lanes ended. */
export interface TestResult {
  /** How many tests passed, summed over the packages and their lanes. */
  passed: number;
  /** How many tests failed, summed over the packages and their lanes. */
  failed: number;
  /** How many packages printed a summary: the ones that ran their tests to the end. */
  packages: number;
}

/** The JSON of a failed run's failures, as the progress file names it. */
export interface FailureFile {
  /** The name of the package whose run failed. */
  package: string;
  /** The JSON's absolute path. */
  path: string;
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
   * each test that ended (the name and `test`), for each spec file that ended (the name and
   * `file`), for each lane that ended (the name, `lane` and the files the lane was given) and for
   * each failed run (the name, `failure-log` and the log's path, `failures` and the JSON's), the
   * fields separated by a tab. A last line not yet ended is left out.
   *
   * @param text - The whole file so far.
   */
  ticks: (text: string) => void;
  /**
   * Says how many spec files each package announced as its run started, as of the last
   * {@link ticks}.
   *
   * @returns The announced files by the package's name; a package that announced nothing is not in
   * it.
   */
  announcements: () => Map<string, number>;
  /**
   * Says where the logs of the failed runs are, from the lines the progress file holds for them
   * (the package's name, `failure-log` and the log's path), as of the last {@link ticks}.
   *
   * @returns The paths, in the order the runs wrote them; none when no run failed.
   */
  failureLogs: () => string[];
  /**
   * Says where the JSON of each failed run's failures is, from the lines the progress file holds
   * for them (the package's name, `failures` and the file's path), as of the last {@link ticks}.
   *
   * @returns The packages and paths, in the order the runs wrote them; none when no run wrote one.
   */
  failureFiles: () => FailureFile[];
  /**
   * Says which packages wrote the log of a failed run (a `failure-log` line), as of the last
   * {@link ticks}: a package that failed whose JSON, named by a `failures` line, is missing.
   *
   * @returns The packages' names, each once, in the order they first wrote one; none when no run
   * wrote a log.
   */
  loggedPackages: () => string[];
  /**
   * Says how far the run has come, for the Tests line while it runs.
   *
   * A failed test is subtracted only once its package prints its `(fail)` lines, at the end of its
   * run, so until then the count can include failures.
   *
   * @returns The run's percent, the spec files done out of the run's total (the same as
   * {@link milestone} tells against) and the tests passed so far, as
   * `56% · 170 of 302 files · 4,210 passed`: only what this run knows, never a count remembered
   * from an earlier run. The percent is a high-water mark, never going back when the total grows,
   * and never above 99 while the run goes on, so after the total grows it may stand above the
   * files shown beside it; the total grows only when a package runs more files than counted,
   * which fails the Tests check (`count differs`). With no count to tell against, the tests passed
   * alone (`4,210 passed`); nothing while the progress file is empty. A spec file that dies
   * before its end is noted is counted done when its lane ends, so a finished run shows all its
   * files, never more than announced.
   */
  live: () => string | undefined;
  /**
   * Says when the run has done another tenth of its spec files, for a log that cannot redraw a line
   * (CI): the share is the spec files done in the counted packages, as of the last {@link ticks},
   * against the run's total, never tests, whose number isn't known until they have run, and never
   * a count remembered from an earlier run. The total is, for each counted package, the files it
   * announced when its run started, or the files counted before while it has announced none, so it
   * can move: a total that grows waits for the share to pass the next tenth, and one that shrinks
   * can cross several at once.
   *
   * Every tenth is told once, and never again, so the shares only rise: when several are crossed
   * between two calls, each of them is told, in order; 100% is never told, as the end of the
   * check says it.
   *
   * @returns The shares in percent (10, 20, … 90) of the tenths the run crossed since the last
   * call, ascending; none when it crossed none, or when the reader was made with no count.
   */
  milestone: () => number[];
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
 * Adds up the spec files the progress file announces for each package: what a count only run of
 * the test script writes (`BFLOO_TEST_COUNT_ONLY`), a line for each package, 0 for a part
 * with nothing to run, and what a real run writes as it starts.
 *
 * @param text - The whole progress file.
 * @returns The files announced, by the package's name; a package that announced 0 files (a part of
 * the run with nothing to run) is kept at 0, and one that announced nothing is left out.
 */
export function announcedByPackage(text: string): Map<string, number> {
  // The whole lines only: each `files` line's number, a package's announcements added
  const announced = new Map<string, number>();
  for (const line of text.split('\n').slice(0, -1)) {
    const [name, what, value] = line.split('\t');
    if (
      name !== undefined &&
      name !== '' &&
      what === TEST_PROGRESS_FILES &&
      /^\d+$/.test(value ?? '')
    ) {
      announced.set(name, (announced.get(name) ?? 0) + Number(value));
    }
  }
  return announced;
}

// What the progress file says of one package's spec files so far
interface FileTally {
  // The files it announced as its run started, none before then
  announced: number | undefined;
  // The files of the lanes that ended
  lanes: number;
  // The files that ended since the last lane ended
  pending: number;
}

/**
 * Starts reading a test run.
 *
 * @param counted - The spec files each package's count only run announced, by the package's name,
 * which the shares of {@link TestProgress.milestone} are told against until a package announces
 * its real run's; none when there is no count to tell against.
 * @param packages - The names of the packages with a test script, from their package.json, by which
 * the lines `bun run --workspaces` carries are told apart (`packageLinesOf`).
 * @returns The reader, with nothing read.
 */
export function createTestProgress(
  counted: ReadonlyMap<string, number> | undefined,
  packages: readonly string[]
): TestProgress {
  // 1. What is read so far: the lines of a stream not yet ended, the failed tests seen, how many
  // tests ended and whether the progress file holds a line, each package's files
  // announced, in lanes that ended and since, the tenth last told, the percent last shown on the
  // live line, and each package's summaries added up
  const partial = { stdout: '', stderr: '' };
  let failures = 0;
  let ended = 0;
  let lineSeen = false;
  const tallies = new Map<string, FileTally>();
  let logs: string[] = [];
  let logged: string[] = [];
  let files: FailureFile[] = [];
  let toldTenth = 0;
  let shownPercent = 0;
  const summaries = new Map<string, { passed: number; failed: number }>();

  // 2. One line of the run: a failed test, or a number of a package's summary
  const packageLine = packageLinesOf(packages);
  const read = (line: string) => {
    const found = packageLine(line);
    if (found === undefined) {
      return;
    }
    const { name, text } = found;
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

  // 3. A package's files done: those of its ended lanes plus those that ended since, never more
  // than the package announced, or, before it announced, than `fallback`, which is none when
  // there is no other number to cap by
  const filesDone = (name: string, fallback: number | undefined) => {
    const tally = tallies.get(name);
    if (tally === undefined) {
      return 0;
    }
    const cap = tally.announced ?? fallback;
    const reported = tally.lanes + tally.pending;
    return cap === undefined ? reported : Math.min(cap, reported);
  };

  // 4. The run's files done and total, as `live` and `milestone` both tell them: over the counted
  // packages, each one's total its real announcement where it came and its count before; none
  // without a count, or when the total is nothing
  const runFiles = () => {
    if (counted === undefined) {
      return undefined;
    }
    let total = 0;
    let done = 0;
    for (const [name, files] of counted) {
      total += tallies.get(name)?.announced ?? files;
      done += filesDone(name, files);
    }
    return total > 0 ? { done, total } : undefined;
  };

  // 5. A stream's text added to what it held, its whole lines read and its last piece kept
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
      lineSeen = false;
      tallies.clear();
      logs = [];
      logged = [];
      files = [];

      // 2. Each line: the package, what happened, and for a run that started, how many files, for
      // a file or a lane that ended, the files done, or for a run that failed, where its log and
      // the JSON of its failures are
      for (const line of lines) {
        const [name, what, value] = line.split('\t');
        if (name === undefined || name === '') {
          continue;
        }
        lineSeen = true;
        const tally = tallies.get(name) ?? { announced: undefined, lanes: 0, pending: 0 };
        tallies.set(name, tally);
        const number = /^\d+$/.test(value ?? '') ? Number(value) : undefined;
        if (what === TEST_PROGRESS_FAILURE_LOG && value !== undefined && value !== '') {
          logs.push(value);
          if (!logged.includes(name)) {
            logged.push(name);
          }
        } else if (what === TEST_PROGRESS_FAILURES && value !== undefined && value !== '') {
          files.push({ package: name, path: value });
        } else if (what === TEST_PROGRESS_TEST) {
          ended += 1;
        } else if (what === TEST_PROGRESS_FILE) {
          tally.pending += 1;
        } else if (what === TEST_PROGRESS_LANE && number !== undefined) {
          // The lane's own count stands for every file it was given, whether each noted its end
          // or not, so the files since the last lane end are replaced by it
          tally.lanes += number;
          tally.pending = 0;
        } else if (what === TEST_PROGRESS_FILES && number !== undefined) {
          tally.announced = (tally.announced ?? 0) + number;
        }
      }
    },

    announcements() {
      // The packages that said how many files they will run, and how many
      const announced = new Map<string, number>();
      for (const [name, { announced: files }] of tallies) {
        if (files !== undefined) {
          announced.set(name, files);
        }
      }
      return announced;
    },

    failureLogs: () => [...logs],

    failureFiles: () => files.map((file) => ({ ...file })),

    loggedPackages: () => [...logged],

    live() {
      // 1. Nothing to show before the progress file holds a line
      if (!lineSeen) {
        return undefined;
      }

      // 2. The tests that passed: those that ended, less the failures seen
      const passed = `${thousands(Math.max(0, ended - failures))} passed`;

      // 3. With no count to tell against, the tests passed alone
      const run = runFiles();
      if (run === undefined) {
        return passed;
      }

      // 4. The percent of the run's files done, held as a high-water mark so a total that grows
      // never takes it back, and below 100 while the run goes on: the check's own end says 100
      shownPercent = Math.max(shownPercent, Math.min(Math.floor((run.done * 100) / run.total), 99));
      const { done, total } = run;
      return `${shownPercent}% · ${thousands(done)} of ${thousands(total)} ${total === 1 ? 'file' : 'files'} · ${passed}`;
    },

    milestone() {
      // 1. The run's files done and total; nothing without a count to tell against
      const run = runFiles();
      if (run === undefined) {
        return [];
      }

      // 2. The tenth the files done have reached, whole tenths only; the end is not a milestone
      const reached = Math.min(Math.floor((run.done * TENTHS) / run.total), TENTHS - 1);

      // 3. Every tenth after the last one told, up to this one, in order; the next call starts
      // from this one, so no tenth is told twice, and a total that grew tells none until the
      // share passes the tenth it had
      const told: number[] = [];
      for (let tenth = toldTenth + 1; tenth <= reached; tenth += 1) {
        told.push(tenth * PERCENT_PER_TENTH);
      }
      toldTenth = Math.max(toldTenth, reached);
      return told;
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
