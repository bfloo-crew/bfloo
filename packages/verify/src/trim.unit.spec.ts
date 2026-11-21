// What a failed check shows of its output: a failed run of the tests cut down to the failing tests
// (the lines are what `bun run --workspaces` printed for a throwaway package with failing tests,
// and a spec file that failed to load), and any output capped at 150 lines

import { describe, expect, test } from 'bun:test';

import { capLines, MAX_LINES, trimFailure, trimTests } from './trim.ts';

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
    expect(trimTests(ALPHA.join('\n'))).toBe(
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
        'Ran 4 tests across 1 file. [5.00ms]',
        'Exited with code 1'
      ].join('\n')
    );
  });

  test('finds a failing test whose line Bun coloured, and shows it without the colour', () => {
    expect(trimTests(colouredFailures(ALPHA).join('\n'))).toBe(trimTests(ALPHA.join('\n')));
  });

  test('leaves out a package whose tests all passed', () => {
    const trimmed = trimTests([...GAMMA, ...ALPHA].join('\n'));

    expect(trimmed).not.toContain('gamma');
    expect(trimmed).toContain('@bfloo/alpha');
  });

  test('sorts the lines of packages that ran at the same time, by package', () => {
    const mixed = ALPHA.flatMap((line, index) => [line, BETA[index] ?? '']).filter(Boolean);

    const trimmed = trimTests(mixed.join('\n'));

    expect(trimmed.indexOf('(fail) thing > throws')).toBeLessThan(trimmed.indexOf('@bfloo/beta'));
  });

  test('keeps an error between tests with the file it came from', () => {
    expect(trimTests(BETA.join('\n'))).toBe(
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
        'Ran 2 tests across 2 files. [6.00ms]',
        'Exited with code 1'
      ].join('\n')
    );
  });

  test('keeps what the test script said after Bun’s summary, such as the suites it skipped', () => {
    const noted = [
      ...ALPHA,
      '@bfloo/alpha test: ',
      '@bfloo/alpha test: 1 PostgreSQL suite skipped: Docker isn’t running.'
    ];

    expect(trimTests(noted.join('\n'))).toContain('1 PostgreSQL suite skipped');
  });

  test('keeps every line of a package that failed with no failing test, such as a build', () => {
    const build = [
      '@bfloo/cli test: $ bun scripts/build.ts',
      '@bfloo/cli test: error: Could not resolve: "./missing.ts"',
      '@bfloo/cli test: The build failed, so the binary specs have no binary to run.',
      '@bfloo/cli test: Exited with code 1'
    ];

    expect(trimTests(build.join('\n'))).toBe(
      [
        '@bfloo/cli',
        '$ bun scripts/build.ts',
        'error: Could not resolve: "./missing.ts"',
        'The build failed, so the binary specs have no binary to run.',
        'Exited with code 1'
      ].join('\n')
    );
  });

  test('keeps lines no package wrote, such as the script runner’s own error', () => {
    const lines = [...ALPHA, 'error: script "test" exited with code 1'];

    expect(trimTests(lines.join('\n'))).toEndWith('\nerror: script "test" exited with code 1');
  });

  test('returns the output as it came when nothing in it can be told apart', () => {
    expect(trimTests('something went wrong')).toBe('something went wrong');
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
      trimFailure('tests', [...GAMMA, ...ALPHA].join('\n'), 'bun run verify -v')
    ).not.toContain('gamma');
  });

  test('only caps the output of another check', () => {
    const output = Array.from({ length: 200 }, (_, index) => `@bfloo/cli check: problem ${index}`);

    const trimmed = trimFailure('types', output.join('\n'), 'bun run verify -v');

    expect(trimmed.split('\n')).toHaveLength(MAX_LINES);
    expect(trimmed.startsWith('@bfloo/cli check: problem 0\n')).toBe(true);
  });
});
