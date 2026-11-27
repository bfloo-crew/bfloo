// What the log of a failed run says and what it is called: the failed tests found in Bun's output,
// the order the tests ran in, the file's name and the text of the log

import { describe, expect, test } from 'bun:test';

import {
  failedTestsIn,
  type FailureLog,
  logName,
  type LogStep,
  logText,
  orderOf,
  UNKNOWN_FILE
} from './failure-log.ts';

// What Bun prints for a lane where two tests of one file and one of another failed, as it prints it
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

// The failed test's error in the two runs below, as Bun printed it
const PARALLEL_ERROR = [
  '15 |   });',
  '16 | ',
  "17 |   test('lists three tables with a comma before the last', () => {",
  "18 |     const tables = joinedWords([asName('users'), asName('orders'), asName('invoices')]);",
  '19 | ',
  "20 |     expect(plain(tables)).toBe('users, orders, and invoices');",
  '                               ^',
  'error: expect(received).toBe(expected)',
  '',
  'Expected: "users, orders, and invoices"',
  'Received: "users, orders and invoices"',
  '',
  '      at <anonymous> (/repo/src/demo-failure.unit.spec.ts:20:27)'
];

// What Bun printed for a lane of two files in 12 workers, the first with a failing test, the second
// passing (its 26 `(pass)` lines cut to two), in the person's form, as the failure logs of
// 2026-11-27 hold it: the `(fail)` line BEFORE its error, and, the output being long, the list of
// failed tests before the counts, which repeats the test
const PARALLEL_FAIL_FIRST = [
  'bun test v1.4.4 (5d9cc0f4f) 12x PARALLEL',
  '',
  'src/demo-failure.unit.spec.ts:',
  '(pass) joinedWords > lists one table alone [0.35ms]',
  '(pass) joinedWords > lists two tables with "and" [0.07ms]',
  '(fail) joinedWords > lists three tables with a comma before the last [0.17ms]',
  ...PARALLEL_ERROR,
  '',
  'src/words.unit.spec.ts:',
  '(pass) marks > read back as plain text with the name unquoted [0.39ms]',
  '(pass) plain > reads a sentence back as text, its marks dropped [0.04ms]',
  '',
  '1 tests failed:',
  '(fail) joinedWords > lists three tables with a comma before the last [0.17ms]',
  '',
  ' 28 pass',
  ' 1 fail',
  ' 32 expect() calls',
  'Ran 29 tests across 2 files. [49.00ms]'
].join('\n');

// The same lane as Bun printed it on another run: the error BEFORE the `(fail)` line
const PARALLEL_ERROR_FIRST = [
  'bun test v1.4.4 (5d9cc0f4f) 12x PARALLEL',
  '',
  'src/demo-failure.unit.spec.ts:',
  '(pass) joinedWords > lists one table alone [0.55ms]',
  '(pass) joinedWords > lists two tables with "and" [0.07ms]',
  ...PARALLEL_ERROR,
  '(fail) joinedWords > lists three tables with a comma before the last [0.33ms]',
  '',
  'src/words.unit.spec.ts:',
  '(pass) marks > read back as plain text with the name unquoted [0.10ms]',
  '(pass) plain > reads a sentence back as text, its marks dropped [7.98ms]',
  '',
  '1 tests failed:',
  '(fail) joinedWords > lists three tables with a comma before the last [0.33ms]',
  '',
  ' 28 pass',
  ' 1 fail',
  ' 32 expect() calls',
  'Ran 29 tests across 2 files. [71.00ms]'
].join('\n');

// A failed lane
const failedLane: LogStep = {
  name: 'Quick lane',
  command: ['bun', 'test', '--isolate', './src/a.unit.spec.ts'],
  exitCode: 1,
  output: OUTPUT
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
      output: 'container lane output\n'
    }
  ]
};

describe('failedTestsIn', () => {
  test('names each failed test with its full title and the file Bun printed it under', () => {
    expect(failedTestsIn(OUTPUT)).toEqual([
      { title: 'outer > inner > fails here', file: 'src/a.unit.spec.ts' },
      { title: 'top fails', file: 'src/a.unit.spec.ts' },
      { title: 'each 2', file: 'src/b.unit.spec.ts' }
    ]);
  });

  test('names none for output with no failed test', () => {
    expect(failedTestsIn('error: Cannot find module "x"\n(pass) fine [1ms]')).toEqual([]);
  });

  test('says unknown file for a failure before any file line', () => {
    expect(failedTestsIn('(fail) lonely [1ms]')).toEqual([{ title: 'lonely', file: UNKNOWN_FILE }]);
  });

  test('reads a line Bun coloured', () => {
    expect(
      failedTestsIn('\x1b[1msrc/a.unit.spec.ts:\x1b[0m\n\x1b[31m(fail) x\x1b[0m [1ms]')
    ).toEqual([{ title: 'x', file: 'src/a.unit.spec.ts' }]);
  });

  test.each([
    { order: 'the `(fail)` line before its error', output: PARALLEL_FAIL_FIRST },
    { order: 'the error before its `(fail)` line', output: PARALLEL_ERROR_FIRST }
  ])(
    'names a failure once under its own file, with $order, the list Bun ends with not read',
    ({ output }) => {
      expect(failedTestsIn(output)).toEqual([
        {
          title: 'joinedWords > lists three tables with a comma before the last',
          file: 'src/demo-failure.unit.spec.ts'
        }
      ]);
    }
  );

  test('reads each failure of a run with a list of two, under its own file', () => {
    const output = [
      'a.unit.spec.ts:',
      '(fail) one [0.1ms]',
      '',
      'b.unit.spec.ts:',
      '(fail) two [0.1ms]',
      '',
      '2 tests failed:',
      '(fail) one [0.1ms]',
      '(fail) two [0.1ms]',
      '',
      ' 2 fail'
    ].join('\n');

    expect(failedTestsIn(output)).toEqual([
      { title: 'one', file: 'a.unit.spec.ts' },
      { title: 'two', file: 'b.unit.spec.ts' }
    ]);
  });
});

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

  test('names the failed tests before the output', () => {
    const text = logText(log);

    expect(text).toContain(
      'Failed tests (3):\n' +
        '  outer > inner > fails here  (src/a.unit.spec.ts)\n' +
        '  top fails  (src/a.unit.spec.ts)\n' +
        '  each 2  (src/b.unit.spec.ts)'
    );
    expect(text.indexOf('Failed tests (3):')).toBeLessThan(text.indexOf('====='));
  });

  test.each([
    { order: 'the `(fail)` line before its error', output: PARALLEL_FAIL_FIRST },
    { order: 'the error before its `(fail)` line', output: PARALLEL_ERROR_FIRST }
  ])(
    'counts a failed test once where Bun printed the list of failed tests, with $order',
    ({ output }) => {
      const text = logText({ ...log, steps: [{ ...failedLane, output }] });

      expect(text).toContain(
        'Failed tests (1):\n' +
          '  joinedWords > lists three tables with a comma before the last  (src/demo-failure.unit.spec.ts)\n\n'
      );
    }
  );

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

  test('takes the terminal colours out of the output', () => {
    const text = logText({ ...log, steps: [{ ...failedLane, output: '\x1b[31m(fail) x\x1b[0m' }] });

    expect(text).not.toContain('\x1b');
  });

  test('gives the flags and the random order the run had', () => {
    const text = logText({ ...log, flags: ['--randomize', '--seed=9'] });

    expect(text).toContain('Order: random, seed 9');
    expect(text).toContain('Flags: --randomize --seed=9');
  });
});
