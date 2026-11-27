// What a failed check shows of its output: a failed run of the tests cut down to what failed, each
// lane told apart and a lane that passed left out, the runner's own lines dropped, in both forms
// Bun prints (a `(pass)` line for each test, and without, as for an AI agent), from the lines Bun
// printed (test/bun-output.ts) and the lines `bun run --workspaces` printed for throwaway
// packages; and any output capped at 150 lines

import { describe, expect, test } from 'bun:test';

import {
  BUN_BANNER,
  BUN_FAILURES_AMONG_PASSES,
  BUN_FAILURES_AMONG_PASSES_AGENT,
  BUN_FAILURES_WITH_RECAP,
  BUN_LOAD_ERROR,
  BUN_NO_MATCH,
  BUN_PARALLEL_ERROR_FIRST,
  BUN_PARALLEL_FAIL_FIRST,
  BUN_PASSED,
  BUN_PROCESS_EXIT,
  BUN_WORKER_CRASH
} from './test/bun-output.ts';
import { capLines, MAX_LINES, trimFailure, trimTests } from './trim.ts';

// The names the manifests give the packages whose lines the specs here trim
const PACKAGES = ['@bfloo/alpha', '@bfloo/beta', '@bfloo/gamma', '@bfloo/cli', '@bfloo/words'];

// Lines as `bun run --workspaces` prints a package's: each with the package's name and ` test: `
const prefixed = (name: string, lines: readonly string[]) =>
  lines.map((line) => `${name} test: ${line}`);

// A lane as the harness prints it: its line, Bun's banner, then Bun's lines
const lane = (name: string, bun: readonly string[], files = 2) => [
  `${name}: ${files} spec files, 4 workers`,
  BUN_BANNER,
  ...bun
];

// What the harness prints at the end of a failed run: the suites skipped, the log's path last
const END = [
  '',
  '1 PostgreSQL suite skipped: Docker isn’t running.',
  'Log of this failed run: /repo/.test-failures/a.log'
];

// A package whose spec has two failing tests and a passing one that printed a line, as Bun wrote it
const ALPHA = [
  '@bfloo/alpha test: bun test v1.4.4 (5d9cc0f4f)',
  '@bfloo/alpha test: ',
  '@bfloo/alpha test: src/a.unit.spec.ts:',
  "@bfloo/alpha test: 4 |   test('fails here', () => { expect({a: 1, b: 2}).toEqual({a: 1, b: 3}); });",
  '@bfloo/alpha test:                                                       ^',
  '@bfloo/alpha test: error: expect(received).toEqual(expected)',
  '@bfloo/alpha test: ',
  '@bfloo/alpha test: - Expected  - 1',
  '@bfloo/alpha test: + Received  + 1',
  '@bfloo/alpha test: ',
  '@bfloo/alpha test:       at <anonymous> (src/a.unit.spec.ts:4:51)',
  '@bfloo/alpha test: (fail) thing > fails here [0.12ms]',
  '@bfloo/alpha test: error: boom',
  '@bfloo/alpha test:       at <anonymous> (src/a.unit.spec.ts:6:48)',
  '@bfloo/alpha test: (fail) thing > throws [0.03ms]',
  '@bfloo/alpha test: ',
  '@bfloo/alpha test:  2 pass',
  '@bfloo/alpha test:  2 fail',
  '@bfloo/alpha test:  3 expect() calls',
  '@bfloo/alpha test: Ran 4 tests across 1 file. [5.00ms]',
  '@bfloo/alpha test: Exited with code 1'
];

// A package whose spec file could not be loaded
const BETA = [
  '@bfloo/beta test: bun test v1.4.4 (5d9cc0f4f)',
  '@bfloo/beta test: ',
  '@bfloo/beta test: src/b.unit.spec.ts:',
  '@bfloo/beta test: ',
  '@bfloo/beta test: # Unhandled error between tests',
  '@bfloo/beta test: -------------------------------',
  "@bfloo/beta test: error: Cannot find module './missing.ts' from 'src/b.unit.spec.ts'",
  '@bfloo/beta test: -------------------------------',
  '@bfloo/beta test: ',
  '@bfloo/beta test:  1 pass',
  '@bfloo/beta test:  1 fail',
  '@bfloo/beta test:  1 error',
  '@bfloo/beta test: Ran 2 tests across 2 files. [6.00ms]',
  '@bfloo/beta test: Exited with code 1'
];

// A package whose tests all passed
const GAMMA = [
  '@bfloo/gamma test: bun test v1.4.4 (5d9cc0f4f)',
  '@bfloo/gamma test: ',
  '@bfloo/gamma test:  22 pass',
  '@bfloo/gamma test:  0 fail',
  '@bfloo/gamma test: Ran 22 tests across 1 file. [8.00ms]',
  '@bfloo/gamma test: Exited with code 0'
];

// The lines with each `(fail)` coloured red, as Bun writes it when colour is forced
const colouredFailures = (lines: readonly string[]) =>
  lines.map((line) => line.replace('(fail)', '\x1b[31m(fail)\x1b[0m'));

describe('trimTests', () => {
  test('keeps each failing test’s file, error and name, and the counts', () => {
    expect(trimTests(ALPHA.join('\n'), PACKAGES)).toBe(
      [
        '@bfloo/alpha',
        'src/a.unit.spec.ts:',
        "4 |   test('fails here', () => { expect({a: 1, b: 2}).toEqual({a: 1, b: 3}); });",
        '                                                      ^',
        'error: expect(received).toEqual(expected)',
        '',
        '- Expected  - 1',
        '+ Received  + 1',
        '',
        '      at <anonymous> (src/a.unit.spec.ts:4:51)',
        '(fail) thing > fails here [0.12ms]',
        'error: boom',
        '      at <anonymous> (src/a.unit.spec.ts:6:48)',
        '(fail) thing > throws [0.03ms]',
        ' 2 pass',
        ' 2 fail',
        ' 3 expect() calls',
        'Ran 4 tests across 1 file. [5.00ms]'
      ].join('\n')
    );
  });

  test('finds a failing test whose line Bun coloured, and shows it without the colour', () => {
    expect(trimTests(colouredFailures(ALPHA).join('\n'), PACKAGES)).toBe(
      trimTests(ALPHA.join('\n'), PACKAGES)
    );
  });

  test('leaves out a package whose tests all passed', () => {
    const trimmed = trimTests([...GAMMA, ...ALPHA].join('\n'), PACKAGES);

    expect(trimmed).not.toContain('gamma');
    expect(trimmed).toContain('@bfloo/alpha');
  });

  test('sorts the lines of packages that ran at the same time, by package', () => {
    const mixed = ALPHA.flatMap((line, index) => [line, BETA[index] ?? '']).filter(Boolean);

    const trimmed = trimTests(mixed.join('\n'), PACKAGES);

    expect(trimmed.indexOf('(fail) thing > throws')).toBeLessThan(trimmed.indexOf('@bfloo/beta'));
  });

  test('keeps an error between tests with the file it came from', () => {
    expect(trimTests(BETA.join('\n'), PACKAGES)).toBe(
      [
        '@bfloo/beta',
        'src/b.unit.spec.ts:',
        '# Unhandled error between tests',
        '-------------------------------',
        "error: Cannot find module './missing.ts' from 'src/b.unit.spec.ts'",
        '-------------------------------',
        ' 1 pass',
        ' 1 fail',
        ' 1 error',
        'Ran 2 tests across 2 files. [6.00ms]'
      ].join('\n')
    );
  });

  test('keeps what the test script said after Bun’s summary, such as the suites it skipped', () => {
    const noted = [
      ...ALPHA,
      '@bfloo/alpha test: ',
      '@bfloo/alpha test: 1 PostgreSQL suite skipped: Docker isn’t running.'
    ];

    expect(trimTests(noted.join('\n'), PACKAGES)).toContain('1 PostgreSQL suite skipped');
  });

  test('keeps every line of a package that failed with no failing test, such as a build', () => {
    const build = [
      '@bfloo/cli test: $ bun scripts/build.ts',
      '@bfloo/cli test: error: Could not resolve: "./missing.ts"',
      '@bfloo/cli test: The build failed, so the binary specs have no binary to run.',
      '@bfloo/cli test: Exited with code 1'
    ];

    expect(trimTests(build.join('\n'), PACKAGES)).toBe(
      [
        '@bfloo/cli',
        '$ bun scripts/build.ts',
        'error: Could not resolve: "./missing.ts"',
        'The build failed, so the binary specs have no binary to run.'
      ].join('\n')
    );
  });

  test('returns the output as it came when nothing in it can be told apart', () => {
    expect(trimTests('something went wrong', PACKAGES)).toBe('something went wrong');
  });
});

describe('trimTests, the runner’s own lines', () => {
  test('drops each package’s exit line and the harness’s log line, and keeps its other lines', () => {
    const lines = [
      ...ALPHA,
      ...prefixed('@bfloo/alpha', END),
      '@bfloo/alpha test: Exited with code 1'
    ];

    const trimmed = trimTests(lines.join('\n'), PACKAGES);

    expect(trimmed).not.toContain('Exited with code');
    expect(trimmed).not.toContain('Log of this failed run');
    expect(trimmed).toEndWith(
      'Ran 4 tests across 1 file. [5.00ms]\n\n1 PostgreSQL suite skipped: Docker isn’t running.'
    );
  });

  test('drops the root’s command and exit error, and keeps any other line the root wrote', () => {
    const lines = [
      '$ bun run --workspaces --if-present test',
      ...ALPHA,
      'error: Failed to start the runner',
      'error: script "test" exited with code 1'
    ];

    const trimmed = trimTests(lines.join('\n'), PACKAGES);

    expect(trimmed).not.toContain('$ bun run');
    expect(trimmed).not.toContain('exited with code 1');
    expect(trimmed).toStartWith('error: Failed to start the runner\n\n@bfloo/alpha');
  });

  test('keeps a root line that only looks like the runner’s', () => {
    const lines = [...ALPHA, 'error: script "build" exited with code 1'];

    expect(trimTests(lines.join('\n'), PACKAGES)).toEndWith(
      '\nerror: script "build" exited with code 1'
    );
  });

  test('still reads Exited with code 0 to leave out a package that passed', () => {
    const trimmed = trimTests([...GAMMA, ...BETA].join('\n'), PACKAGES);

    expect(trimmed).not.toContain('gamma');
    expect(trimmed).toStartWith('@bfloo/beta');
  });

  test('leaves out a package that ended with code 0 though no summary came', () => {
    const lines = [...prefixed('@bfloo/gamma', ['no tests here', 'Exited with code 0']), ...ALPHA];

    expect(trimTests(lines.join('\n'), PACKAGES)).not.toContain('gamma');
  });
});

describe.each([
  ['the form Bun prints for a person', BUN_FAILURES_AMONG_PASSES, '0.15ms'],
  ['the form Bun prints for an agent', BUN_FAILURES_AMONG_PASSES_AGENT, '0.16ms']
])('trimTests, passing tests, in %s', (_, bun, time) => {
  // What each form comes to: the failures with their errors alone, none of the passing tests
  const expected = [
    '@bfloo/words',
    'Quick lane: 2 spec files, 4 workers',
    'a.spec.ts:',
    "1 | import { test, expect } from 'bun:test';",
    "2 | test('p1', () => { expect(1).toBe(1); });",
    "3 | test('p2', () => { expect(1).toBe(1); });",
    "4 | test('f1', () => { expect({a:1}).toEqual({a:2}); });",
    '                                     ^',
    'error: expect(received).toEqual(expected)',
    '',
    '  {',
    '-   "a": 2,',
    '+   "a": 1,',
    '  }',
    '',
    '- Expected  - 1',
    '+ Received  + 1',
    '',
    '      at <anonymous> (/repo/a.spec.ts:4:34)',
    `(fail) f1 [${time}]`,
    'b.spec.ts:',
    "1 | import { test, expect } from 'bun:test';",
    "2 | test('b1', () => { expect(1).toBe(1); });",
    "3 | test('bf', () => { throw new Error('boom'); });",
    '                                             ^',
    'error: boom',
    '      at <anonymous> (/repo/b.spec.ts:3:42)',
    '(fail) bf [0.04ms]',
    ' 4 pass',
    ' 1 skip',
    ' 1 todo',
    ' 2 fail',
    ' 5 expect() calls',
    'Ran 8 tests across 2 files. [3.00ms]'
  ];

  test('keeps no passing, skipped or todo test, and the errors begin where they did', () => {
    const output = prefixed('@bfloo/words', [...lane('Quick lane', bun), 'Exited with code 1']);

    expect(trimTests(output.join('\n'), PACKAGES)).toBe(expected.join('\n'));
  });
});

describe('trimTests, a run long enough for Bun to list the failed tests', () => {
  test('drops that list, shows each failure once under its own file, and none of the 60 passing tests', () => {
    const output = prefixed('@bfloo/words', lane('Quick lane', BUN_FAILURES_WITH_RECAP));

    const lines = trimTests(output.join('\n'), PACKAGES).split('\n');

    expect(lines.filter((line) => line.startsWith('(pass)'))).toEqual([]);
    expect(lines.filter((line) => line.includes('tests failed:'))).toEqual([]);
    expect(lines.filter((line) => line.startsWith('(fail)'))).toEqual([
      '(fail) mf [0.08ms]',
      '(fail) mf2 [0.04ms]'
    ]);
    expect(lines.slice(-5)).toEqual([
      '      at <anonymous> (/repo/many.spec.ts:4:44)',
      '(fail) mf2 [0.04ms]',
      ' 61 pass',
      ' 2 fail',
      'Ran 63 tests across 2 files. [5.00ms]'
    ]);
    // The first error starts at its own code frame, after the file’s name
    expect(lines.slice(2, 4)).toEqual([
      'many.spec.ts:',
      "1 | import { test, expect } from 'bun:test';"
    ]);
  });
});

// The failed test's error in the two parallel runs below, as Bun printed it in both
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

// The two orders Bun printed a failed test in, each with what its trim comes to: the file, then
// the error and the `(fail)` line in the order Bun printed them, then the counts; nothing of the
// file that passed or of the list of the failed tests
const PARALLEL_ORDERS = [
  {
    order: 'the `(fail)` line before the error',
    bun: BUN_PARALLEL_FAIL_FIRST,
    expected: [
      '@bfloo/words',
      'Quick lane: 2 spec files, 4 workers',
      'src/demo-failure.unit.spec.ts:',
      '(fail) joinedWords > lists three tables with a comma before the last [0.17ms]',
      ...PARALLEL_ERROR,
      ' 28 pass',
      ' 1 fail',
      ' 32 expect() calls',
      'Ran 29 tests across 2 files. [49.00ms]'
    ],
    fail: '(fail) joinedWords > lists three tables with a comma before the last [0.17ms]'
  },
  {
    order: 'the error before the `(fail)` line',
    bun: BUN_PARALLEL_ERROR_FIRST,
    expected: [
      '@bfloo/words',
      'Quick lane: 2 spec files, 4 workers',
      'src/demo-failure.unit.spec.ts:',
      ...PARALLEL_ERROR,
      '(fail) joinedWords > lists three tables with a comma before the last [0.33ms]',
      ' 28 pass',
      ' 1 fail',
      ' 32 expect() calls',
      'Ran 29 tests across 2 files. [49.00ms]'
    ],
    fail: '(fail) joinedWords > lists three tables with a comma before the last [0.33ms]'
  }
];

describe.each(PARALLEL_ORDERS)('trimTests, parallel workers, with $order', (row) => {
  test('shows the error with its test, the list of failed tests and the passing file left out', () => {
    const output = prefixed('@bfloo/words', [...lane('Quick lane', row.bun), 'Exited with code 1']);

    expect(trimTests(output.join('\n'), PACKAGES)).toBe(row.expected.join('\n'));
  });

  test('shows the same where Bun printed no `(pass)` line, as for an agent', () => {
    const agent = row.bun.filter((line) => !line.startsWith('(pass)'));
    const output = prefixed('@bfloo/words', [...lane('Quick lane', agent), 'Exited with code 1']);

    const trimmed = trimTests(output.join('\n'), PACKAGES);

    expect(trimmed).toBe(row.expected.join('\n'));
    expect(trimmed).not.toContain('words.unit.spec.ts');
  });

  test('names the failed test once, never under the last file as the list does', () => {
    const output = prefixed('@bfloo/words', lane('Quick lane', row.bun));

    const lines = trimTests(output.join('\n'), PACKAGES).split('\n');

    expect(lines.filter((line) => line.startsWith('(fail)'))).toEqual([row.fail]);
    expect(lines.filter((line) => line.includes('tests failed:'))).toEqual([]);
  });
});

describe("trimTests, lines that look like Bun's own", () => {
  test("a passing test printing a list of failed tests does not hide a later file's failure", () => {
    const bun = [
      '',
      'a.spec.ts:',
      'error: A boom',
      '(fail) a > t [0.1ms]',
      '',
      'b.spec.ts:',
      '3 tests failed:',
      '(pass) b > ok [0.1ms]',
      '',
      'c.spec.ts:',
      'error: C boom',
      '(fail) c > t [0.1ms]',
      '',
      ' 1 pass',
      ' 2 fail',
      'Ran 3 tests across 3 files. [9.00ms]'
    ];
    const output = prefixed('@bfloo/words', [...lane('Quick lane', bun, 3), 'Exited with code 1']);

    expect(trimTests(output.join('\n'), PACKAGES)).toBe(
      [
        '@bfloo/words',
        'Quick lane: 3 spec files, 4 workers',
        'a.spec.ts:',
        'error: A boom',
        '(fail) a > t [0.1ms]',
        'c.spec.ts:',
        'error: C boom',
        '(fail) c > t [0.1ms]',
        ' 1 pass',
        ' 2 fail',
        'Ran 3 tests across 3 files. [9.00ms]'
      ].join('\n')
    );
  });

  test('a worker that died is shown by itself, not under the header of a file that passed', () => {
    const bun = [
      '',
      'a.spec.ts:',
      '(pass) a > ok [0.1ms]',
      '✗ c.spec.ts (worker crashed: exit code 7)',
      '',
      ' 1 pass',
      ' 1 fail',
      'Ran 2 tests across 2 files. [9.00ms]'
    ];
    const output = prefixed('@bfloo/words', [...lane('Quick lane', bun), 'Exited with code 1']);

    expect(trimTests(output.join('\n'), PACKAGES)).toBe(
      [
        '@bfloo/words',
        'Quick lane: 2 spec files, 4 workers',
        '✗ c.spec.ts (worker crashed: exit code 7)',
        ' 1 pass',
        ' 1 fail',
        'Ran 2 tests across 2 files. [9.00ms]'
      ].join('\n')
    );
  });
});

describe('trimTests, lanes', () => {
  // A lane that passed, as the person's form shows it
  const passed = (name: string) => prefixed('@bfloo/words', lane(name, BUN_PASSED));

  // A lane with a failure in one test
  const failed = (name: string) =>
    prefixed('@bfloo/words', lane(name, BUN_FAILURES_AMONG_PASSES_AGENT));

  test('shows only the lanes that failed, each with its own line, and nothing of the lanes that passed', () => {
    const output = [
      ...passed('Quick lane'),
      ...failed('Quick lane, PostgreSQL 17'),
      ...passed('Container lane, PostgreSQL 17'),
      ...failed('Container lane, PostgreSQL 18'),
      ...prefixed('@bfloo/words', [...END, 'Exited with code 1'])
    ].join('\n');

    const lines = trimTests(output, PACKAGES).split('\n');

    expect(lines.filter((line) => line.includes(' lane'))).toEqual([
      'Quick lane, PostgreSQL 17: 2 spec files, 4 workers',
      'Container lane, PostgreSQL 18: 2 spec files, 4 workers'
    ]);
    // Only the failing lanes’ counts and `Ran` lines, none from a passing lane
    expect(lines.filter((line) => line.startsWith('Ran '))).toEqual([
      'Ran 8 tests across 2 files. [3.00ms]',
      'Ran 8 tests across 2 files. [3.00ms]'
    ]);
    expect(lines.join('\n')).not.toContain('e1');
    expect(lines.filter((line) => line === ' 0 fail')).toEqual([]);
    expect(lines.filter((line) => line.startsWith('(fail)'))).toHaveLength(4);
    // What the script said at the end of the run stays, at the end
    expect(lines.at(-1)).toBe('1 PostgreSQL suite skipped: Docker isn’t running.');
  });

  test('shows a failure on a later lane after a long run of lanes that passed', () => {
    const many = Array.from({ length: 40 }, (_, index) =>
      passed(`Quick lane, PostgreSQL ${index}`)
    );
    const output = [...many.flat(), ...failed('Container lane')].join('\n');

    const trimmed = trimTests(output, PACKAGES);

    expect(trimmed).toContain('(fail) bf [0.04ms]');
    expect(trimmed.split('\n').length).toBeLessThan(MAX_LINES);
  });

  test('keeps whole a lane that ended with no summary, the harness saying why', () => {
    const output = [
      ...failed('Quick lane'),
      ...prefixed('@bfloo/words', [
        'Container lane: 1 spec file, one at a time',
        BUN_BANNER,
        ...BUN_PROCESS_EXIT,
        'Container lane ended without Bun’s summary: a test may have ended the process'
      ])
    ].join('\n');

    const lines = trimTests(output, PACKAGES).split('\n');

    // Its passing test is left out: it says nothing of why the lane ended
    expect(lines.slice(-5)).toEqual([
      'Container lane: 1 spec file, one at a time',
      BUN_BANNER,
      '',
      'd.spec.ts:',
      'Container lane ended without Bun’s summary: a test may have ended the process'
    ]);
  });

  test('keeps the cause of a lane that ended with no summary past the cut, and none of its passing tests', () => {
    const passes = Array.from({ length: 400 }, (_, index) => `(pass) p${index} [0.01ms]`);
    const output = prefixed('@bfloo/words', [
      'Quick lane: 1 spec file, 4 workers',
      BUN_BANNER,
      '',
      'd.spec.ts:',
      ...passes,
      'Quick lane ended without Bun’s summary: a test may have ended the process',
      'Exited with code 1'
    ]).join('\n');

    const trimmed = trimFailure('tests', output, 'bun run verify -v', PACKAGES);

    expect(trimmed).toContain('Quick lane ended without Bun’s summary');
    expect(trimmed).not.toContain('(pass)');
    expect(trimmed).not.toContain('more lines');
  });

  test('shows the lane lines and the closing words, not the tests, of a package that failed with every lane passed', () => {
    const passes = Array.from({ length: 400 }, (_, index) => `(pass) p${index} [0.01ms]`);
    const output = prefixed('@bfloo/words', [
      'Quick lane: 1 spec file, 4 workers',
      BUN_BANNER,
      '',
      'd.spec.ts:',
      ...passes,
      ' 400 pass',
      ' 0 fail',
      'Ran 400 tests across 1 file. [30.00ms]',
      'error: coverage threshold not met',
      'Exited with code 1'
    ]).join('\n');

    const trimmed = trimFailure('tests', output, 'bun run verify -v', PACKAGES);

    expect(trimmed).toBe(
      [
        '@bfloo/words',
        'Quick lane: 1 spec file, 4 workers',
        'error: coverage threshold not met'
      ].join('\n')
    );
  });

  test('does not take a line a test printed for a worker’s crash', () => {
    const output = [
      ...prefixed(
        '@bfloo/words',
        lane('Quick lane', ['✗ something a test printed', ...BUN_PASSED])
      ),
      ...prefixed('@bfloo/words', ['Exited with code 0']),
      ...ALPHA
    ].join('\n');

    // The package that passed leaves nothing, the line a test printed with it
    const trimmed = trimTests(output, PACKAGES);

    expect(trimmed).not.toContain('something a test printed');
    expect(trimmed).toContain('@bfloo/alpha');
  });

  test('keeps whole a lane whose counts say a failure no line names', () => {
    const output = [
      ...passed('Quick lane'),
      ...prefixed('@bfloo/words', [
        'Container lane: 1 spec file, one at a time',
        BUN_BANNER,
        '',
        'x.spec.ts:',
        '(pass) a',
        '',
        ' 1 pass',
        ' 1 fail',
        'Ran 2 tests across 1 file. [3.00ms]'
      ])
    ].join('\n');

    expect(trimTests(output, PACKAGES)).toBe(
      [
        '@bfloo/words',
        'Container lane: 1 spec file, one at a time',
        BUN_BANNER,
        '',
        'x.spec.ts:',
        '',
        ' 1 pass',
        ' 1 fail',
        'Ran 2 tests across 1 file. [3.00ms]'
      ].join('\n')
    );
  });

  test('keeps whole a lane where Bun found nothing to run', () => {
    const output = [
      ...passed('Quick lane'),
      ...prefixed('@bfloo/words', lane('Container lane', BUN_NO_MATCH, 1)),
      ...prefixed('@bfloo/words', ['Exited with code 1'])
    ].join('\n');

    const trimmed = trimTests(output, PACKAGES);

    expect(trimmed).toContain('error: regex "zzzz" matched 0 tests');
    expect(trimmed).not.toContain('Quick lane');
  });

  test('shows a worker that crashed with the file it was running, and the counts', () => {
    const output = prefixed('@bfloo/words', [
      ...lane('Quick lane', BUN_WORKER_CRASH),
      'Exited with code 1'
    ]).join('\n');

    expect(trimTests(output, PACKAGES)).toBe(
      [
        '@bfloo/words',
        'Quick lane: 2 spec files, 4 workers',
        'd.spec.ts:',
        '✗ d.spec.ts (worker crashed: exit code 7)',
        ' 1 pass',
        ' 1 fail',
        'Ran 2 tests across 2 files. [14.00ms]'
      ].join('\n')
    );
  });

  test('puts the lane line before the file of a spec that failed to load, and drops the passing file after it', () => {
    const output = prefixed('@bfloo/cli', lane('Quick lane, PostgreSQL 15', BUN_LOAD_ERROR));

    expect(trimTests(output.join('\n'), PACKAGES)).toBe(
      [
        '@bfloo/cli',
        'Quick lane, PostgreSQL 15: 2 spec files, 4 workers',
        'c.spec.ts:',
        '# Unhandled error between tests',
        '-------------------------------',
        "error: Cannot find module './missing.ts' from '/repo/c.spec.ts'",
        '-------------------------------',
        ' 1 pass',
        ' 1 fail',
        ' 1 error',
        'Ran 2 tests across 2 files. [3.00ms]'
      ].join('\n')
    );
  });

  test('leaves out what came before the first lane, such as a build, when a lane failed', () => {
    const output = [
      ...prefixed('@bfloo/cli', ['$ bun scripts/build.ts', 'Bundled 12 modules']),
      ...prefixed('@bfloo/cli', lane('Quick lane', BUN_FAILURES_AMONG_PASSES_AGENT))
    ].join('\n');

    expect(trimTests(output, PACKAGES)).not.toContain('Bundled');
  });
});

describe('capLines', () => {
  // A number of lines, each its own number
  const lines = (n: number) => Array.from({ length: n }, (_, index) => `line ${index + 1}`);

  test('leaves output that fits as it is', () => {
    const output = lines(MAX_LINES).join('\n');

    expect(capLines(output, 'bun run verify -v')).toBe(output);
  });

  test('cuts longer output to the cap, the last line saying how many were left out', () => {
    const capped = capLines(lines(400).join('\n'), 'bun run verify -v').split('\n');

    expect(capped).toHaveLength(MAX_LINES);
    expect(capped.at(-2)).toBe('line 149');
    expect(capped.at(-1)).toBe('… 251 more lines: bun run verify -v shows everything');
  });
});

describe('trimFailure', () => {
  test('trims a failed Tests to the failing tests', () => {
    expect(
      trimFailure('tests', [...GAMMA, ...ALPHA].join('\n'), 'bun run verify -v', PACKAGES)
    ).not.toContain('gamma');
  });

  test('tells a package by the name its manifest gives, scoped or not', () => {
    const output = [
      'billing test: src/a.unit.spec.ts:',
      'billing test: (fail) thing > fails [0.12ms]',
      'billing test: Exited with code 1'
    ];

    const trimmed = trimFailure('tests', output.join('\n'), 'bun run verify -v', ['billing']);

    expect(trimmed).toBe('billing\nsrc/a.unit.spec.ts:\n(fail) thing > fails [0.12ms]');
  });

  test('only caps the output of another check', () => {
    const output = Array.from({ length: 200 }, (_, index) => `@bfloo/cli check: problem ${index}`);

    const trimmed = trimFailure('types', output.join('\n'), 'bun run verify -v', PACKAGES);

    expect(trimmed.split('\n')).toHaveLength(MAX_LINES);
    expect(trimmed.startsWith('@bfloo/cli check: problem 0\n')).toBe(true);
  });

  test('cuts nothing in CI, where every line of another check stays', () => {
    const output = Array.from({ length: 400 }, (_, index) => `@bfloo/cli check: problem ${index}`);

    const trimmed = trimFailure('types', output.join('\n'), 'bun run verify -v', PACKAGES, true);

    expect(trimmed).toBe(output.join('\n'));
  });

  // A failing lane with an error of 300 lines, the lane's line first
  const longFailure = [
    ...Array.from({ length: 300 }, (_, index) => `@bfloo/cli test: error ${index}`),
    '@bfloo/cli test: (fail) thing > fails',
    '@bfloo/cli test:  1 fail',
    '@bfloo/cli test: Ran 2 tests across 1 file. [5.00ms]'
  ];
  const longRun = [
    '@bfloo/cli test: Quick lane, PostgreSQL 18: 127 spec files, 8 workers',
    '@bfloo/cli test: src/a.unit.spec.ts:',
    ...longFailure
  ].join('\n');

  test('shows a failing test whole in CI, with the lane it ran in', () => {
    const lines = trimFailure('tests', longRun, 'bun run verify -v', PACKAGES, true).split('\n');

    expect(lines).toContain('Quick lane, PostgreSQL 18: 127 spec files, 8 workers');
    expect(lines.filter((line) => line.startsWith('error '))).toHaveLength(300);
    expect(lines.some((line) => line.includes('more lines'))).toBe(false);
  });

  test('shows the lane it ran in outside CI too, and cuts the failure to 150 lines there', () => {
    const lines = trimFailure('tests', longRun, 'bun run verify -v', PACKAGES).split('\n');

    expect(lines).toContain('Quick lane, PostgreSQL 18: 127 spec files, 8 workers');
    expect(lines).toHaveLength(MAX_LINES);
    expect(lines.at(-1)).toMatch(/^… \d+ more lines: bun run verify -v shows everything$/);
  });

  test('shows a failure on a later lane outside CI, where the passing lanes before it left nothing', () => {
    const passedLane = prefixed('@bfloo/cli', lane('Quick lane', BUN_PASSED));
    const output = [
      ...passedLane,
      ...prefixed('@bfloo/cli', lane('Quick lane, PostgreSQL 17', BUN_FAILURES_AMONG_PASSES))
    ].join('\n');

    const trimmed = trimFailure('tests', output, 'bun run verify -v', PACKAGES);

    expect(trimmed).toContain('Quick lane, PostgreSQL 17: 2 spec files, 4 workers');
    expect(trimmed).toContain('(fail) bf [0.04ms]');
    expect(trimmed).not.toContain('more lines');
    expect(trimmed).not.toContain('(pass)');
  });
});
