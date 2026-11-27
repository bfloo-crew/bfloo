// Test only: what Bun 1.4.4 printed for a few small runs of `bun test --isolate`, kept as Bun
// printed it (captured 2026-11-27 with `GITHUB_ACTIONS` unset, as the harness runs it; the folder's
// path made `/repo`), for trim.unit.spec.ts. Every line but the banner goes to standard error, the
// banner (`bun test v…`) to standard output, in the person's form (a `(pass)`, `(skip)` and `(todo)`
// line for each test) and, with `CLAUDECODE=1`, the agent's form, which hides what passed

/** The banner Bun prints on standard output as a run starts. */
export const BUN_BANNER = 'bun test v1.4.4 (5d9cc0f4f)';

/**
 * Two spec files: `a.spec.ts` has two passing tests, a failing one, a passing one, a skipped one
 * and a todo; `b.spec.ts` has a passing test, then a failing one. Standard error, the person's form.
 */
export const BUN_FAILURES_AMONG_PASSES = [
  '',
  'a.spec.ts:',
  '(pass) p1 [0.02ms]',
  '(pass) p2',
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
  '(fail) f1 [0.15ms]',
  '(pass) p3',
  '(skip) s1',
  '(todo) t1',
  '',
  'b.spec.ts:',
  '(pass) b1',
  "1 | import { test, expect } from 'bun:test';",
  "2 | test('b1', () => { expect(1).toBe(1); });",
  "3 | test('bf', () => { throw new Error('boom'); });",
  '                                             ^',
  'error: boom',
  '      at <anonymous> (/repo/b.spec.ts:3:42)',
  '(fail) bf [0.04ms]',
  '',
  ' 4 pass',
  ' 1 skip',
  ' 1 todo',
  ' 2 fail',
  ' 5 expect() calls',
  'Ran 8 tests across 2 files. [3.00ms]'
];

/** The same run as {@link BUN_FAILURES_AMONG_PASSES}, in the agent's form (`CLAUDECODE=1`). */
export const BUN_FAILURES_AMONG_PASSES_AGENT = [
  '',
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
  '(fail) f1 [0.16ms]',
  '',
  'b.spec.ts:',
  "1 | import { test, expect } from 'bun:test';",
  "2 | test('b1', () => { expect(1).toBe(1); });",
  "3 | test('bf', () => { throw new Error('boom'); });",
  '                                             ^',
  'error: boom',
  '      at <anonymous> (/repo/b.spec.ts:3:42)',
  '(fail) bf [0.04ms]',
  '',
  ' 4 pass',
  ' 1 skip',
  ' 1 todo',
  ' 2 fail',
  ' 5 expect() calls',
  'Ran 8 tests across 2 files. [3.00ms]'
];

/**
 * Two spec files, the first failing to load (a bad import), the second passing, the person's form
 * (the agent's form is the same without the `(pass)` line).
 */
export const BUN_LOAD_ERROR = [
  '',
  'c.spec.ts:',
  '',
  '# Unhandled error between tests',
  '-------------------------------',
  "error: Cannot find module './missing.ts' from '/repo/c.spec.ts'",
  '-------------------------------',
  '',
  '',
  'e.spec.ts:',
  '(pass) e1 [0.01ms]',
  '',
  ' 1 pass',
  ' 1 fail',
  ' 1 error',
  'Ran 2 tests across 2 files. [3.00ms]'
];

/**
 * Two spec files in two workers (`--parallel=2`), the first calling `process.exit(7)` in a test:
 * the worker's crash is a line with a `✗`, counted as a failure, with no `(fail)` line.
 */
export const BUN_WORKER_CRASH = [
  '',
  'd.spec.ts:',
  '(pass) d1 [0.01ms]',
  '✗ d.spec.ts (worker crashed: exit code 7)',
  '',
  'e.spec.ts:',
  '(pass) e1 [0.01ms]',
  '',
  ' 1 pass',
  ' 1 fail',
  'Ran 2 tests across 2 files. [14.00ms]'
];

/**
 * The same file without `--parallel`: the test's `process.exit(7)` ends Bun itself, so it prints no
 * summary, and exits 7.
 */
export const BUN_PROCESS_EXIT = ['', 'd.spec.ts:', '(pass) d1 [0.01ms]'];

/** A test name pattern that matches nothing: no summary, and an error, whatever the exit code. */
export const BUN_NO_MATCH = [
  '',
  'e.spec.ts:',
  '',
  'error: regex "zzzz" matched 0 tests. Searched 1 file (skipping 1 test) [2.00ms]'
];

/**
 * Two spec files, the second with 60 passing tests (`m0` to `m59`, a line each, as Bun prints
 * them) then two failing: a run that long ends with a list of the failed tests before its counts.
 * The person's form.
 */
export const BUN_FAILURES_WITH_RECAP = [
  '',
  'e.spec.ts:',
  '(pass) e1 [0.01ms]',
  '',
  'many.spec.ts:',
  ...Array.from({ length: 60 }, (_, index) => `(pass) m${index}`),
  "1 | import { test, expect } from 'bun:test';",
  "2 | for (let i = 0; i < 60; i++) test('m' + i, () => {});",
  "3 | test('mf', () => { throw new Error('late'); });",
  '                                             ^',
  'error: late',
  '      at <anonymous> (/repo/many.spec.ts:3:42)',
  '(fail) mf [0.08ms]',
  "1 | import { test, expect } from 'bun:test';",
  "2 | for (let i = 0; i < 60; i++) test('m' + i, () => {});",
  "3 | test('mf', () => { throw new Error('late'); });",
  "4 | test('mf2', () => { throw new Error('late2'); });",
  '                                               ^',
  'error: late2',
  '      at <anonymous> (/repo/many.spec.ts:4:44)',
  '(fail) mf2 [0.04ms]',
  '',
  '2 tests failed:',
  '(fail) mf [0.08ms]',
  '(fail) mf2 [0.04ms]',
  '',
  ' 61 pass',
  ' 2 fail',
  'Ran 63 tests across 2 files. [5.00ms]'
];

/** A passing run of one spec file, the person's form. */
export const BUN_PASSED = [
  '',
  'e.spec.ts:',
  '(pass) e1 [0.02ms]',
  '',
  ' 1 pass',
  ' 0 fail',
  'Ran 1 test across 1 file. [3.00ms]'
];
