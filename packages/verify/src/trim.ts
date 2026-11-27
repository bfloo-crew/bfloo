// What a failed check shows of its output: for the tests only what failed, each lane told apart and
// a lane that passed left out, the rest cut to its first lines, so the report stays small enough
// for a person, or an AI agent, to read at a glance. `bun run verify -v` always shows everything.
// A file in which a test failed is shown whole, but for the lines of its tests that did not fail, as
// Bun prints a failed test's error sometimes before its `(fail)` line and sometimes after it
// (parallel workers, as of 2026-11-28); what a passing test itself printed may show with it, and
// where Bun prints no `(pass)` line (for an AI agent) it always may. A file in which nothing failed
// leaves nothing, and the list of failed tests Bun ends a long run with (as of 2026-11-28, the
// person's form only) is dropped, as each failure is shown under its own file already

import { withoutControlCodes } from './plain-text.ts';
import { TEST_CONTAINER_LANE, TEST_QUICK_LANE } from './test-notes.ts';
import { FAILED_TEST, packageLinesOf } from './workspace-lines.ts';

/** The most lines a failed check's report holds, its last line saying what was left out. */
export const MAX_LINES = 150;

/**
 * The line the test script says as a lane starts (`laneLineOf` in the harness), such as
 * `Quick lane, PostgreSQL 18: 127 spec files, 8 workers`: a lane's name, which holds the major for
 * another than the primary's, then how many files and how it runs. Built from the lanes' names
 * verify holds (`test-notes.ts`), which a spec holds equal to the harness's.
 */
export const LANE_LINE = new RegExp(
  `^(?:${[TEST_QUICK_LANE, TEST_CONTAINER_LANE].join('|')})(?:, PostgreSQL \\d+)?: \\d+ spec files?, `
);

// The line naming the file a block of output belongs to: `src/a.unit.spec.ts:`
const FILE_HEADER = /^\S+\.[cm]?[jt]sx?:$/;

// What begins Bun's report of an error that belongs to no test, such as a file that failed to load
const UNHANDLED_START = '# Unhandled error';

// The line that begins the list of failed tests Bun prints before its counts when a run's output
// is long, in the person's form: `2 tests failed:`, then a `(fail)` line for each (as of
// 2026-11-28)
const RECAP_START = /^\d+ tests? failed:$/;

// A line of the counts Bun ends a package's run with
const COUNT_LINE = /^\s*\d+ (pass|fail|skip|todo|error|expect\(\) calls)$/;

// A count that says something failed: a `fail` or an `error` that is not 0
const FAILED_COUNT = /^\s*[1-9]\d* (fail|error)$/;

// The line that ends Bun's counts
const RAN_LINE = /^Ran \d+ tests? across \d+ files?\./;

// The line of a test that did not fail, `(pass)`, `(skip)` or `(todo)`, which says nothing of why
// something failed
const ENDED_TEST = /^\((pass|skip|todo)\) /;

// The line Bun says a worker process died on, `✗ a.spec.ts (worker crashed: exit code 7)`, which it
// counts as a failure though no `(fail)` line comes with it
const WORKER_CRASH = /^✗ \S+ \(worker crashed: .+\)$/;

// The line `bun run --workspaces` ends a package's lines with, `Exited with code 1`
const EXITED_LINE = /^Exited with code \d+$/;

// The line the test script ends a failed run with, `Log of this failed run: <path>`, whose path
// verify takes from the progress file and shows by itself
const LOG_LINE = /^Log of this failed run: \S/;

// The two lines `bun run --workspaces --if-present test` itself writes at the root: the command it
// ran, and what it says of the exit code, which the failing package's lines say already
const RUNNER_LINES = [
  /^\$ bun run --workspaces --if-present test$/,
  /^error: script "test" exited with code \d+$/
];

// What one package's lines came to: its report if it failed, in whole or in part
interface Group {
  // Its heading, `@bfloo/cli`, or none for the lines no package wrote
  heading: string | undefined;
  // Every text line it wrote, without the package's prefix
  lines: string[];
}

// One lane of a package: the line the script said as it started (none for lines that came before
// any, or for a package with no lane line at all) and every line up to the next lane's
interface Lane {
  // The lane's own line, `Quick lane: 12 spec files, 8 workers`
  line: string | undefined;
  // The lines that followed it
  lines: string[];
}

// What reading one lane found
interface Reading {
  // The lines to show of a lane Bun said a test or a file failed in: each file in which something
  // failed, whole but for its passing tests' lines, the counts, and Bun's `Ran` line
  kept: string[];
  // What the test script said after Bun's summary
  after: string[];
  // Whether a failed test, a worker's crash or an unhandled error was found
  found: boolean;
  // Whether Bun's summary came, its `Ran` line
  ran: boolean;
  // Whether the counts say something failed
  failedCounts: boolean;
}

// Splits a package's lines at each lane's line. What came before the first is the package's
// preamble (a build, say); a package with no lane line is one lane without a line of its own
function lanesOf(lines: readonly string[]): { preamble: string[]; lanes: Lane[] } {
  const first = lines.findIndex((line) => LANE_LINE.test(line));
  if (first === -1) {
    return { preamble: [], lanes: [{ line: undefined, lines: [...lines] }] };
  }
  const lanes: Lane[] = [];
  for (const line of lines.slice(first)) {
    if (LANE_LINE.test(line)) {
      lanes.push({ line, lines: [] });
    } else {
      lanes.at(-1)?.lines.push(line);
    }
  }
  return { preamble: lines.slice(0, first), lanes };
}

// Reads one lane's lines: the files in which something failed, and what the counts say
function read(lines: readonly string[]): Reading {
  // 1. Walk the lines, holding the file being read: its header and every line of it but its passing
  // tests', which is kept when the file ends if something in it failed. Where a failed test's error
  // sits against its `(fail)` line varies, so a file is read whole, never by what comes before one
  const reading: Reading = { kept: [], after: [], found: false, ran: false, failedCounts: false };
  let header: string | undefined;
  let body: string[] = [];
  let failed = false;
  let recap = false;

  // Ends the file being read: kept whole when something in it failed, its blank lines at the start
  // and the end (Bun's spacing between files and before its counts) left out, else left out whole
  const endFile = (): void => {
    if (failed) {
      const first = body.findIndex((line) => line.trim() !== '');
      const last = body.findLastIndex((line) => line.trim() !== '');
      reading.kept.push(...(header === undefined ? [] : [header]), ...body.slice(first, last + 1));
    }
    header = undefined;
    body = [];
    failed = false;
  };

  for (const line of lines) {
    // The list of failed tests holds only `(fail)` lines and blank ones: any other line ends it,
    // so a line of a test's own that looks like its start never swallows the files after it
    if (recap && !FAILED_TEST.test(line) && line.trim() !== '') {
      recap = false;
    }
    if (reading.ran) {
      // 1a. What the test script said after Bun's summary, kept whole
      reading.after.push(line);
    } else if (COUNT_LINE.test(line)) {
      // 1b. A count of the summary, which ends the last file and the recap
      endFile();
      recap = false;
      reading.kept.push(line);
      reading.failedCounts ||= FAILED_COUNT.test(line);
    } else if (RAN_LINE.test(line)) {
      // 1c. The end of Bun's summary: what follows is the script's own
      endFile();
      recap = false;
      reading.kept.push(line);
      reading.ran = true;
    } else if (recap) {
      // 1d. The list of failed tests that ends a long run, each already shown under its file
    } else if (RECAP_START.test(line)) {
      // 1e. That list begins: its `(fail)` lines are left out, and the file before it stays open (a
      // line of a test's own that looks like it must not end a file, whose failure would be lost)
      recap = true;
    } else if (FILE_HEADER.test(line)) {
      // 1f. A file begins, and the one before it is over
      endFile();
      header = line;
    } else if (ENDED_TEST.test(line)) {
      // 1g. A test that did not fail: its line says nothing of why something failed
    } else if (WORKER_CRASH.test(line)) {
      // 1h. A worker that died names its own file: under the header of that file, else (the file
      // before it, which may have passed, is not it) the line is shown by itself after that file
      // ends; what follows it, up to the next header, is shown with it
      if (header === undefined || !line.startsWith(`✗ ${header.slice(0, -1)} `)) {
        endFile();
      }
      body.push(line);
      failed = true;
      reading.found = true;
    } else {
      // 1i. Anything else belongs to the file; a failed test or an error between tests makes the
      // file one to show
      body.push(line);
      if (FAILED_TEST.test(line) || line.startsWith(UNHANDLED_START)) {
        failed = true;
        reading.found = true;
      }
    }
  }
  return reading;
}

// The lines of the tests of one package that matter once it failed, and whether a failed test was
// found in them. Each lane is read apart: a lane that passed leaves nothing (its counts and its
// `Ran` line too), a lane Bun said a test failed in shows the failures with the counts, and a lane
// that failed in a way no line tells (Bun gave no summary, or its counts say a failure no line
// names, such as a crashed worker or a run that ended with the script's own words) shows every line
// it wrote. Each shown lane has its own line before. What the script said after a lane's summary
// stays, as it may be the failure's cause. Nothing at all to show is `undefined`
function failedTests(lines: readonly string[]): { shown: string[]; found: boolean } | undefined {
  // 1. The lanes, each read
  const { lanes } = lanesOf(lines);
  const shown: string[] = [];
  // What the package shows when no lane failed, which is when its own exit code or the script's
  // closing words are the cause: each lane's line and what the script said after it, never a
  // lane's tests
  const quiet: string[] = [];
  let found = false;
  let anyShown = false;
  for (const lane of lanes) {
    const reading = read(lane.lines);
    found ||= reading.found;
    const head = lane.line === undefined ? [] : [lane.line];

    // 1a. A lane that passed: only what the script said after it
    if (reading.ran && !reading.found && !reading.failedCounts) {
      shown.push(...reading.after);
      quiet.push(...head, ...reading.after);
    } else if (reading.found && reading.ran) {
      // 1b. A lane with failed tests: its failures, the counts, and what the script said after
      shown.push(...head, ...reading.kept, ...reading.after);
      anyShown = true;
    } else {
      // 1c. A lane that failed in a way no line tells: every line it wrote but the lines of the
      // tests that ended well, which say nothing of why it failed and would fill the cut
      shown.push(...head, ...lane.lines.filter((line) => !ENDED_TEST.test(line)));
      anyShown = true;
    }
  }

  // 2. A lane failed: what is shown; else the lane lines and the script's closing words, if it
  // said any; else nothing, and the caller decides what the package shows
  if (anyShown) {
    return { shown, found };
  }
  return quiet.some((line) => line.trim() !== '') ? { shown: quiet, found } : undefined;
}

// Splits `bun run --workspaces` output by package, each in the order it first wrote
function groupsOf(output: string, packages: readonly string[]): Group[] {
  const groups = new Map<string, Group>();
  const packageLine = packageLinesOf(packages);
  for (const raw of output.split('\n')) {
    // Colour codes would hide a line from the patterns; the output is made safe already, and this
    // keeps the trim right for output that wasn't
    const line = withoutControlCodes(raw);
    const found = packageLine(line);
    const key = found?.name ?? '';
    const group = groups.get(key) ?? {
      heading: found === undefined ? undefined : key,
      lines: []
    };
    group.lines.push(found === undefined ? line : found.text);
    groups.set(key, group);
  }
  return [...groups.values()];
}

// Collapses runs of blank lines to one, and drops them at the start and the end
function tidy(lines: readonly string[]): string[] {
  const kept: string[] = [];
  for (const line of lines) {
    if (line.trim() !== '' || (kept.length > 0 && kept.at(-1)?.trim() !== '')) {
      kept.push(line);
    }
  }
  while (kept.at(-1)?.trim() === '') {
    kept.pop();
  }
  return kept;
}

/**
 * Cuts the output of a failed run of the tests down to what failed: for each package that failed,
 * its heading, then each lane that failed with its own line, each file in which a test failed
 * (its header and every line of it but its passing tests' own, whichever side of a `(fail)` line
 * Bun printed the error), Bun's counts and what the test script said after them; the list of failed
 * tests Bun ends a long run with is dropped. A lane that passed leaves nothing;
 * a lane that failed with no failing test named (Bun gave no summary, or a worker crashed) keeps
 * all its lines. A package that passed is left out, and a package with no lane line, one that
 * failed some other way (a build, a database that didn't start), keeps all its lines. The lines
 * the runner adds are dropped: each package's `Exited with code N` and the script's `Log of this
 * failed run: <path>` (verify shows the log itself), and at the root the command
 * `bun run --workspaces` ran and its `error: script "test" exited with code N`.
 *
 * @param output - What `bun run test` printed, each line prefixed by its package as
 * `bun run --workspaces` does.
 * @param packages - The names of the packages with a test script, from their package.json, which
 * tell a package's lines from the rest.
 * @returns The output, trimmed; when nothing in it can be told apart, the output as it came.
 */
export function trimTests(output: string, packages: readonly string[]): string {
  // 1. Each package on its own, and what to show of each
  const shown: string[] = [];
  for (const { heading, lines: written } of groupsOf(output, packages)) {
    // 1a. The runner's own lines go; a package that ended with code 0 is told before they do
    const exitedZero = written.includes('Exited with code 0');
    const lines = written.filter(
      (line) =>
        !EXITED_LINE.test(line) &&
        !LOG_LINE.test(line) &&
        (heading !== undefined || !RUNNER_LINES.some((runner) => runner.test(line)))
    );

    // 1b. A package that ended with code 0 and printed no failure has nothing to show
    const failed = failedTests(lines);
    if (!failed?.found && exitedZero) {
      continue;
    }

    // 1c. The rest: its failures, or all it wrote but its passing tests' lines, under its heading
    const rest = failed?.shown ?? lines.filter((line) => !ENDED_TEST.test(line));
    shown.push(...(heading === undefined ? [] : [heading]), ...rest, '');
  }

  // 2. Blank lines tidied; where nothing was found to show, the output as it came, but for its
  // passing tests' lines
  const text = tidy(shown).join('\n');
  return text === ''
    ? output
        .split('\n')
        .filter((line) => !/^(?:\S+ test: )?\((pass|skip|todo)\) /.test(withoutControlCodes(line)))
        .join('\n')
    : text;
}

/**
 * Keeps the first lines of a failed check's output, the last line of what is shown saying how
 * many were left out.
 *
 * @param output - The output.
 * @param pointer - What the last line says to do for everything, such as the command that shows it.
 * @returns The output when it fits in {@link MAX_LINES}; otherwise its first lines and a last line
 * saying how many more there were.
 */
export function capLines(output: string, pointer: string): string {
  // 1. It fits
  const lines = output.split('\n');
  if (lines.length <= MAX_LINES) {
    return output;
  }

  // 2. The first lines, leaving the last of the cap for the line that says what was left out
  const kept = lines.slice(0, MAX_LINES - 1);
  return [...kept, `… ${lines.length - kept.length} more lines: ${pointer} shows everything`].join(
    '\n'
  );
}

/**
 * Trims a failed check's output as its report shows it: the tests down to what failed, then every
 * check's to {@link MAX_LINES}. In CI, where nothing is kept but the job's log, nothing is cut to
 * {@link MAX_LINES}: every failing test is shown whole. Each failing lane shows its own line in
 * every form.
 *
 * @param name - Which check failed, as `tests` or `lint`.
 * @param output - What it printed, tidied.
 * @param pointer - The command that shows everything, for the last line when lines were cut.
 * @param packages - The names of the packages with a test script, which tell the tests' lines by
 * package; only the tests' output is read by them.
 * @param inCi - Whether this is CI, where no check's output is cut to {@link MAX_LINES}.
 * @returns The output for the report.
 */
export function trimFailure(
  name: string,
  output: string,
  pointer: string,
  packages: readonly string[],
  inCi = false
): string {
  const trimmed = name === 'tests' ? trimTests(output, packages) : output;
  return inCi ? trimmed : capLines(trimmed, pointer);
}
