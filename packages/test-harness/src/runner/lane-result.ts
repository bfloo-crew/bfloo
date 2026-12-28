// Test only: what a lane of the test script (run.ts) made of its run, one result from what the lane
// leaves: Bun's exit code, its JUnit report (runner/junit.ts), the lane's console and the lane's
// file list, and the script's own sentence when it ended early (runner/lane-end.ts). The report
// names each failed test under its own file, and most errors outside tests, but a file with several
// syntax errors looks there like one that registers no test (as of 2026-12-29, Bun 1.5.0). So the
// files that failed to load are told by the console's own block for each (`# Unhandled error
// between tests`) under its header, held to what the report names, and only when the blocks can be
// paired to files for certain; else the lane's console is shown beside what the report names, never
// a guess. The failure log (runner/failure-log.ts) says the result (docs/testing/README.md, "The
// log of a failed run"; runner/lane-result.unit.spec.ts over console texts and reports Bun wrote,
// run.integration.spec.ts over real runs)

import { printableLine, withoutEscapes } from '@bfloo/terminal';

import {
  type JunitFailedTest,
  type JunitOutsideError,
  type JunitReport,
  plainPath,
  readJunit
} from './junit.ts';

// The line that names the file a block of Bun's output belongs to: `src/a.unit.spec.ts:`
const FILE_HEADER = /^\S+\.[cm]?[jt]sx?:$/;

// The start of the line that opens an error Bun printed outside any test, `# Unhandled error between
// tests` (as of 2026-11-28, Bun 1.4.4)
const BLOCK_START = '# Unhandled error';

// A line of dashes, which follows that line and, after the error, closes the block (as of
// 2026-11-28, Bun 1.4.4)
const BLOCK_RULE = /^-{5,}$/;

// The count Bun's summary gives of the errors outside tests, ` 3 errors` or ` 1 error` (as of
// 2026-11-28, Bun 1.4.4)
const ERROR_COUNT = /^\s*(\d+) errors?$/gm;

// The line that begins the list of failed tests Bun prints before its counts when a run's output is
// long: `1 tests failed:`, then a `(fail)` line for each, naming tests already named under their own
// files (as of 2026-11-28, Bun 1.4.4)
const RECAP_START = /^\d+ tests? failed:$/;

// A failed test's line in that list, `(fail) outer > the test [1.2ms]`
const FAILED_LINE = /^\(fail\) /;

// The line of a test that did not fail, `(pass)`, `(skip)` or `(todo)`
const ENDED_TEST = /^\((?:pass|skip|todo)\) /;

/** An error outside any test, kept whole, with the file it belongs to. */
export interface LaneBlock {
  /** The spec file, as the lane lists it, without a leading `./`. */
  file: string;
  /**
   * The console's lines of it, from `# Unhandled error between tests` to the closing line of dashes;
   * or, where the console's blocks could not be paired to files, the error as the report has it.
   */
  text: string;
}

/** What a lane made of its run. */
export interface LaneResult {
  /**
   * The tests the report names as failed, each under its own file, in the report's order. Empty when
   * no report was read.
   */
  failed: JunitFailedTest[];
  /**
   * The files that failed to load: a file with no test in the report, with the console's block for
   * it under its header (a syntax error, a missing import, a helper that threw as the file loaded;
   * as of 2026-11-28, Bun 1.4.4, with several workers a block may land under another file's header,
   * which is why pairing is refused on any doubt). When the blocks could not be paired to files for
   * certain ({@link LaneResult.notes} says so), only those the report itself names.
   */
  loadFailures: LaneBlock[];
  /**
   * The errors outside a test in a file that has a test in the report, kept with that file. Told as
   * {@link LaneResult.loadFailures} are.
   */
  unhandled: LaneBlock[];
  /**
   * The files with no test in the report and no block of the console's for them: they registered no
   * test, or never ran (a lane that bailed out stops before its later files), which is a note and
   * never a failure. Empty for a lane that passed, and when the blocks could not be paired.
   */
  noTests: string[];
  /**
   * Why no report was read, as a sentence: `Bun wrote no report`, or `Bun's report could not be
   * read: <the reason>`; `undefined` when the report was read. Set for a lane that passed too, but
   * only a lane that failed shows it, as the failure log is written for failed lanes.
   */
  reportProblem: string | undefined;
  /** The script's own sentence when the lane ended early (`endedEarly`), else `undefined`. */
  sentence: string | undefined;
  /**
   * The lane's console but for its passing tests' lines (`(pass)`, `(skip)`, `(todo)`, and the list
   * of failed tests Bun ends a long run with), kept when the lane failed (exit code not 0) and
   * nothing names the failure, when no report was read or when the console's blocks could not be
   * paired; else `undefined`, always so for a lane that exited 0.
   */
  console: string | undefined;
  /** Why the lane's console is shown beyond what the other fields say, one sentence each. */
  notes: string[];
}

/** A lane's report file that was found and read as text. */
export interface ReportText {
  /** The file's text, which the reader of runner/junit.ts reads. */
  text: string;
}

/** A lane's report file that is not there, or could not be read. */
export interface ReportMissing {
  /**
   * Why, in words that stand as the result's `reportProblem`: `Bun wrote no report` (a lane a
   * test ended by exiting writes none, as of 2026-11-28, Bun 1.4.4), or `Bun's report could not be
   * read: <why>`.
   */
  problem: string;
}

/** A lane's report file as the script found it. */
export type ReportFile = ReportText | ReportMissing;

/** What a lane leaves, which {@link laneResultOf} makes its result from. */
export interface LaneRun {
  /** The code the lane's `bun test` ended with, after the script's own turning of 0 into 1. */
  exitCode: number;
  /** The spec files the lane was given, as the script lists them (a leading `./` is ignored). */
  files: readonly string[];
  /** What the lane wrote on both streams, which may hold colour codes. */
  output: string;
  /** The lane's report file, or why there is none. */
  report: ReportFile;
  /** The script's own sentence when the lane ended early, else `undefined`. */
  sentence: string | undefined;
}

// An error block as the console holds it, with the header it sat under, if any
interface ConsoleBlock {
  // The spec file of the header before the block, or `undefined` when no header came before it
  file: string | undefined;
  // The block's lines
  text: string;
}

// What the console says of errors outside tests
interface ConsoleErrors {
  // The blocks found, in order
  blocks: ConsoleBlock[];
  // Whether a block was cut short: it has no line of dashes after its first line, or no closing one
  torn: boolean;
  // The count of errors Bun's summary states, or `undefined` when the console has no such line
  stated: number | undefined;
}

// Finds the blocks of errors outside tests in a lane's console, each with the file header before
// it, and the count Bun's summary gives of them
function errorsIn(output: string): ConsoleErrors {
  // 1. Each line read in order: a header names the file of the blocks after it, a block's lines are
  // taken whole to its closing line of dashes (so a header-like line inside one is not a header)
  const lines = withoutEscapes(output).split('\n');
  const blocks: ConsoleBlock[] = [];
  let file: string | undefined;
  let torn = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (FILE_HEADER.test(line)) {
      file = plainPath(line.slice(0, -1));
    } else if (line.startsWith(BLOCK_START)) {
      // The opening rule and the closing one, or the block is cut short
      const opening = index + 1;
      let closing = opening + 1;
      while (closing < lines.length && !BLOCK_RULE.test(lines[closing] ?? '')) {
        closing += 1;
      }
      if (!BLOCK_RULE.test(lines[opening] ?? '') || closing >= lines.length) {
        torn = true;
        blocks.push({ file, text: line });
        continue;
      }
      blocks.push({ file, text: lines.slice(index, closing + 1).join('\n') });
      index = closing;
    }
  }

  // 2. The count Bun's summary states: the last such line, as a test may print one of its own
  const counts = [...withoutEscapes(output).matchAll(ERROR_COUNT)].map((match) => match[1]);
  const last = counts.at(-1);
  return { blocks, torn, stated: last === undefined ? undefined : Number(last) };
}

// What the blocks of a failed lane say once paired to files, or why they cannot be
type Paired =
  { loadFailures: LaneBlock[]; unhandled: LaneBlock[]; noTests: string[] } | { problem: string };

// What is read of a report: every part of it the lane's result needs
type Report = Pick<JunitReport, 'tested' | 'failed' | 'outside'>;

// The errors outside tests as the report names them, split by whether their file has a test: such a
// file ran, and the others failed to load
function outsideOf({ tested, outside }: Report): Pick<LaneResult, 'loadFailures' | 'unhandled'> {
  const blocks = outside.map(({ file, text }: JunitOutsideError) => ({
    file,
    text: text.trimEnd()
  }));
  return {
    loadFailures: blocks.filter(({ file }) => !tested.includes(file)),
    unhandled: blocks.filter(({ file }) => tested.includes(file))
  };
}

// Pairs a failed lane's console blocks to its files, for certain or not at all: a block under the
// header of a file with no test in the report is that file's load failure; under the header of a
// file with one, an error kept with that file; a lane file with neither a test nor a block ran no
// test. With several workers Bun prints an error wherever a worker's message lands, which at times
// is under another file's header (as of 2026-11-28, Bun 1.4.4), so every doubt refuses
function pairBlocks(errors: ConsoleErrors, lane: string[], { tested, outside }: Report): Paired {
  // 1. What makes pairing unsafe: a block cut short, a count of errors that differs from the blocks
  // found, a block under no header or under a file the lane does not hold
  if (errors.torn) {
    return { problem: 'an error block in the console is cut short' };
  }
  if (errors.blocks.length !== (errors.stated ?? 0)) {
    return {
      problem: `Bun's summary states ${errors.stated ?? 0} errors outside tests and the console holds ${errors.blocks.length} blocks`
    };
  }
  const paired: LaneBlock[] = [];
  for (const { file, text } of errors.blocks) {
    if (file === undefined) {
      return { problem: 'an error block in the console sits under no file' };
    }
    if (!lane.includes(file)) {
      return { problem: `an error block sits under ${file}, which is not one of the lane's files` };
    }
    paired.push({ file, text });
  }

  // 2. The errors the report names, which have to be there: a file with more of them than blocks has
  // one printed under another file's header
  const countIn = (list: readonly { file: string }[], file: string) =>
    list.filter((one) => one.file === file).length;
  const short = lane.find((file) => countIn(outside, file) > countIn(paired, file));
  if (short !== undefined) {
    return {
      problem: `Bun's report names an error outside tests in ${short}, which the console has under another file`
    };
  }

  // 3. The files with no test in the report, and which of them a block names
  const testless = lane.filter((file) => !tested.includes(file));
  const loadFailures = paired.filter(({ file }) => testless.includes(file));
  const unhandled = paired.filter(({ file }) => tested.includes(file));
  const noTests = testless.filter((file) => countIn(loadFailures, file) === 0);

  // 4. An error under a file that ran and that the report doesn't name there, with a file that has no
  // block of its own, may be that file's load failure printed under another's header: the two cannot
  // be told apart
  const isUnnamed = unhandled.some(({ file }) => countIn(unhandled, file) > countIn(outside, file));
  if (isUnnamed && noTests.length > 0) {
    return {
      problem: `an error block sits under a file that ran while ${noTests.join(', ')} has no block of its own, so it may be that file's load failure`
    };
  }
  return { loadFailures, unhandled, noTests };
}

/**
 * Keeps what a lane's console says but for its passing tests: its lines without the ones of tests
 * that did not fail (`(pass)`, `(skip)`, `(todo)`) and without the list of failed tests Bun ends a
 * long run with, which repeats failures already printed, and without colour codes.
 *
 * @param output - What the lane wrote on both streams.
 * @returns The lines that are left, without trailing blank lines.
 */
export function withoutPassingTests(output: string): string {
  // The lines in order: a test that ended well is left out, and so is the recap and its `(fail)`
  // lines
  const kept: string[] = [];
  let recap = false;
  for (const line of withoutEscapes(output).split('\n')) {
    if (RECAP_START.test(line)) {
      recap = true;
    } else if (recap && FAILED_LINE.test(line)) {
      continue;
    } else {
      recap = false;
      if (!ENDED_TEST.test(line)) {
        kept.push(line);
      }
    }
  }
  return kept.join('\n').trimEnd();
}

// Reads the lane's report into its failures, refusing one that names a file the lane was not given;
// `{ problem }` is the whole sentence the result gives
function readReport(report: ReportFile, lane: string[]): Report | { problem: string } {
  // 1. No file, or one that could not be read
  if ('problem' in report) {
    return report;
  }

  // 2. The text read as a report; a report the reader refuses is not guessed at
  const read = readJunit(report.text);
  if ('problem' in read) {
    return { problem: `Bun's report could not be read: ${read.problem}` };
  }

  // 3. Every file in it must be one the lane was given: a report of another run, or of a changed
  // list, would put a failure under a file that did not run here
  const outside = read.report.files.find((file) => !lane.includes(file));
  if (outside !== undefined) {
    return {
      problem: `Bun's report could not be read: it names ${outside}, which is not one of the lane's files`
    };
  }
  return read.report;
}

/**
 * Makes one result of what a lane leaves, by these rules. A lane that passed (exit code 0) shows
 * nothing, but for the failures a report names. A lane that failed shows the failed tests its
 * report names, each under its own file; the files that failed to load, each with the console's
 * block for it (a file with no test in the report, with a block under its header), and the errors
 * Bun printed outside tests under files that ran; a file with neither a test nor a block is only
 * noted as having no tests. When the console's blocks could not be paired to files for certain, the
 * errors outside tests are those the report names, as it has them. The lane's console is kept, but
 * for its passing tests' lines, when the blocks could not be paired, when the lane failed and
 * nothing is named, and when no report was read (`Bun wrote no report`, or one the reader refused).
 *
 * @param run - What the lane left.
 * @returns The result, whole: every field set.
 */
export function laneResultOf(run: LaneRun): LaneResult {
  // 1. The report, read against the files the lane was given
  const lane = run.files.map(plainPath);
  const read = readReport(run.report, lane);
  const failed = 'problem' in read ? [] : read.failed;
  const reportProblem = 'problem' in read ? read.problem : undefined;
  const result: LaneResult = {
    failed,
    ...('problem' in read ? { loadFailures: [], unhandled: [] } : outsideOf(read)),
    noTests: [],
    reportProblem,
    sentence: run.sentence,
    console: undefined,
    notes: []
  };

  // 2. A lane that passed shows nothing more: Bun's exit code is the verdict
  if (run.exitCode === 0) {
    return result;
  }

  // 3. A failed lane with a report read: its console's blocks paired to its files, for certain, in
  // place of what the report names, or not at all
  if (!('problem' in read)) {
    const paired = pairBlocks(errorsIn(run.output), lane, read);
    if ('problem' in paired) {
      result.notes.push(
        `Its console is shown, as errors outside tests could not be told to their files: ${paired.problem}.`
      );
    } else {
      result.loadFailures = paired.loadFailures;
      result.unhandled = paired.unhandled;
      result.noTests = paired.noTests;
    }
  }

  // 4. The console shown when nothing names the failure, when no report was read, or when the
  // blocks could not be paired
  const named = failed.length + result.loadFailures.length + result.unhandled.length > 0;
  if (!named || reportProblem !== undefined || result.notes.length > 0) {
    result.console = withoutPassingTests(run.output);
  }
  return result;
}

/**
 * Says whether a result names a failure: a failed test, a file that failed to load or an error
 * outside tests. A lane whose `bun test` exited 0 and whose result does, is a failure Bun's exit
 * code hid.
 *
 * @param result - A lane's result.
 * @returns True when the result names any.
 */
export function namesFailure(result: LaneResult): boolean {
  return result.failed.length + result.loadFailures.length + result.unhandled.length > 0;
}

/**
 * Writes a failed test's full title for a person: its describes and its name, joined by ` > `.
 * Bun's `(unnamed)`, the name of a failed `beforeAll` or `afterAll`, is said in words, as the
 * report does not tell which of the two it was (as of 2026-11-28, Bun 1.4.4), and an empty name is
 * written `(no name)`. Bun's writer drops control characters from a name instead of escaping them
 * (as of 2026-11-28, Bun 1.4.4), so a title may lack some the test's name has.
 *
 * @param test - A failed test of a report.
 * @returns The title, on one line, every control character written as its code.
 */
export function titleOf(test: JunitFailedTest): string {
  // A test or describe called '' is written `(no name)`, so no part of the title is blank
  const parts = [
    ...test.describes,
    test.name === '(unnamed)' ? '(a beforeAll or an afterAll)' : test.name
  ];
  return printableLine(parts.map((part) => (part === '' ? '(no name)' : part)).join(' > '));
}

/**
 * Writes where a failed test failed: the error's first frame (`file:line:col`, which may be a
 * helper's file), else the test's own line (`file:line`), else its file, as a failed `beforeAll`
 * with no frame has no line.
 *
 * @param test - A failed test of a report.
 * @returns The place, on one line, every control character written as its code.
 */
export function placeText(test: JunitFailedTest): string {
  const { place, line, file } = test;
  const text =
    place !== undefined
      ? `${place.file}:${place.line}:${place.column}`
      : line !== undefined
        ? `${file}:${line}`
        : file;
  return printableLine(text);
}
