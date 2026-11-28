// The count of spec files verify makes before the tests, on every run, and what it is held to: the
// progress shown (the live line, CI's shares) rests on it, so it is compared with what each
// package then announces as its real run starts, and a count that could not be made, or that the
// run disagrees with, fails the Tests check, which says why

/** What the count only run of the test script came to. */
export interface SpecCount {
  /** The spec files each package announced, by the package's name. */
  files: ReadonlyMap<string, number>;
  /** Why the count could not be made; none when it could. */
  failure?: {
    /** One line saying what went wrong, as `its run exited with code 1`. */
    reason: string;
    /** The last lines the count printed, which say why. */
    lines: readonly string[];
  };
}

/** What is wrong with the count, in the words each place that shows it needs. */
export interface CountProblem {
  /** What the Tests line adds after its count of tests passed. */
  words: 'count failed' | 'count differs';
  /** The Tests check's whole output when its tests passed and the count was the only fault. */
  report: string;
  /** The lines that go under the failure of tests that failed too. */
  addendum: string;
}

// What a report of a count the run disagrees with begins with
const DISAGREE =
  'The count of spec files and the run disagree (a spec file or Docker changed between them, or the harness broke):';

// What a report of a count that could not be made begins with, before the reason
const COULD_NOT = 'The count of spec files could not be made';

// What a failed count adds under a failure of the tests, before the reason
const FAILED_TOO = 'The count of spec files failed too';

/**
 * Compares the count with what each package announced as its real run started.
 *
 * A package counted but never announcing in a run that failed (its build failed, PostgreSQL did
 * not start) is left out: its own failure is shown. In a run that passed, every package counted
 * announced its files before its first test, so one that did not differs: the progress file or the
 * harness broke. A package that announced a run it was not counted for differs, as the count did
 * not know its files.
 *
 * @param counted - The files each package's count only run announced, by the package's name.
 * @param announced - The files each package announced as its real run started, by name.
 * @param passed - Whether the real run passed, which holds every counted package to announcing.
 * @returns A line for each package whose two numbers differ, as `@bfloo/cli   203 counted, 205
 * run` (`203 counted, none announced` for a package that announced nothing in a run that passed),
 * in the order of the packages' names; none when they all agree.
 */
export function countDisagreements(
  counted: ReadonlyMap<string, number>,
  announced: ReadonlyMap<string, number>,
  passed: boolean
): string[] {
  // 1. Every package that announced, or was counted in a run that passed, with what the run
  // announced (none for a package that did not) and what it was counted at
  const names = new Set([...announced.keys(), ...(passed ? counted.keys() : [])]);
  const differing = [...names]
    .map((name) => ({ name, run: announced.get(name), before: counted.get(name) ?? 0 }))
    .filter((entry) => entry.run !== entry.before)
    .toSorted((a, b) => a.name.localeCompare(b.name));

  // 2. A line for each, the names padded to the longest so the numbers line up
  const width = Math.max(0, ...differing.map(({ name }) => name.length));
  return differing.map(
    ({ name, before, run }) =>
      `${name.padEnd(width)}   ${before} counted, ${run === undefined ? 'none announced' : `${run} run`}`
  );
}

/**
 * Says what is wrong with the count, if anything.
 *
 * @param count - What the count only run came to.
 * @param announced - The files each package announced as its real run started, by name.
 * @param passed - Whether the real run passed (`countDisagreements`).
 * @returns The problem in words, or none when the count was made and every package that ran agrees
 * with it. A count that could not be made is compared with nothing.
 */
export function countProblem(
  count: SpecCount,
  announced: ReadonlyMap<string, number>,
  passed: boolean
): CountProblem | undefined {
  // 1. A count that could not be made: why, and its last lines, which say it
  if (count.failure !== undefined) {
    const { reason, lines } = count.failure;
    return {
      words: 'count failed',
      report: [
        `${COULD_NOT}, so the progress shown was not the run's: ${reason}`,
        ...lines.map((line) => `  ${line}`)
      ].join('\n'),
      addendum: `${FAILED_TOO}: ${reason}`
    };
  }

  // 2. A count the run disagrees with, a line for each package
  const lines = countDisagreements(count.files, announced, passed);
  if (lines.length === 0) {
    return undefined;
  }
  const report = [DISAGREE, ...lines.map((line) => `  ${line}`)].join('\n');
  return { words: 'count differs', report, addendum: report };
}
