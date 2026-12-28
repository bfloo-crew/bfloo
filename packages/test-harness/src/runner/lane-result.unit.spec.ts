// What a lane makes of its run (runner/lane-result.ts), without Bun: each row of the rules by the
// exit code, the report and the console, over reports and consoles Bun wrote
// (runner/junit.fixtures.ts, runner/lane-result.fixtures.ts), and every case in which the console's
// blocks cannot be paired to files for certain

import { describe, expect, test } from 'bun:test';

import { ASSERTIONS, CRASH, PASSING, UNREADABLE } from './junit.fixtures.ts';
import { readJunit } from './junit.ts';
import {
  CRASHED_CONSOLE,
  EXITED_CONSOLE,
  LOADS_CONSOLE,
  LOADS_FILES,
  LOADS_REPORT,
  RECAP_CONSOLE,
  SERIAL_CONSOLE,
  SEVERAL_CONSOLE,
  SEVERAL_FILES,
  SEVERAL_REPORT
} from './lane-result.fixtures.ts';
import {
  laneResultOf,
  namesFailure,
  placeText,
  titleOf,
  withoutPassingTests
} from './lane-result.ts';

// The sentence the result gives for a report that is not there
const NO_REPORT = 'Bun wrote no report';

// The files of `LOADS_FILES` whose load failure the report names, in its order
const NAMED_BY_REPORT = ['help.spec.ts', 'miss.spec.ts', 'syn.spec.ts'];

// One block of the console, as Bun prints a load failure, with the lines around it
function block(message: string): string {
  return `# Unhandled error between tests\n-------------------------------\nerror: ${message}\n-------------------------------\n`;
}

// A console of one file `ok.spec.ts` with the given text between its header and its summary, whose
// summary states `errors` errors
function consoleOf(middle: string, errors: number): string {
  return `bun test v1.4.4 (5d9cc0f4f)\n\nok.spec.ts:\n${middle}\n\n 1 pass\n${
    errors === 0 ? '' : ` ${errors} error${errors === 1 ? '' : 's'}\n`
  }Ran 1 test across 1 file. [2.00ms]\n`;
}

describe('laneResultOf, a lane that passed', () => {
  test('shows nothing for a report with no failure', () => {
    const result = laneResultOf({
      exitCode: 0,
      files: ['ok.spec.ts'],
      output: consoleOf('(pass) fine', 0),
      report: { text: PASSING },
      sentence: undefined
    });

    expect(result).toEqual({
      failed: [],
      loadFailures: [],
      unhandled: [],
      noTests: [],
      reportProblem: undefined,
      sentence: undefined,
      console: undefined,
      notes: []
    });
  });

  test('shows nothing for a lane in which no test ran and Bun wrote no report', () => {
    const result = laneResultOf({
      exitCode: 0,
      files: ['ok.spec.ts'],
      output: 'bun test v1.4.4 (5d9cc0f4f)\n\nRan 0 tests across 1 file. [1.00ms]\n',
      report: { problem: NO_REPORT },
      sentence: undefined
    });

    expect(namesFailure(result)).toBe(false);
    expect(result.console).toBeUndefined();
  });

  test('names a file its report says failed to load, though Bun ended with 0', () => {
    const result = laneResultOf({
      exitCode: 0,
      files: LOADS_FILES,
      output: '',
      report: { text: LOADS_REPORT },
      sentence: undefined
    });

    expect(result.loadFailures.map(({ file }) => file)).toEqual(NAMED_BY_REPORT);
    expect(namesFailure(result)).toBe(true);
  });

  test('names a failed test its report holds, which the script turns into a failure', () => {
    // A lane that exited 0 with a failure in its report: Bun's exit code would hide it
    const result = laneResultOf({
      exitCode: 0,
      files: ['ok.spec.ts', 'crash.spec.ts'],
      output: '',
      report: { text: CRASH },
      sentence: undefined
    });

    expect(namesFailure(result)).toBe(true);
  });
});

describe('laneResultOf, a lane that failed with its report read', () => {
  const result = laneResultOf({
    exitCode: 1,
    files: LOADS_FILES,
    output: LOADS_CONSOLE,
    report: { text: LOADS_REPORT },
    sentence: undefined
  });

  test('names the failed test under its own file', () => {
    expect(result.failed.map((test) => [test.file, test.name, test.line])).toEqual([
      ['fail.spec.ts', 'bad', 2]
    ]);
  });

  test("names each file that failed to load with the console's block under its header", () => {
    expect(result.loadFailures).toEqual([
      {
        file: 'miss.spec.ts',
        text:
          '# Unhandled error between tests\n' +
          '-------------------------------\n' +
          "error: Cannot find module './nowhere.ts' from '/repo/miss.spec.ts'\n" +
          '-------------------------------'
      },
      {
        file: 'syn.spec.ts',
        text:
          '# Unhandled error between tests\n' +
          '-------------------------------\n' +
          '2 | const x = => 1;\n' +
          '              ^\n' +
          'error: Unexpected =>\n' +
          '    at /repo/syn.spec.ts:2:11\n' +
          '-------------------------------'
      },
      {
        file: 'help.spec.ts',
        text:
          '# Unhandled error between tests\n' +
          '-------------------------------\n' +
          "1 | throw new Error('helper at load');\n" +
          '              ^\n' +
          'error: helper at load\n' +
          '      at /repo/helper.ts:1:11\n' +
          '-------------------------------'
      }
    ]);
  });

  test('names a file with several syntax errors, whose suite in the report is empty', () => {
    const several = laneResultOf({
      exitCode: 1,
      files: SEVERAL_FILES,
      output: SEVERAL_CONSOLE,
      report: { text: SEVERAL_REPORT },
      sentence: undefined
    });

    expect(several.loadFailures).toEqual([
      { file: 'two.spec.ts', text: expect.stringContaining('This constant must be initialized') }
    ]);
    expect(several.noTests).toEqual([]);
    expect(several.console).toBeUndefined();
  });

  test('notes a file with no block of its own as one that registered no tests, no failure', () => {
    expect(result.noTests).toEqual(['empty.spec.ts']);
    expect(result.unhandled).toEqual([]);
  });

  test('shows no console where the report and the blocks name every failure', () => {
    expect(result.console).toBeUndefined();
    expect(result.notes).toEqual([]);
    expect(result.reportProblem).toBeUndefined();
  });

  test('reads the same under a leading ./ in the lane files', () => {
    const dotted = laneResultOf({
      exitCode: 1,
      files: LOADS_FILES.map((file) => `./${file}`),
      output: LOADS_CONSOLE,
      report: { text: LOADS_REPORT },
      sentence: undefined
    });

    expect(dotted).toEqual(result);
  });

  test('tells a failure of a crashed worker from the report, with no block in the console', () => {
    const crashed = laneResultOf({
      exitCode: 1,
      files: ['crash.spec.ts', 'ok.spec.ts'],
      output: CRASHED_CONSOLE,
      report: { text: CRASH },
      sentence: undefined
    });

    expect(crashed.failed.map((test) => test.name)).toEqual(['(worker crashed)']);
    expect(crashed.console).toBeUndefined();
  });

  test('keeps an error outside a test with the file that ran, when no file lacks a block', () => {
    const unhandled = laneResultOf({
      exitCode: 1,
      files: ['ok.spec.ts'],
      output: consoleOf(`(pass) fine\n\n${block('late')}`, 1),
      report: { text: PASSING },
      sentence: undefined
    });

    expect(unhandled.unhandled.map((found) => found.file)).toEqual(['ok.spec.ts']);
    expect(unhandled.loadFailures).toEqual([]);
    expect(unhandled.console).toBeUndefined();
  });

  test('says a file that never ran, which the report lacks, as one with no tests', () => {
    const bailed = laneResultOf({
      exitCode: 1,
      files: ['crash.spec.ts', 'ok.spec.ts', 'later.spec.ts'],
      output: CRASHED_CONSOLE,
      report: { text: CRASH },
      sentence: undefined
    });

    expect(bailed.failed).toHaveLength(1);
    expect(bailed.noTests).toEqual(['later.spec.ts']);
  });
});

describe('laneResultOf, a lane that failed and nothing names the failure', () => {
  test("gives the console but for the passing tests' lines, after the harness's sentence", () => {
    const sentence = "Quick lane ended without Bun's summary: a test may have ended the process";

    const result = laneResultOf({
      exitCode: 1,
      files: ['ok.spec.ts'],
      output: consoleOf('(pass) fine', 0),
      report: { text: PASSING },
      sentence
    });

    expect(result.sentence).toBe(sentence);
    expect(result.console).toBe(
      'bun test v1.4.4 (5d9cc0f4f)\n\nok.spec.ts:\n\n 1 pass\nRan 1 test across 1 file. [2.00ms]'
    );
    expect(result.notes).toEqual([]);
  });

  test('gives the console for a report that holds failures of no file the lane has', () => {
    const result = laneResultOf({
      exitCode: 1,
      files: ['ok.spec.ts'],
      output: 'bun test\n(fail) x [1ms]\n',
      report: { text: ASSERTIONS },
      sentence: undefined
    });

    expect(result.failed).toEqual([]);
    expect(result.reportProblem).toBe(
      "Bun's report could not be read: it names assert.spec.ts, which is not one of the lane's files"
    );
    expect(result.console).toBe('bun test\n(fail) x [1ms]');
  });
});

describe('laneResultOf, a lane with no report or a refused one', () => {
  test('says Bun wrote no report and gives the console, for a lane a test ended', () => {
    const result = laneResultOf({
      exitCode: 1,
      files: ['exit.spec.ts'],
      output: EXITED_CONSOLE,
      report: { problem: NO_REPORT },
      sentence: "Container lane ended without Bun's summary: a test may have ended the process"
    });

    expect(result.reportProblem).toBe(NO_REPORT);
    expect(result.failed).toEqual([]);
    expect(result.loadFailures).toEqual([]);
    expect(result.console).toBe('bun test v1.4.4 (5d9cc0f4f)\n\nexit.spec.ts:');
  });

  test('tells no load failure for a lane with no report, but gives its console whole', () => {
    const result = laneResultOf({
      exitCode: 1,
      files: ['syn.spec.ts', 'empty.spec.ts'],
      output: SERIAL_CONSOLE,
      report: { problem: NO_REPORT },
      sentence: undefined
    });

    expect(result.loadFailures).toEqual([]);
    expect(result.noTests).toEqual([]);
    expect(result.console).toContain('error: Unexpected =>');
    expect(result.console).toContain('1 error');
  });

  test('says why a report could not be read, for one the reader refuses', () => {
    const result = laneResultOf({
      exitCode: 1,
      files: ['fffe.spec.ts'],
      output: 'bun test\n(fail) other [1ms]\n',
      report: { text: UNREADABLE },
      sentence: undefined
    });

    expect(result.reportProblem).toStartWith(
      "Bun's report could not be read: the report is not readable XML"
    );
    expect(result.console).toBe('bun test\n(fail) other [1ms]');
  });

  test('says a file that could not be read in the words it was given', () => {
    const result = laneResultOf({
      exitCode: 1,
      files: ['a.spec.ts'],
      output: 'x\n',
      report: { problem: "Bun's report could not be read: EACCES" },
      sentence: undefined
    });

    expect(result.reportProblem).toBe("Bun's report could not be read: EACCES");
  });

  test("refuses a report that names a file outside the lane, such as another lane or run's", () => {
    const result = laneResultOf({
      exitCode: 1,
      files: ['ok.spec.ts'],
      output: 'x\n',
      report: { text: LOADS_REPORT },
      sentence: undefined
    });

    expect(result.failed).toEqual([]);
    expect(result.reportProblem).toBe(
      "Bun's report could not be read: it names empty.spec.ts, which is not one of the lane's files"
    );
  });
});

describe('laneResultOf, console blocks that cannot be paired to files', () => {
  // Runs the lane of `LOADS_FILES` over a console changed to hold what the pairing must refuse
  const unpaired = (output: string, files = LOADS_FILES) =>
    laneResultOf({
      exitCode: 1,
      files,
      output,
      report: { text: LOADS_REPORT },
      sentence: undefined
    });

  test('shows the console, and the load failures as the report has them, when the count differs', () => {
    const result = unpaired(LOADS_CONSOLE.replace(' 3 errors', ' 4 errors'));

    expect(result.loadFailures.map(({ file }) => file)).toEqual(NAMED_BY_REPORT);
    expect(result.loadFailures[0]?.text).toBe('Error: helper at load\n      at helper.ts:1:11');
    expect(result.noTests).toEqual([]);
    expect(result.notes).toEqual([
      "Its console is shown, as errors outside tests could not be told to their files: Bun's summary states 4 errors outside tests and the console holds 3 blocks."
    ]);
    expect(result.console).toContain('error: Unexpected =>');
    expect(result.failed).toHaveLength(1);
  });

  test('shows the console when the summary has no count and a block is there', () => {
    const result = unpaired(LOADS_CONSOLE.replace(' 3 errors\n', ''));

    expect(result.notes[0]).toContain('states 0 errors outside tests');
    expect(result.console).toContain('error: Cannot find module');
  });

  test('shows the console when errors are counted and no block is found', () => {
    const result = unpaired(
      'bun test\n\nfail.spec.ts:\n(fail) bad [1ms]\n\n 1 fail\n 2 errors\nRan 1 test across 6 files.\n'
    );

    expect(result.notes[0]).toContain(
      'states 2 errors outside tests and the console holds 0 blocks'
    );
  });

  test('shows the console for a block under no header', () => {
    const result = unpaired(`bun test\n${block('x')}\n 1 error\nRan 1 test across 6 files.\n`);

    expect(result.notes[0]).toContain('sits under no file');
  });

  test("shows the console for a block under a file the lane doesn't hold", () => {
    const result = unpaired(`bun test\n\nother.spec.ts:\n${block('x')}\n 1 error\nRan 1 test.\n`);

    expect(result.notes[0]).toContain("other.spec.ts, which is not one of the lane's files");
  });

  test('shows the console for a block cut short, with no closing line of dashes', () => {
    const result = unpaired(
      'bun test\n\nmiss.spec.ts:\n# Unhandled error between tests\n-------------------------------\nerror: x\n 1 error\n'
    );

    expect(result.notes[0]).toContain('is cut short');
  });

  test("tells a load failure printed under another file's header by the report, and shows the console", () => {
    // The load failure of syn.spec.ts printed under ok.spec.ts's header, as workers' messages may land
    const output = LOADS_CONSOLE.replace(
      /syn\.spec\.ts:\n\n(# Unhandled[\s\S]*?-{31}\n)\n\n/,
      ''
    ).replace('ok.spec.ts:\n', (header) => `${header}${block('Unexpected =>')}`);

    const result = unpaired(output);

    expect(result.loadFailures.map(({ file }) => file)).toEqual(NAMED_BY_REPORT);
    expect(result.unhandled).toEqual([]);
    expect(result.notes[0]).toContain('an error outside tests in syn.spec.ts, which the console');
    expect(result.console).toContain('error: Unexpected =>');
  });

  test('shows the console when a block sits under a file that ran and a file has none of its own', () => {
    // The two syntax errors of two.spec.ts printed under ok.spec.ts's header: the report says nothing
    // of them, so whose they are can't be told
    const result = laneResultOf({
      exitCode: 1,
      files: SEVERAL_FILES,
      output: SEVERAL_CONSOLE.replace('ok.spec.ts:\n', '').replace('two.spec.ts:', 'ok.spec.ts:'),
      report: { text: SEVERAL_REPORT },
      sentence: undefined
    });

    expect([result.loadFailures, result.unhandled, result.noTests]).toEqual([[], [], []]);
    expect(result.notes[0]).toContain(
      "two.spec.ts has no block of its own, so it may be that file's"
    );
    expect(result.console).toContain('This constant must be initialized');
  });

  test('keeps a failed test named when the console is shown for the blocks', () => {
    const result = unpaired(LOADS_CONSOLE.replace(' 3 errors', ' 9 errors'));

    expect(result.failed.map((test) => test.name)).toEqual(['bad']);
    expect(namesFailure(result)).toBe(true);
  });

  test('is not misled by a header-like line inside a block', () => {
    const output = consoleOf(
      `${'# Unhandled error between tests\n-------------------------------\nerror: x\nsrc/inner.spec.ts:\n-------------------------------\n'}`,
      1
    );

    const result = laneResultOf({
      exitCode: 1,
      files: ['ok.spec.ts'],
      output,
      report: { text: PASSING },
      sentence: undefined
    });

    expect(result.unhandled.map((found) => found.file)).toEqual(['ok.spec.ts']);
  });

  test('reads a console Bun coloured', () => {
    const result = unpaired(
      LOADS_CONSOLE.replaceAll('\n\n', '\n\x1b[0m\n').replace(
        'miss.spec.ts:',
        '\x1b[1mmiss.spec.ts:\x1b[0m'
      )
    );

    expect(result.loadFailures.map((found) => found.file)).toEqual([
      'miss.spec.ts',
      'syn.spec.ts',
      'help.spec.ts'
    ]);
  });
});

describe('withoutPassingTests', () => {
  test('drops the lines of tests that did not fail, and the list of failed tests Bun ends with', () => {
    expect(withoutPassingTests(RECAP_CONSOLE)).toBe(
      [
        'bun test v1.4.4 (5d9cc0f4f) 2x PARALLEL',
        '',
        'fail.spec.ts:',
        '(fail) bad [0.17ms]',
        '',
        '',
        ' 1 pass',
        ' 1 fail',
        'Ran 2 tests across 1 file. [49.00ms]'
      ].join('\n')
    );
  });

  test('keeps everything else, and takes the colours out', () => {
    expect(
      withoutPassingTests('\x1b[32m(pass) a\x1b[0m\nerror: boom\n  (pass) not a test line\n')
    ).toBe('error: boom\n  (pass) not a test line');
  });
});

describe('titleOf and placeText', () => {
  // The failed tests of a real report, by name
  const report = readJunit(ASSERTIONS);
  if ('problem' in report) {
    throw new Error(`the reader refused a real report: ${report.problem}`);
  }
  const tests = report.report.failed;
  const named = (name: string) => {
    const found = tests.find((test) => test.name === name);
    if (found === undefined) {
      throw new Error(`no failed test ${name} in the report`);
    }
    return found;
  };

  test('joins the describes and the name', () => {
    expect(titleOf(named('nested fails'))).toBe('outer > inner > nested fails');
    expect(titleOf(named('toBe fails'))).toBe('toBe fails');
  });

  test('writes an empty name or describe as (no name)', () => {
    expect(titleOf({ ...named('toBe fails'), describes: ['', 'in'], name: '' })).toBe(
      '(no name) > in > (no name)'
    );
  });

  test('says a hook in words, as the report calls it (unnamed)', () => {
    expect(titleOf({ ...named('toBe fails'), describes: ['S'], name: '(unnamed)' })).toBe(
      'S > (a beforeAll or an afterAll)'
    );
  });

  test("gives the error's first frame as the place, a helper's file included", () => {
    expect(placeText(named('toBe fails'))).toBe('assert.spec.ts:10:13');
    expect(placeText(named('helper frame'))).toBe('helper.ts:2:32');
  });

  test("gives the test's own line when the error has no frame", () => {
    expect(placeText(named('timeout'))).toBe('assert.spec.ts:36');
  });

  test('gives the file alone when the test has neither a frame nor a line', () => {
    expect(placeText({ ...named('timeout'), line: undefined })).toBe('assert.spec.ts');
  });

  test('writes a control character of a name as its code', () => {
    expect(titleOf({ ...named('toBe fails'), name: 'a\x1b[31mb' })).not.toContain('\x1b');
  });
});
