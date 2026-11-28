// The report of a failed Tests check, made from what the harness wrote of each failed package
// (failures-file.ts) and, for a package with none to read, what the test script printed
// (console-lines.ts): each package by its name, each failed lane by its line as printed, each
// failed test as `✗ <title>`, its place, the lines of source around it and the error's whole text;
// what failed in other ways (a file that failed to load, a lane that ended with no report, a step
// such as the build) in the same shape; and, for a package whose results can't be read, why, with
// its console. The report is made twice: whole (CI, where nothing is cut) and cut between failures
// (failure-cut.ts); a console or a block of text a run printed is limited in both, as the harness
// keeps them whole in its JSON and the log has them whole. Everything a test wrote is made safe
// first (plain-text.ts), so no name or message can act on the terminal; the layout is
// `docs/architecture.md`'s, "verify"

import { join, sep } from 'node:path';

import { type Colours, type Look, MARKS, paint } from '@bfloo/terminal';

import type { MissingFailures } from './collect-failures.ts';
import { consoleLines } from './console-lines.ts';
import { count } from './count.ts';
import { cutPieces, joinPieces, type Piece } from './failure-cut.ts';
import type { FailuresBlock, FailuresFile, FailuresLane, FailuresTest } from './failures-file.ts';
import { withoutControlCodes } from './plain-text.ts';
import { frameLines, sourceOf } from './source-frame.ts';

/** How many of a console's last lines a cut report shows. */
export const CONSOLE_LINES = 40;

/**
 * How many of the last lines of a console or of a block of text a report shows at most, whole or
 * cut: what a run printed can be endless, and the log of the run holds it all.
 */
export const MAX_PRINTED_LINES = 400;

// How many files with no tests a note names before it counts the rest
const MAX_NO_TESTS = 5;

/** What a report is made from. */
export interface ReportInput {
  /** The failures of each package whose results were read. */
  failures: readonly FailuresFile[];
  /** The packages that failed with no results to read, and why. */
  missing: readonly MissingFailures[];
  /** What the test script printed, which a package with no results is shown by. */
  output: string;
  /** The names of the packages with a test script, which tell the output's lines by package. */
  packages: readonly string[];
}

/** Where the report is made and how it is painted. */
export interface FailureContext {
  /** The repository's root, which a package's folder is relative to. */
  root: string;
  /** How many colours the report is shown in; none for a pipe. */
  colours: Colours;
  /**
   * Reads a source file's text: the repository's root, the package's folder as its results file
   * names it and the file, as the failure names it. `sourceOf` (source-frame.ts), which reads
   * only inside the repository, when left out: only a specification passes its own.
   */
  read?: (root: string, folder: string, file: string) => string | undefined;
}

/** A report in its two forms. */
export interface FailureReport {
  /** Every failure whole, for where nothing is cut. */
  whole: string;
  /** The report cut to its limit between failures, for where it is. */
  cut: string;
}

// One line of text, made safe: control codes removed and any break inside it a space
const oneLine = (text: string) => withoutControlCodes(text).replace(/[\r\n\t]+/g, ' ');

// A text of several lines, made safe, its line breaks all `\n`, no blank lines at its end
const linesOf = (text: string) =>
  withoutControlCodes(text).replace(/\r\n?/g, '\n').trimEnd().split('\n');

// What a failed `beforeAll` or `afterAll` is called in Bun's report (`titleOf` in the harness says
// it in the same words)
const UNNAMED = '(unnamed)';

// A failed test's title: its describes and its name joined by ` > `, a part with no name written
// `(no name)`, and Bun's name for a `beforeAll` said in words
function titleOf(test: FailuresTest): string {
  const parts = [
    ...test.describes,
    test.name === UNNAMED ? '(a beforeAll or an afterAll)' : test.name
  ];
  return parts.map((part) => (part === '' ? '(no name)' : oneLine(part))).join(' > ');
}

// Where a failed test failed: the error's first frame, else the test's own line, else its file
function placeOf(test: FailuresTest): string {
  const { place, line, file } = test;
  return oneLine(
    place !== null
      ? `${place.file}:${place.line}:${place.column}`
      : line !== null
        ? `${file}:${line}`
        : file
  );
}

// The last `limit` lines of a text's lines, with a line saying how many came before when there are
// more
function tailOf(lines: readonly string[], limit: number): string[] {
  if (lines.length <= limit) {
    return [...lines];
  }
  const left = lines.length - limit;
  return [`… ${count(left, 'earlier line')} left out`, ...lines.slice(-limit)];
}

// The lines of a console to show: its last `CONSOLE_LINES` in a cut report, its last
// `MAX_PRINTED_LINES` in the whole one
function consoleTail(lines: readonly string[], cut: boolean): string[] {
  return tailOf(lines, cut ? CONSOLE_LINES : MAX_PRINTED_LINES);
}

// What the report is made with: the looks, the folder sources are read in, and whether it is cut
interface Maker {
  // Text in a look, in the report's colours
  looked: (text: string, look: Look) => string;
  // The failure mark in its colour
  fail: string;
  // Whether the report is the cut form, which shows a console's last lines only
  cut: boolean;
  // The repository's root
  root: string;
  // Reads a source file's text, by the root, the package's folder and the file
  read: (root: string, folder: string, file: string) => string | undefined;
}

// A failure's line in a cut report that leaves it out, which says whose it is: the package, and the
// lane when it has one, after the failure's own words
function summaryOf(line: string, whose: string, make: Maker): string {
  return `${line}  ${make.looked(`(${whose})`, 'dim')}`;
}

// A block of text set under a failure's first lines: indented, in a look when it has one
function indented(lines: readonly string[], make: Maker, look?: Look): string[] {
  return lines.map((line) =>
    line === '' ? '' : `  ${look === undefined ? line : make.looked(line, look)}`
  );
}

// A failed test: its title, its place, the source around it, then the error's whole text; `folder`
// is the package's as its results file names it, and `whose` its package and lane
function testPiece(test: FailuresTest, folder: string, whose: string, make: Maker): Piece {
  // 1. The title, bold and whole, and the place, in the colour of a path
  const title = titleOf(test);
  const place = placeOf(test);
  const lines = [`${make.fail} ${make.looked(title, 'bold')}`, `  ${make.looked(place, 'cyan')}`];

  // 2. The source around the place: the error's first frame, else the test's own line, read from
  // inside the package's folder; a place with no line shows none
  const where =
    test.place !== null
      ? { file: test.place.file, line: test.place.line, column: test.place.column }
      : test.line !== null
        ? { file: test.file, line: test.line, column: null }
        : undefined;
  const sourceFile = where === undefined ? undefined : make.read(make.root, folder, where.file);
  const frame =
    where === undefined || sourceFile === undefined
      ? undefined
      : frameLines(sourceFile, where.line, where.column);
  const source = frame === undefined ? [] : indented(frame, make, 'dim');

  // 3. The error's whole text; a failure whose report holds none says its type and message
  const text =
    test.text.trim() !== ''
      ? test.text
      : [test.type, test.message ?? ''].filter((part) => part !== '').join(': ');
  return {
    lines: [...lines, '', ...source, ...indented(linesOf(text), make)],
    blank: true,
    summary: summaryOf(
      `${make.fail} ${make.looked(title, 'bold')}  ${make.looked(place, 'cyan')}`,
      whose,
      make
    )
  };
}

// An error Bun printed outside a test: a heading, then the console's block for it, its last lines,
// with the package's absolute folder cut from the paths Bun wrote in it, so they read as the rest of
// the report's do, relative to the package; `folder` is the package's as its results file names it
function blockPiece(
  heading: string,
  block: FailuresBlock,
  folder: string,
  whose: string,
  make: Maker
): Piece {
  const file = make.looked(oneLine(block.file), 'cyan');
  const title = `${make.fail} ${heading.replace('<file>', file)}`;
  const prefix = `${join(make.root, folder)}${sep}`;
  const text = block.text.split(prefix).join('');
  return {
    lines: [title, ...indented(tailOf(linesOf(text), MAX_PRINTED_LINES), make)],
    blank: true,
    summary: summaryOf(title, whose, make)
  };
}

// The line that says what the console shown below it is, or that there is none to show
function consoleIntro(empty: boolean): string {
  return empty ? 'It printed nothing.' : "Its output, but for its passing tests' lines:";
}

// What went wrong with a lane as a whole: the harness's sentence (or that it failed, with its exit
// code), the reason no report was read, the harness's notes, then the console it kept; none when
// the lane's failed tests, files and errors say it all
function laneProblemPiece(
  lane: FailuresLane,
  named: boolean,
  whose: string,
  make: Maker
): Piece | undefined {
  // 1. Whether there is anything to say beyond what the lane's failures name
  const says =
    lane.sentence !== null ||
    lane.reportProblem !== null ||
    lane.console !== null ||
    lane.notes.length > 0;
  if (named && !says) {
    return undefined;
  }

  // 2. The sentence, the reason (unless a note says it already), and the notes
  const head = oneLine(
    lane.sentence ??
      `${lane.name} failed with exit code ${lane.exitCode}${named ? '' : ', and its results name no failed test'}`
  );
  const notes = lane.notes.map(oneLine);
  const reason =
    lane.reportProblem === null ||
    notes.some((note) => note.includes(oneLine(lane.reportProblem ?? ''))) ||
    head.includes(oneLine(lane.reportProblem))
      ? []
      : [oneLine(lane.reportProblem)];

  // 3. The console the harness kept, dim, after the line that says what it is; a lane that is only
  // this has no failure before it to set it apart from, its line is enough
  const printed = lane.console === null ? [] : consoleTail(linesOf(lane.console), make.cut);
  const intro = lane.console === null ? [] : [consoleIntro(lane.console.trim() === '')];
  const title = `${make.fail} ${head}`;
  return {
    lines: [
      title,
      ...indented([...reason, ...notes, ...intro], make),
      ...indented(printed, make, 'dim')
    ],
    blank: named,
    summary: summaryOf(title, whose, make)
  };
}

// The note of the files a lane has no tests in: a note, never a failure
function noTestsPiece(files: readonly string[], make: Maker): Piece {
  const shown = files.slice(0, MAX_NO_TESTS).map((file) => make.looked(oneLine(file), 'cyan'));
  const more = files.length > MAX_NO_TESTS ? [`and ${files.length - MAX_NO_TESTS} more`] : [];
  // The bullet is the note's own: `MARKS` (the terminal's table of marks) holds the marks of a
  // spinner's endings only
  const bullet = make.looked('•', 'gray');
  return {
    lines: [
      `${bullet} ${count(files.length, 'file')} with no tests: ${[...shown, ...more].join(', ')}`
    ],
    blank: true,
    note: true
  };
}

// One package's failures: its name, each step that failed, then each failed lane
function packagePieces(file: FailuresFile, make: Maker): Piece[] {
  // 1. The package's name, bold, and where its sources are: its folder, which `make.read` reads
  // only when it is inside the repository, whatever the results file says
  const name = oneLine(file.package.name);
  const folder = file.package.folder;
  const pieces: Piece[] = [{ lines: [make.looked(name, 'bold')], blank: true }];

  // 2. The steps that failed and are no lane, as the harness says them
  for (const step of file.steps) {
    const said = oneLine(step.sentence ?? `failed with exit code ${step.exitCode}`);
    const title = `${make.fail} ${oneLine(step.name)}: ${said}`;
    pieces.push({ lines: [title], blank: true, summary: summaryOf(title, name, make) });
  }

  // 3. Each lane that failed: its line as printed, then what failed in it
  for (const [index, lane] of file.lanes.entries()) {
    const whose = `${name}, ${oneLine(lane.name)}`;
    pieces.push({
      lines: [make.looked(oneLine(lane.line ?? lane.name), 'dim')],
      blank: index > 0 || file.steps.length > 0
    });
    const failures = [
      ...lane.failed.map((test) => testPiece(test, folder, whose, make)),
      ...lane.loadFailures.map((block) =>
        blockPiece('<file> failed to load', block, folder, whose, make)
      ),
      ...lane.unhandled.map((block) =>
        blockPiece('error outside a test, in <file>', block, folder, whose, make)
      )
    ];
    const problem = laneProblemPiece(lane, failures.length > 0, whose, make);
    pieces.push(
      ...failures,
      ...(problem === undefined ? [] : [problem]),
      ...(lane.noTests.length > 0 ? [noTestsPiece(lane.noTests, make)] : [])
    );
  }

  // 4. A file that names no step and no lane says nothing of what failed: never an empty failure
  if (file.steps.length === 0 && file.lanes.length === 0) {
    const title = `${make.fail} Its results file names no failed test, lane or step`;
    pieces.push({ lines: [title], blank: true, summary: summaryOf(title, name, make) });
  }
  return pieces;
}

// A failure with no results to show: why, then what the test script printed of it, but for the
// lines that say nothing of a failure
function consolePiece(
  title: string,
  lines: readonly string[],
  whose: string | undefined,
  make: Maker
): Piece {
  const shown = consoleTail(lines, make.cut);
  const intro = consoleIntro(lines.length === 0);
  const head = `${make.fail} ${title}`;
  return {
    lines: [head, ...indented([intro], make), ...indented(shown, make, 'dim')],
    blank: true,
    summary: whose === undefined ? head : summaryOf(head, whose, make)
  };
}

// The pieces of the whole report, in one form
function piecesOf(sources: ReportInput, context: FailureContext, cut: boolean): Piece[] {
  const make: Maker = {
    looked: (text, look) => paint(text, look, context.colours),
    fail: paint(MARKS.fail.mark, MARKS.fail.colour, context.colours),
    cut,
    root: context.root,
    read: context.read ?? sourceOf
  };
  const printed = consoleLines(sources.output, sources.packages);

  // 1. The packages whose results were read, then those with none, which the test script's own
  // lines stand in for
  const pieces = sources.failures.flatMap((file) => packagePieces(file, make));
  for (const { package: name, why } of sources.missing) {
    pieces.push(
      { lines: [make.looked(oneLine(name), 'bold')], blank: true },
      consolePiece(
        `No results to show: ${oneLine(why)}`,
        printed.byPackage.get(name) ?? [],
        oneLine(name),
        make
      )
    );
  }

  // 2. A run that failed with no package named as the one that failed: all it printed
  if (pieces.length === 0 && printed.all.length > 0) {
    pieces.push(
      consolePiece(
        'The tests failed, and no package says which of them',
        printed.all,
        undefined,
        make
      )
    );
  }
  return pieces;
}

/**
 * Makes the report of a failed Tests check, whole and cut.
 *
 * @param sources - The results read, the packages with none and why, and what the test script
 * printed.
 * @param context - The repository's root and the colours the report is shown in.
 * @returns The report in its two forms; the same empty text twice when there is nothing to say (no
 * results and no output), so the caller keeps the output it has.
 */
export function failureReport(sources: ReportInput, context: FailureContext): FailureReport {
  return {
    whole: joinPieces(piecesOf(sources, context, false)),
    cut: cutPieces(piecesOf(sources, context, true))
  };
}
