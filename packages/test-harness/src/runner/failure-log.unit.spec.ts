// What the log of a failed run says and what it is called: what each lane's result says (the failed
// tests under their files with their place, the files that failed to load, why a report is
// missing), the order the tests ran in, the file's name, the name of the JSON beside it and the text
// of the log

import { describe, expect, test } from 'bun:test';

import {
  type FailureLog,
  failuresName,
  logName,
  type LogStep,
  logText,
  orderOf
} from './failure-log.ts';
import { LOADS_CONSOLE, LOADS_FILES, LOADS_REPORT } from './lane-result.fixtures.ts';
import { type LaneResult, laneResultOf } from './lane-result.ts';

// What Bun printed for a lane where two tests of one file and one of another failed
const OUTPUT = [
  'bun test v1.4.4 (5d9cc0f4f) 12x PARALLEL',
  '',
  'src/a.unit.spec.ts:',
  'error: expect(received).toBe(expected)',
  '(fail) outer > inner > fails here [0.13ms]',
  '(pass) outer > inner > passes [0.05ms]',
  'error: boom',
  '(fail) top fails [1.20s]',
  '',
  'src/b.unit.spec.ts:',
  '(fail) each 2 [0.03ms]',
  '',
  ' 3 pass',
  ' 3 fail'
].join('\n');

// A result with the given fields and nothing else to say
function resultWith(fields: Partial<LaneResult>): LaneResult {
  return {
    failed: [],
    loadFailures: [],
    unhandled: [],
    noTests: [],
    reportProblem: undefined,
    sentence: undefined,
    console: undefined,
    notes: [],
    ...fields
  };
}

// A failed test of a report, as the reader makes it
function failedTest(
  fields: Partial<LaneResult['failed'][number]> & { file: string; name: string }
): LaneResult['failed'][number] {
  return {
    line: 4,
    describes: [],
    type: 'AssertionError',
    message: 'expect(received).toBe(expected)',
    text: '',
    place: undefined,
    ...fields
  };
}

// The result of a lane in which two tests of one file and one of another failed, one in a nested
// describe, one with a place in a helper's file
const failedResult = resultWith({
  failed: [
    failedTest({
      file: 'src/a.unit.spec.ts',
      describes: ['outer', 'inner'],
      name: 'fails here',
      place: { file: 'src/a.unit.spec.ts', line: 9, column: 21 }
    }),
    failedTest({
      file: 'src/a.unit.spec.ts',
      name: 'top fails',
      line: 20,
      place: { file: 'src/helper.ts', line: 2, column: 32 }
    }),
    failedTest({ file: 'src/b.unit.spec.ts', name: 'each 2', line: 7 })
  ]
});

// A failed lane
const failedLane: LogStep = {
  name: 'Quick lane',
  command: ['bun', 'test', '--isolate', './src/a.unit.spec.ts'],
  exitCode: 1,
  output: OUTPUT,
  result: failedResult
};

// A log of a run whose quick lane failed and whose container lane passed
const log: FailureLog = {
  date: new Date('2026-11-23T14:15:02.345Z'),
  pid: 4242,
  packageName: '@bfloo/cli',
  folder: '/repo/packages/cli',
  commit: 'abc1234, clean',
  workers: 8,
  flags: [],
  steps: [
    failedLane,
    {
      name: 'Container lane',
      command: ['bun', 'test', './src/c.docker.spec.ts'],
      exitCode: 0,
      output: 'container lane output\n',
      result: resultWith({})
    }
  ]
};

describe('orderOf', () => {
  test("is the files' own order when no flag asks for a random one", () => {
    expect(orderOf(['--bail'], '')).toBe("the files' own order");
  });

  test('gives the seed the person passed, as --seed=N or --seed N', () => {
    expect([orderOf(['--seed=42'], ''), orderOf(['--randomize', '--seed', '7'], '')]).toEqual([
      'random, seed 42',
      'random, seed 7'
    ]);
  });

  test('gives the seed Bun said when the person asked for a random order alone', () => {
    expect(orderOf(['--randomize'], 'bun test\n--seed=123456\n')).toBe('random, seed 123456');
  });

  test('takes a flag after --seed for no seed, and falls back to the one Bun said', () => {
    expect(orderOf(['--seed', '--randomize'], '--seed=99\n')).toBe('random, seed 99');
  });

  test("ignores a passed lane's seed, as the log gives only the failed lanes' output", () => {
    const text = logText({
      ...log,
      flags: ['--randomize'],
      steps: [
        { ...failedLane, output: 'bun test --seed=7\n(fail) a [1ms]\n' },
        { name: 'Container lane', exitCode: 0, output: 'bun test --seed=5\n' }
      ]
    });

    expect(text).toContain('Order: random, seed 7');
  });

  test('says when no seed can be found', () => {
    expect(orderOf(['--randomize'], 'no seed here')).toBe(
      'random, the seed not found in the output'
    );
  });
});

describe('logName', () => {
  test('is the UTC date and time, the package and the process', () => {
    expect(logName(log.date, '@bfloo/cli', 4242)).toBe('2026-11-23T141502Z-bfloo-cli-4242.log');
  });

  test('differs for two packages and two processes of the same second', () => {
    const names = [
      logName(log.date, '@bfloo/cli', 1),
      logName(log.date, '@bfloo/words', 1),
      logName(log.date, '@bfloo/cli', 2)
    ];

    expect(new Set(names).size).toBe(3);
  });

  test('sorts by time', () => {
    const earlier = logName(new Date('2026-11-23T09:00:00Z'), 'z', 1);
    const later = logName(new Date('2026-11-23T10:00:00Z'), 'a', 1);

    expect([later, earlier].sort()).toEqual([earlier, later]);
  });

  test('turns a package name with odd characters into a safe file name', () => {
    expect(logName(log.date, '../@x y/z', 1)).toBe('2026-11-23T141502Z-x-y-z-1.log');
  });
});

describe('failuresName', () => {
  test("is the log's name with the extension .json", () => {
    expect(failuresName(logName(log.date, '@bfloo/cli', 4242))).toBe(
      '2026-11-23T141502Z-bfloo-cli-4242.json'
    );
  });

  test("never gives the log's own name, even for a name that is no log's", () => {
    expect(failuresName('odd')).toBe('odd.json');
  });
});

describe('logText', () => {
  test('opens with the date, the commit, the package, the workers and the order', () => {
    const lines = logText(log).split('\n');

    expect(lines.slice(0, 7)).toEqual([
      'bfloo-test: the log of a failed run',
      'Date: 2026-11-23T14:15:02.345Z',
      'Package: @bfloo/cli',
      'Folder: /repo/packages/cli',
      'Commit: abc1234, clean',
      'Workers: 8 in the quick lane',
      "Order: the files' own order"
    ]);
  });

  test("gives each lane's command and how it ended", () => {
    const text = logText(log);

    expect(text).toContain(
      'Quick lane: failed, exit code 1\n  Command: bun test --isolate ./src/a.unit.spec.ts'
    );
    expect(text).toContain('Container lane: passed\n  Command: bun test ./src/c.docker.spec.ts');
  });

  test("names the lane's failed tests under their own files, each once, with its place", () => {
    const text = logText(log);

    expect(text).toContain(
      'Quick lane:\n' +
        '  Failed tests (3):\n' +
        '    src/a.unit.spec.ts\n' +
        '      outer > inner > fails here  (src/a.unit.spec.ts:9:21)\n' +
        '      top fails  (src/helper.ts:2:32)\n' +
        '    src/b.unit.spec.ts\n' +
        '      each 2  (src/b.unit.spec.ts:7)\n'
    );
    expect(text.indexOf('Failed tests (3):')).toBeLessThan(text.indexOf('====='));
    expect(text).not.toContain('Failed tests: none named.');
  });

  test('says each lane that failed apart, with a blank line between', () => {
    const text = logText({
      ...log,
      steps: [
        failedLane,
        {
          name: 'Container lane',
          exitCode: 1,
          output: 'x\n',
          result: resultWith({ failed: [failedTest({ file: 'src/c.docker.spec.ts', name: 'c' })] })
        }
      ]
    });

    expect(text).toContain(
      '      each 2  (src/b.unit.spec.ts:7)\n\nContainer lane:\n  Failed tests (1):\n    src/c.docker.spec.ts\n      c  (src/c.docker.spec.ts:4)\n'
    );
  });

  test('says the files that failed to load with the console block of each, and the files with no tests', () => {
    const result = laneResultOf({
      exitCode: 1,
      files: LOADS_FILES,
      output: LOADS_CONSOLE,
      report: { text: LOADS_REPORT },
      sentence: undefined
    });

    const text = logText({ ...log, steps: [{ ...failedLane, output: LOADS_CONSOLE, result }] });

    expect(text).toContain(
      '  Files that failed to load (3):\n' +
        '    miss.spec.ts\n' +
        '      # Unhandled error between tests\n' +
        '      -------------------------------\n' +
        "      error: Cannot find module './nowhere.ts' from '/repo/miss.spec.ts'\n" +
        '      -------------------------------\n' +
        '    syn.spec.ts\n'
    );
    expect(text).toContain(
      '  Files with no test in the report and no error of their own (no test registered, or never run): empty.spec.ts\n'
    );
    expect(text).not.toContain('Failed tests: none named.');
  });

  test('says an error outside tests under a file that ran', () => {
    const text = logText({
      ...log,
      steps: [
        {
          ...failedLane,
          result: resultWith({
            unhandled: [
              {
                file: 'src/a.unit.spec.ts',
                text: '# Unhandled error between tests\n-----\nerror: x\n-----'
              }
            ]
          })
        }
      ]
    });

    expect(text).toContain(
      '  Errors outside tests, under files that ran (1):\n    src/a.unit.spec.ts\n      # Unhandled error between tests\n'
    );
  });

  test('says why no report was read, the lane saying nothing else, and none named', () => {
    const text = logText({
      ...log,
      steps: [
        {
          ...failedLane,
          result: resultWith({
            reportProblem: 'Bun wrote no report',
            sentence: "Quick lane ended without Bun's summary: a test may have ended the process",
            console: 'bun test'
          })
        }
      ]
    });

    expect(text).toContain(
      'Failed tests: none named.\n' +
        'Quick lane:\n' +
        '  Bun wrote no report.\n' +
        "  Quick lane ended without Bun's summary: a test may have ended the process.\n" +
        '  What it printed, but for its passing tests, is in its whole output below.\n'
    );
  });

  test('says a note of the result, such as why the console is shown', () => {
    const text = logText({
      ...log,
      steps: [{ ...failedLane, result: resultWith({ notes: ['A note.'], console: 'x' }) }]
    });

    expect(text).toContain('Quick lane:\n  A note.\n');
  });

  test('holds the whole output of a failed lane, and none of a lane that passed', () => {
    const text = logText(log);

    expect(text).toContain(`===== Quick lane: its whole output =====\n${OUTPUT}\n`);
    expect(text).not.toContain('container lane output');
  });

  test('keeps every line of a long output', () => {
    const long = Array.from({ length: 5000 }, (_, index) => `line ${index}`).join('\n');

    const text = logText({ ...log, steps: [{ ...failedLane, output: long }] });

    expect(text).toContain(`${long}\n`);
  });

  test('says no test is named when a step failed without one, and holds what it printed', () => {
    const crashed: LogStep = { name: 'Build', exitCode: 2, output: 'error: build broke\n' };

    const text = logText({ ...log, workers: undefined, steps: [crashed] });

    expect(text).toContain('Failed tests: none named.');
    expect(text).toContain('===== Build: its whole output =====\nerror: build broke\n');
    expect(text).not.toContain('Workers:');
  });

  test('does not read a failed test from the console, only from the result', () => {
    const text = logText({
      ...log,
      steps: [{ ...failedLane, result: resultWith({}), output: '(fail) from the console [1ms]' }]
    });

    expect(text).toContain('Failed tests: none named.');
    expect(text).not.toContain('Failed tests (');
  });

  test('takes the terminal colours out of the output', () => {
    const text = logText({ ...log, steps: [{ ...failedLane, output: '\x1b[31m(fail) x\x1b[0m' }] });

    expect(text).not.toContain('\x1b');
  });

  test('writes a control character of a name or a file as its code', () => {
    const text = logText({
      ...log,
      steps: [
        {
          ...failedLane,
          result: resultWith({ failed: [failedTest({ file: 'a\x1b[31m.ts', name: 'b\x07' })] })
        }
      ]
    });

    const said = text.split('===== ')[0] ?? '';

    expect([said.includes('\x1b'), said.includes('\x07')]).toEqual([false, false]);
    expect(said).toContain('a\\u001b[31m.ts');
  });

  test('gives the flags and the random order the run had', () => {
    const text = logText({ ...log, flags: ['--randomize', '--seed=9'] });

    expect(text).toContain('Order: random, seed 9');
    expect(text).toContain('Flags: --randomize --seed=9');
  });
});
