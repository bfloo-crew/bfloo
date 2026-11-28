// The report of a failed Tests check, from hand-made results and source given from memory (no file
// is read): each kind of failure (a test with a place and the source around it, a place in a
// helper's file, an unreadable file, a file that failed to load, a lane that ended with no report,
// a step), what is made safe, and the package with no results shown by the script's console, in
// both forms

import { describe, expect, test } from 'bun:test';

import {
  CONSOLE_LINES,
  failureReport,
  MAX_PRINTED_LINES,
  type ReportInput
} from './failure-report.ts';
import type { FailuresFile, FailuresLane, FailuresTest } from './failures-file.ts';

// The package's folder, relative to the repository's root
const FOLDER = 'packages/words';

// The text of an assertion that failed at the place `testWith` names
const ASSERTION_TEXT =
  'AssertionError: expect(received).toBe(expected)\n\nExpected: "a"\nReceived: "b"\n\n      at src/demo.unit.spec.ts:20:27\n';

// A failed test, with what a test changes
function testWith(fields: Partial<FailuresTest> = {}): FailuresTest {
  return {
    file: 'src/demo.unit.spec.ts',
    line: 17,
    describes: ['joinedWords'],
    name: 'lists three tables',
    type: 'AssertionError',
    message: 'expect(received).toBe(expected)',
    text: ASSERTION_TEXT,
    place: { file: 'src/demo.unit.spec.ts', line: 20, column: 27 },
    ...fields
  };
}

// A failed lane with nothing in it, and what a test changes
function laneWith(fields: Partial<FailuresLane> = {}): FailuresLane {
  return {
    name: 'Quick lane',
    line: 'Quick lane: 2 spec files, 12 workers',
    exitCode: 1,
    failed: [],
    loadFailures: [],
    unhandled: [],
    noTests: [],
    reportProblem: null,
    sentence: null,
    console: null,
    notes: [],
    ...fields
  };
}

// The results of the package `@bfloo/words`, with what a test changes
function fileWith(fields: Partial<FailuresFile> = {}): FailuresFile {
  return {
    version: 1,
    package: { name: '@bfloo/words', folder: FOLDER },
    steps: [],
    lanes: [laneWith({ failed: [testWith()] })],
    ...fields
  };
}

// The sources of a report of one lane of the words package holding the tests given
const failing = (...failed: FailuresTest[]) => ({
  failures: [fileWith({ lanes: [laneWith({ failed })] })]
});

// The sources of a report of one lane of the words package, with what a test changes in the lane
const inLane = (fields: Partial<FailuresLane>) => ({
  failures: [fileWith({ lanes: [laneWith(fields)] })]
});

// A failed test whose error's place is the one given in the demo spec file
const placedAt = (line: number, column: number) =>
  testWith({ place: { file: 'src/demo.unit.spec.ts', line, column } });

// The repository's root, which no file is read from
const ROOT = '/repo';

// The source files the words package has, by their paths in it: the demo spec has 25 lines, `line
// N` each, but the 20th, which is a line of code
const SOURCES: Record<string, string> = {
  'src/demo.unit.spec.ts': `${Array.from({ length: 25 }, (_, index) =>
    index === 19
      ? "    expect(plain(tables)).toBe('users, orders, and invoices');"
      : `line ${index + 1}`
  ).join('\n')}\n`,
  'src/helper.ts': 'a\nb\nexport const boom = 1;\n'
};

// Reads a source file from memory: the words package's, by its path in it
function readSource(root: string, folder: string, file: string): string | undefined {
  return root === ROOT && folder === FOLDER ? SOURCES[file] : undefined;
}

// The report, in a pipe (no colour) unless colours are given, whole or cut
function reportOf(
  sources: Partial<ReportInput>,
  root: string,
  form: 'whole' | 'cut' = 'whole',
  colours: 0 | 16 = 0
): string {
  return failureReport(
    { failures: [], missing: [], output: '', packages: ['@bfloo/words'], ...sources },
    { root, colours, read: readSource }
  )[form];
}

describe('failureReport, a failed test', () => {
  test('shows its package, lane, title, place, the source around the place and the error', () => {
    const report = reportOf({ failures: [fileWith()] }, ROOT);

    expect(report).toBe(
      [
        '@bfloo/words',
        'Quick lane: 2 spec files, 12 workers',
        '',
        '✗ joinedWords > lists three tables',
        '  src/demo.unit.spec.ts:20:27',
        '',
        '  15 | line 15',
        '  16 | line 16',
        '  17 | line 17',
        '  18 | line 18',
        '  19 | line 19',
        "  20 |     expect(plain(tables)).toBe('users, orders, and invoices');",
        '                                 ^',
        '  AssertionError: expect(received).toBe(expected)',
        '',
        '  Expected: "a"',
        '  Received: "b"',
        '',
        '        at src/demo.unit.spec.ts:20:27'
      ].join('\n')
    );
  });

  test('puts the caret under the first column, and under a high one', () => {
    const first = reportOf(failing(placedAt(20, 1)), ROOT);
    const high = reportOf(failing(placedAt(20, 60)), ROOT);

    expect(first).toContain('\n  20 |     expect(plain(tables))');
    expect(first).toContain(`\n${' '.repeat(7)}^\n`);
    expect(high).toContain(`\n${' '.repeat(7 + 59)}^\n`);
  });

  test('shows the lines from the first when the failure is near the top', () => {
    const report = reportOf(failing(placedAt(3, 2)), ROOT);

    expect(report).toContain('  1 | line 1\n  2 | line 2\n  3 | line 3\n       ^\n');
  });

  test('shows the first frame, which may be a helper’s file, and its source', () => {
    const test = testWith({ place: { file: 'src/helper.ts', line: 3, column: 8 } });

    const report = reportOf(failing(test), ROOT);

    expect(report).toContain('\n  src/helper.ts:3:8\n');
    expect(report).toContain('  3 | export const boom = 1;\n');
  });

  test('shows the test’s own line, and its source, when the error has no frame', () => {
    const test = testWith({
      place: null,
      text: 'TimeoutError: test timed out',
      type: 'TimeoutError'
    });

    const report = reportOf(failing(test), ROOT);

    expect(report).toContain('\n  src/demo.unit.spec.ts:17\n');
    expect(report).toContain('  17 | line 17\n  TimeoutError: test timed out');
    expect(report).not.toContain('^');
  });

  test('shows only the file when the test has no line and the error no frame', () => {
    const test = testWith({ place: null, line: null, name: '(unnamed)', describes: ['server'] });

    const report = reportOf(failing(test), ROOT);

    expect(report).toContain(
      '✗ server > (a beforeAll or an afterAll)\n  src/demo.unit.spec.ts\n\n'
    );
    expect(report).not.toContain(' | ');
  });

  test.each([
    ['a file that does not exist', { file: 'src/nothere.ts', line: 2, column: 1 }],
    ['a line beyond the file’s end', { file: 'src/demo.unit.spec.ts', line: 99, column: 1 }],
    ['a folder', { file: 'src', line: 1, column: 1 }]
  ])('leaves out the source and keeps the rest for %s', (_, place) => {
    const report = reportOf(failing(testWith({ place })), ROOT);

    expect(report).not.toContain(' | ');
    expect(report).toContain('✗ joinedWords > lists three tables');
    expect(report).toContain('  Expected: "a"');
  });

  test('leaves out the source when the package folder has no such source', () => {
    const report = reportOf(
      { failures: [fileWith({ package: { name: '@bfloo/words', folder: 'packages/none' } })] },
      ROOT
    );

    expect(report).not.toContain(' | ');
    expect(report).toContain('Received: "b"');
  });

  test('shows both errors of a text that holds two, whole', () => {
    const text =
      'Error: first\n\n      at src/demo.unit.spec.ts:20:27\n\nError: second (afterEach)\n\n      at src/demo.unit.spec.ts:24:3\n';

    const report = reportOf(failing(testWith({ text })), ROOT);

    expect(report).toContain('  Error: first\n');
    expect(report).toContain('  Error: second (afterEach)\n');
    expect(report).toContain('        at src/demo.unit.spec.ts:24:3');
  });

  test('says the type and message of a failure whose report has no text', () => {
    const test = testWith({
      text: '',
      place: null,
      line: null,
      type: 'TimeoutError',
      message: 'test timed out'
    });

    const report = reportOf(failing(test), ROOT);

    expect(report).toContain('\n\n  TimeoutError: test timed out');
  });

  test('says a nameless test and a nameless describe in words', () => {
    const report = reportOf(failing(testWith({ describes: [''], name: '' })), ROOT);

    expect(report).toContain('✗ (no name) > (no name)\n');
  });

  test('removes every control character a test chose, so none acts on the terminal', () => {
    const esc = String.fromCharCode(27);
    const test = testWith({
      describes: [`d${esc}]0;owned\u0007`],
      name: `n${esc}[31mame\rx\ny\u0000`,
      text: `Error: m${esc}[2Jessage\r\nline\u0008two\n`,
      place: { file: `src/a${esc}[1mb.ts`, line: 1, column: 1 }
    });

    const report = reportOf(failing(test), ROOT);

    expect(report).toContain('✗ d > name x y\n');
    expect(report).toContain('  src/ab.ts:1:1\n');
    expect(report).toContain('  Error: message\n  linetwo');
    // eslint-disable-next-line no-control-regex -- the control characters are what is looked for
    expect(report).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f]/);
  });

  test('paints the mark red, the name bold, the place cyan and the source dim, in colour', () => {
    const report = reportOf({ failures: [fileWith()] }, ROOT, 'whole', 16);

    expect(report).toContain('\x1b[31m✗\x1b[39m \x1b[1mjoinedWords > lists three tables\x1b[22m');
    expect(report).toContain('\x1b[36msrc/demo.unit.spec.ts:20:27\x1b[39m');
    expect(report).toContain('  \x1b[2m19 | line 19\x1b[22m');
    expect(report).toContain('\x1b[1m@bfloo/words\x1b[22m');
  });

  test('keeps a message line that GitHub would run as it is, for the CI fence to hold', () => {
    const test = testWith({ name: '::error::x', text: '::error::x\n  ::add-mask::x\n' });

    const report = reportOf(failing(test), ROOT);

    expect(report).toContain('✗ joinedWords > ::error::x');
    expect(report).toContain('\n  ::error::x\n    ::add-mask::x');
  });
});

describe('failureReport, other failures', () => {
  test('says a file that failed to load, with its block whole', () => {
    const block = {
      file: 'src/broken.unit.spec.ts',
      text: "# Unhandled error between tests\n-----\nerror: Cannot find module './x.ts'\n-----"
    };

    const report = reportOf(inLane({ loadFailures: [block] }), ROOT);

    expect(report).toBe(
      [
        '@bfloo/words',
        'Quick lane: 2 spec files, 12 workers',
        '',
        '✗ src/broken.unit.spec.ts failed to load',
        '  # Unhandled error between tests',
        '  -----',
        "  error: Cannot find module './x.ts'",
        '  -----'
      ].join('\n')
    );
  });

  test('says an error outside a test under a file that ran, with its block', () => {
    const block = {
      file: 'src/a.unit.spec.ts',
      text: '# Unhandled error between tests\nerror: late'
    };

    const report = reportOf(inLane({ unhandled: [block] }), ROOT);

    expect(report).toContain('✗ error outside a test, in src/a.unit.spec.ts\n  # Unhandled error');
    expect(report).toContain('  error: late');
  });

  test('says a lane that ended with no report: the sentence, the reason, then the console, dim', () => {
    const lane = {
      name: 'Container lane',
      line: 'Container lane: 2 spec files, one at a time',
      reportProblem: 'Bun wrote no report',
      sentence: "Container lane ended without Bun's summary: a test may have ended the process",
      console: 'src/a-exits.docker.spec.ts:\nline two',
      notes: []
    };

    const report = reportOf(inLane(lane), ROOT);

    expect(report).toBe(
      [
        '@bfloo/words',
        'Container lane: 2 spec files, one at a time',
        "✗ Container lane ended without Bun's summary: a test may have ended the process",
        '  Bun wrote no report',
        "  Its output, but for its passing tests' lines:",
        '  src/a-exits.docker.spec.ts:',
        '  line two'
      ].join('\n')
    );
  });

  test('says the reason no report was read when no note does', () => {
    const lane = { reportProblem: "Bun's report could not be read: bad", console: 'out' };

    const report = reportOf(inLane(lane), ROOT);

    expect(report).toContain('✗ Quick lane failed with exit code 1');
    expect(report).toContain(
      "  Bun's report could not be read: bad\n  Its output, but for its passing tests' lines:\n  out"
    );
  });

  test("cuts the package's absolute folder from the paths in a block, and only that", () => {
    const text = [
      '# Unhandled error between tests',
      '-----',
      'error: boom',
      `    at ${ROOT}/${FOLDER}/src/broken.unit.spec.ts:7:32`,
      `    at ${ROOT}/other/src/x.ts:1:1`,
      '-----'
    ].join('\n');

    const report = reportOf(
      inLane({ loadFailures: [{ file: 'src/broken.unit.spec.ts', text }] }),
      ROOT
    );

    expect(report).toContain('\n      at src/broken.unit.spec.ts:7:32\n');
    expect(report).toContain(`\n      at ${ROOT}/other/src/x.ts:1:1\n`);
    expect(report).not.toContain(`${ROOT}/${FOLDER}/`);
  });

  test('says a lane that failed and names nothing, so no failure is empty', () => {
    const report = reportOf(inLane({}), ROOT);

    expect(report).toContain(
      '✗ Quick lane failed with exit code 1, and its results name no failed test'
    );
  });

  test('says the files with no tests as one note line, not a failure', () => {
    const noTests = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => `${name}.spec.ts`);

    const report = reportOf(inLane({ failed: [testWith()], noTests }), ROOT);

    expect(report).toEndWith(
      '\n\n• 7 files with no tests: a.spec.ts, b.spec.ts, c.spec.ts, d.spec.ts, e.spec.ts, and 2 more'
    );
  });

  test('says a step that failed, in the harness’s words, before the lanes', () => {
    const file = fileWith({
      steps: [
        { name: 'Build', exitCode: 1, sentence: 'The build failed: exit code 1' },
        { name: 'Docker', exitCode: 3, sentence: null }
      ],
      lanes: []
    });

    const report = reportOf({ failures: [file] }, ROOT);

    expect(report).toBe(
      [
        '@bfloo/words',
        '',
        '✗ Build: The build failed: exit code 1',
        '',
        '✗ Docker: failed with exit code 3'
      ].join('\n')
    );
  });

  test('says a results file that names no step and no lane', () => {
    const report = reportOf({ failures: [fileWith({ lanes: [] })] }, ROOT);

    expect(report).toContain('✗ Its results file names no failed test, lane or step');
  });

  test('shows each package, then each lane, in order', () => {
    const second = laneWith({
      line: null,
      name: 'Quick lane, PostgreSQL 17',
      failed: [testWith({ name: 'third' })]
    });
    const other = fileWith({
      package: { name: '@bfloo/other', folder: 'packages/other' },
      lanes: [
        laneWith({
          name: 'Container lane',
          line: 'Container lane: 1 spec file, one at a time',
          failed: [testWith({ name: 'second' })]
        })
      ]
    });
    const words = fileWith({ lanes: [laneWith({ failed: [testWith()] }), second] });

    const report = reportOf({ failures: [words, other] }, ROOT);
    const at = (text: string) => report.indexOf(text);

    expect(at('@bfloo/words')).toBeLessThan(at('lists three tables'));
    expect(at('lists three tables')).toBeLessThan(at('Quick lane, PostgreSQL 17\n'));
    expect(at('Quick lane, PostgreSQL 17\n')).toBeLessThan(at('third'));
    expect(at('third')).toBeLessThan(at('@bfloo/other'));
    expect(at('@bfloo/other\nContainer lane: 1 spec file')).toBeGreaterThan(-1);
  });
});

describe('failureReport, a package with no results', () => {
  // What the script printed for it: passing tests' lines, a failure, the runner's lines
  const output = [
    '@bfloo/words test: src/a.unit.spec.ts:',
    '@bfloo/words test: (pass) a > fine [0.10ms]',
    '@bfloo/words test: (fail) a > broken [0.10ms]',
    '@bfloo/words test:  1 fail',
    '@bfloo/words test: Exited with code 1',
    '@bfloo/cli test: (fail) not mine',
    'error: script "test" exited with code 1'
  ].join('\n');

  test('says which package and why, then its console but for its passing tests’ lines', () => {
    const missing = [
      { package: '@bfloo/words', why: 'its failed run wrote a log but no results file' }
    ];

    const report = reportOf({ missing, output }, ROOT);

    expect(report).toBe(
      [
        '@bfloo/words',
        '',
        '✗ No results to show: its failed run wrote a log but no results file',
        "  Its output, but for its passing tests' lines:",
        '  src/a.unit.spec.ts:',
        '  (fail) a > broken [0.10ms]',
        '   1 fail'
      ].join('\n')
    );
  });

  test('says so when the package printed nothing', () => {
    const missing = [
      { package: '@bfloo/words', why: 'it ended with code 1 and its run wrote no results file' }
    ];

    const report = reportOf({ missing, output: '' }, ROOT);

    expect(report).toContain('  It printed nothing.');
  });

  test('shows the last lines of a long console in the cut form and all of it in the whole one', () => {
    const lines = Array.from({ length: 100 }, (_, index) => `@bfloo/words test: out ${index}`);
    const sources = {
      missing: [{ package: '@bfloo/words', why: 'no results file' }],
      output: lines.join('\n')
    };

    const cut = reportOf(sources, ROOT, 'cut');
    const whole = reportOf(sources, ROOT, 'whole');

    expect(cut).toContain(
      `  … ${100 - CONSOLE_LINES} earlier lines left out\n  out ${100 - CONSOLE_LINES}\n`
    );
    expect(cut).not.toContain('out 59\n  out 60');
    expect(cut).toEndWith('  out 99');
    expect(whole).toContain('  out 0\n  out 1\n');
    expect(whole).toEndWith('  out 99');
  });

  test('shows all the script printed when no package is told to have failed', () => {
    const printed =
      'error: script "test" exited with code 1\n$ bun run --workspaces --if-present test';

    const report = reportOf({ output: printed }, ROOT);

    expect(report).toBe(
      [
        '✗ The tests failed, and no package says which of them',
        "  Its output, but for its passing tests' lines:",
        '  error: script "test" exited with code 1'
      ].join('\n')
    );
  });

  test('says nothing when there is nothing to say, so the output stays as the script printed it', () => {
    expect(reportOf({}, ROOT)).toBe('');
  });

  test('shows a package’s results and another package’s missing ones together', () => {
    const sources = {
      failures: [fileWith()],
      missing: [{ package: '@bfloo/cli', why: 'no results file' }],
      output: '@bfloo/cli test: boom',
      packages: ['@bfloo/words', '@bfloo/cli']
    };

    const report = reportOf(sources, ROOT);

    expect(report).toContain('✗ joinedWords > lists three tables');
    expect(report).toContain(
      "@bfloo/cli\n\n✗ No results to show: no results file\n  Its output, but for its passing tests' lines:\n  boom"
    );
  });
});

describe('failureReport, the cut form', () => {
  test('is the whole report when it fits', () => {
    const sources = { failures: [fileWith()] };

    expect(reportOf(sources, ROOT, 'cut')).toBe(reportOf(sources, ROOT, 'whole'));
  });

  test('leaves out whole failures, never part of one, and names them', () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      testWith({
        name: `test ${index}`,
        text: Array.from({ length: 30 }, (__, n) => `error ${n}`).join('\n')
      })
    );

    const cut = reportOf(failing(...many), ROOT, 'cut');
    const lines = cut.split('\n');
    const shown = many.filter((test) => cut.includes(`✗ joinedWords > ${test.name}\n`));

    expect(lines.length).toBeLessThanOrEqual(150);
    expect(shown.length).toBeGreaterThan(1);
    expect(shown.length).toBeLessThan(12);
    // Each failure shown has all its 30 lines, and each left out is named
    expect(lines.filter((line) => line.startsWith('  error ')).length).toBe(shown.length * 30);
    expect(cut).toContain(`${12 - shown.length} more failure`);
    expect(cut).toContain('✗ joinedWords > test 11  src/demo.unit.spec.ts:20:27');
  });

  test('names the package and the lane of each failure it leaves out', () => {
    const long = (name: string) =>
      testWith({ name, text: Array.from({ length: 80 }, (_, n) => `error ${n}`).join('\n') });
    const words = fileWith({ lanes: [laneWith({ failed: [long('one'), long('two')] })] });
    const other = fileWith({
      package: { name: '@bfloo/other', folder: 'packages/other' },
      lanes: [laneWith({ name: 'Quick lane, PostgreSQL 17', failed: [long('two')] })]
    });

    const cut = reportOf({ failures: [words, other] }, ROOT, 'cut');

    expect(cut).toContain(
      '✗ joinedWords > two  src/demo.unit.spec.ts:20:27  (@bfloo/words, Quick lane)'
    );
    expect(cut).toContain(
      '✗ joinedWords > two  src/demo.unit.spec.ts:20:27  (@bfloo/other, Quick lane, PostgreSQL 17)'
    );
  });

  test('keeps the note of the files with no tests when no failure is left out', () => {
    const long = testWith({ text: Array.from({ length: 160 }, (_, n) => `error ${n}`).join('\n') });
    const words = fileWith({ lanes: [laneWith({ failed: [long], noTests: ['a.spec.ts'] })] });

    const cut = reportOf({ failures: [words] }, ROOT, 'cut');

    expect(cut).toEndWith('  error 159\n\n• 1 file with no tests: a.spec.ts');
  });
});

describe('failureReport, what a run printed without end', () => {
  // A console of more lines than any report shows
  const endless = Array.from({ length: MAX_PRINTED_LINES + 600 }, (_, n) => `out ${n}`).join('\n');

  test('shows the last lines of a lane’s console in both forms, and says how many it left out', () => {
    const lane = { reportProblem: 'Bun wrote no report', console: endless };

    const whole = reportOf(inLane(lane), ROOT, 'whole');
    const cut = reportOf(inLane(lane), ROOT, 'cut');

    expect(whole.split('\n').length).toBeLessThan(MAX_PRINTED_LINES + 20);
    expect(whole).toContain('  … 600 earlier lines left out\n  out 600\n');
    expect(whole).toEndWith(`  out ${MAX_PRINTED_LINES + 599}`);
    expect(cut.split('\n').length).toBeLessThan(CONSOLE_LINES + 20);
  });

  test('shows the last lines of an error block outside a test', () => {
    const block = { file: 'src/a.unit.spec.ts', text: endless };

    const whole = reportOf(inLane({ unhandled: [block] }), ROOT, 'whole');

    expect(whole.split('\n').length).toBeLessThan(MAX_PRINTED_LINES + 20);
    expect(whole).toContain('  … 600 earlier lines left out\n');
  });

  test('shows the last lines of a package’s console, when it has no results', () => {
    const output = Array.from(
      { length: MAX_PRINTED_LINES + 600 },
      (_, n) => `@bfloo/words test: out ${n}`
    );
    const missing = [{ package: '@bfloo/words', why: 'no results file' }];

    const whole = reportOf({ missing, output: output.join('\n') }, ROOT, 'whole');

    expect(whole.split('\n').length).toBeLessThan(MAX_PRINTED_LINES + 20);
    expect(whole).toContain('  … 600 earlier lines left out\n');
  });
});
