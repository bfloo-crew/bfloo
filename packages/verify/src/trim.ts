// What a failed check shows of its output: for the tests only the failing ones, the rest cut to its
// first lines, so the report stays small enough for a person, or an AI agent, to read at a glance.
// `bun run verify -v` always shows everything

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

// A rule line: that report sits between two
const RULE = /^-{10,}$/;

// A line of the counts Bun ends a package's run with
const COUNT_LINE = /^\s*\d+ (pass|fail|skip|todo|error|expect\(\) calls)$/;

// The line that ends Bun's counts
const RAN_LINE = /^Ran \d+ tests? across \d+ files?\./;

// What one package's lines came to: its report if it failed, in whole or in part
interface Group {
  // Its heading, `@bfloo/cli`, or none for the lines no package wrote
  heading: string | undefined;
  // Every text line it wrote, without the package's prefix
  lines: string[];
}

// The lines of the tests of one package that matter once it failed: each failed test with its
// error, the counts, and whatever the test script said after Bun's own summary; with `inCi`,
// also the line of the lane each failure ran in (`Quick lane, PostgreSQL 18: …`), once before its
// first failure, and each lane told apart, so one lane's summary doesn't swallow the next lane
function failedTests(lines: readonly string[], inCi: boolean): string[] | undefined {
  // 1. Walk the lines, holding what came since the last test or file: a failed test's error is
  // what it printed before its `(fail)` line
  const kept: string[] = [];
  let header: string | undefined;
  let headerKept = false;
  let block: string[] = [];
  let unhandled = false;
  let rules = 0;
  let found = false;
  let afterSummary = false;
  let lane: string | undefined;
  let laneKept = false;
  // The lane's line, put before the first failure of the lane, once
  const keepLane = () => {
    if (lane !== undefined && !laneKept) {
      kept.push(lane);
      laneKept = true;
    }
  };
  for (const line of lines) {
    // 1a. A lane begins: what the last one held is closed, and its line is kept with a failure
    if (inCi && LANE_LINE.test(line)) {
      lane = line;
      laneKept = false;
      header = undefined;
      headerKept = false;
      block = [];
      unhandled = false;
      afterSummary = false;
    } else if (afterSummary) {
      // 1b. What the test script said after Bun's summary, kept whole
      kept.push(line);
    } else if (unhandled) {
      // 1c. An error between tests, kept to its closing rule, the second of the two it sits between
      kept.push(line);
      rules += RULE.test(line) ? 1 : 0;
      unhandled = rules < 2;
    } else if (line.startsWith(UNHANDLED_START)) {
      // 1d. One begins: its lane's line and the file it is in first, and no test's lines before it
      keepLane();
      if (header !== undefined && !headerKept) {
        kept.push(header);
        headerKept = true;
      }
      kept.push(line);
      unhandled = true;
      rules = 0;
      found = true;
      block = [];
    } else if (FILE_HEADER.test(line)) {
      // 1e. A file begins: its own block, shown with its first failure
      header = line;
      headerKept = false;
      block = [];
    } else if (FAILED_TEST.test(line)) {
      // 1f. A failed test: its lane's line and its file's name once, its error, and its name
      keepLane();
      if (header !== undefined && !headerKept) {
        kept.push(header);
        headerKept = true;
      }
      kept.push(...block, line);
      block = [];
      found = true;
    } else if (COUNT_LINE.test(line)) {
      // 1g. A count of the summary
      kept.push(line);
    } else if (RAN_LINE.test(line)) {
      // 1h. The end of Bun's summary: what follows is the script's own
      kept.push(line);
      afterSummary = true;
    } else {
      // 1i. Anything else may be the error of the next failed test
      block.push(line);
    }
  }

  // 2. Nothing failed that Bun said so of: the caller shows everything the package wrote
  return found ? kept : undefined;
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
 * its heading, each failing test's file, error and name, Bun's counts and what the test script said
 * after them. A package that passed is left out. A package that failed some other way (a build, a
 * database that didn't start, a file that failed to load) keeps all its lines.
 *
 * @param output - What `bun run test` printed, each line prefixed by its package as
 * `bun run --workspaces` does.
 * @param packages - The names of the packages with a test script, from their package.json, which
 * tell a package's lines from the rest.
 * @param inCi - Whether this is CI, where each failure also keeps the line of the lane it ran in,
 * such as `Quick lane, PostgreSQL 18: 127 spec files, 8 workers`, once for the lane's first
 * failure.
 * @returns The output, trimmed.
 */
export function trimTests(output: string, packages: readonly string[], inCi = false): string {
  // 1. Each package on its own, and what to show of each
  const shown: string[] = [];
  for (const { heading, lines } of groupsOf(output, packages)) {
    // 1a. A package that ended with code 0 and printed no failure has nothing to show
    const failed = failedTests(lines, inCi);
    if (failed === undefined && lines.some((line) => line === 'Exited with code 0')) {
      continue;
    }

    // 1b. The rest: its failures, or all it wrote, under its heading
    shown.push(...(heading === undefined ? [] : [heading]), ...(failed ?? lines), '');
  }

  // 2. Blank lines tidied; where nothing was found to show, the output as it came
  const text = tidy(shown).join('\n');
  return text === '' ? output : text;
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
 * {@link MAX_LINES}: every failing test is shown whole, with the lane it ran in.
 *
 * @param name - Which check failed, as `tests` or `lint`.
 * @param output - What it printed, tidied.
 * @param pointer - The command that shows everything, for the last line when lines were cut.
 * @param packages - The names of the packages with a test script, which tell the tests' lines by
 * package; only the tests' output is read by them.
 * @param inCi - Whether this is CI. It changes two things: no check's output is cut to
 * {@link MAX_LINES}, and a failed test keeps the line of the lane it ran in.
 * @returns The output for the report.
 */
export function trimFailure(
  name: string,
  output: string,
  pointer: string,
  packages: readonly string[],
  inCi = false
): string {
  const trimmed = name === 'tests' ? trimTests(output, packages, inCi) : output;
  return inCi ? trimmed : capLines(trimmed, pointer);
}
