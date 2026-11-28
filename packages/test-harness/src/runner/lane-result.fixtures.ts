// Test only: what Bun 1.4.4 printed, and wrote as its JUnit report, for lanes with files that fail
// to load, for the spec of the lane's result (runner/lane-result.unit.spec.ts). Each was captured
// from a real `bun test --isolate` over small spec files (as of 2026-11-28, Bun 1.4.4); only the
// folder was made neutral (`/repo`) and the machine's name (`host`). The exception is
// `RECAP_CONSOLE`, which follows the shape of the failure logs of 2026-11-27, shortened

/**
 * The files of the lane below, as the script lists them: one passing, one with a failing test, a
 * syntax error, a missing import, a helper that throws as it loads, and one that registers no test.
 */
export const LOADS_FILES = [
  'ok.spec.ts',
  'fail.spec.ts',
  'syn.spec.ts',
  'miss.spec.ts',
  'help.spec.ts',
  'empty.spec.ts'
];

/**
 * What the six files printed run together by 3 workers: the file with no test has no header, the
 * three that failed to load have a block each under their own header, and the summary states 3
 * errors (and counts them among its 4 failures).
 */
export const LOADS_CONSOLE = `bun test v1.4.4 (5d9cc0f4f) 3x PARALLEL

fail.spec.ts:
1 | import { test, expect } from 'bun:test';
2 | test('bad', () => { expect(1).toBe(2); });
                                  ^
error: expect(received).toBe(expected)

Expected: 2
Received: 1

      at <anonymous> (/repo/fail.spec.ts:2:31)
(fail) bad [0.12ms]

miss.spec.ts:

# Unhandled error between tests
-------------------------------
error: Cannot find module './nowhere.ts' from '/repo/miss.spec.ts'
-------------------------------


syn.spec.ts:

# Unhandled error between tests
-------------------------------
2 | const x = => 1;
              ^
error: Unexpected =>
    at /repo/syn.spec.ts:2:11
-------------------------------


help.spec.ts:

# Unhandled error between tests
-------------------------------
1 | throw new Error('helper at load');
              ^
error: helper at load
      at /repo/helper.ts:1:11
-------------------------------


ok.spec.ts:
(pass) ok [0.01ms]

 1 pass
 4 fail
 3 errors
 2 expect() calls
Ran 5 tests across 6 files. [12.00ms]
`;

/**
 * The report of that run: the two files that ran a test, and none of the four that did not (three
 * failed to load, one registers no test). Its root says 2 tests and 1 failure.
 */
export const LOADS_REPORT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="2" assertions="2" failures="1" skipped="0" time="0.012451">
  <testsuite name="fail.spec.ts" file="fail.spec.ts" tests="1" assertions="1" failures="1" skipped="0" time="0.000642" hostname="host">
    <testcase name="bad" classname="" time="0.000117" file="fail.spec.ts" line="2" assertions="1">
      <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;&#10;      at fail.spec.ts:2:31&#10;</failure>
    </testcase>
  </testsuite>
  <testsuite name="ok.spec.ts" file="ok.spec.ts" tests="1" assertions="1" failures="0" skipped="0" time="0.000402" hostname="host">
    <testcase name="ok" classname="" time="0.000011" file="ok.spec.ts" line="2" assertions="1" />
  </testsuite>
</testsuites>
`;

/**
 * What a lane run one file at a time printed for a file with a syntax error and one that registers
 * no test (which has a header here): Bun wrote no report. The summary states 1 error.
 */
export const SERIAL_CONSOLE = `bun test v1.4.4 (5d9cc0f4f)

syn.spec.ts:

# Unhandled error between tests
-------------------------------
2 | const x = => 1;
              ^
error: Unexpected =>
    at /repo/syn.spec.ts:2:11
-------------------------------


empty.spec.ts:

 0 pass
 1 fail
 1 error
Ran 1 test across 2 files. [2.00ms]
`;

/**
 * What a lane of two files in 2 workers printed when a test called `process.exit(0)`: one line for
 * the worker that crashed and the other file whole. Its report holds a `(worker crashed)` case.
 */
export const CRASHED_CONSOLE = `bun test v1.4.4 (5d9cc0f4f) 2x PARALLEL

exit.spec.ts:
✗ exit.spec.ts (worker crashed: exit code 0)

ok.spec.ts:
(pass) ok [0.03ms]

 1 pass
 1 fail
 1 expect() calls
Ran 2 tests across 2 files. [14.00ms]
`;

/**
 * What a lane run one file at a time printed when its only file's test called `process.exit(0)`:
 * a header, nothing else, no summary, no report.
 */
export const EXITED_CONSOLE = `bun test v1.4.4 (5d9cc0f4f)

exit.spec.ts:
`;

/**
 * A lane as a long run prints it in the person's form, with the list of
 * failed tests before the counts, and a passing, a skipped and a todo test's lines among it; one
 * failed test, no error outside a test.
 */
export const RECAP_CONSOLE = `bun test v1.4.4 (5d9cc0f4f) 2x PARALLEL

fail.spec.ts:
(pass) one [0.35ms]
(skip) two
(todo) three
(fail) bad [0.17ms]

1 tests failed:
(fail) bad [0.17ms]

 1 pass
 1 fail
Ran 2 tests across 1 file. [49.00ms]
`;
