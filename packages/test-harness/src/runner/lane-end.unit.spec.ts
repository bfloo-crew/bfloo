// What the test script takes for a lane that ran to its end (`endedEarly`), from the text Bun
// prints: its summary line, the line that says a test name pattern matched nothing, colour codes
// round them, a line with the wrong count of files, one a test printed before Bun's own, a code
// other than 0, and no line at all

import { describe, expect, test } from 'bun:test';

import { endedEarly } from './lane-end.ts';

// Bun's summary line for a lane of four files, with the lines before it
const SUMMARY = '(pass) a > b [1.00ms]\n\n 3 pass\n 0 fail\nRan 3 tests across 4 files. [9.00ms]\n';

// Bun's line for a lane of two files in which the pattern matched no test
const FILTERED =
  'bun test v1.4.4\n\nsrc/a.spec.ts:\nerror: regex "x" matched 0 tests. Searched 2 files (skipping 3 tests) [2.00ms]\n';

describe('endedEarly', () => {
  test('is false for a lane with its summary line for its files', () => {
    expect(endedEarly(0, SUMMARY, 4)).toBe(false);
  });

  test('is false for a lane where the pattern matched nothing, for its files', () => {
    expect(endedEarly(0, FILTERED, 2)).toBe(false);
  });

  test('is false for a summary line of one test and one file, in the singular', () => {
    expect(endedEarly(0, 'Ran 1 test across 1 file. [2.00ms]\n', 1)).toBe(false);
  });

  test('is false for a summary line that a colour code follows', () => {
    expect(
      endedEarly(0, '\u001b[0mRan 3 tests across 4 files. \u001b[2m[9.00ms]\u001b[0m\n', 4)
    ).toBe(false);
  });

  test('is true for a lane with exit code 0 and no line, as after process.exit(0)', () => {
    expect(endedEarly(0, 'bun test v1.4.4\n\nsrc/a.spec.ts:\n(pass) a [1.00ms]\n', 2)).toBe(true);
  });

  test('is true for a lane with exit code 0 and no output', () => {
    expect(endedEarly(0, '', 1)).toBe(true);
  });

  test("is false when a test printed a summary for other files before Bun's own", () => {
    expect(endedEarly(0, `Ran 1 test across 1 file.\n${SUMMARY}`, 4)).toBe(false);
  });

  test('is true for a summary line that counts other files than the lane was given', () => {
    expect(endedEarly(0, SUMMARY, 5)).toBe(true);
  });

  test('is true for a line a test printed in the middle of a line', () => {
    expect(endedEarly(0, 'said: Ran 3 tests across 4 files.\n', 4)).toBe(true);
  });

  test('is false for a lane that failed, which stays a failure as it is', () => {
    expect(endedEarly(1, '', 1)).toBe(false);
    expect(endedEarly(143, 'no line\n', 1)).toBe(false);
  });
});
