// What a failed check shows of a tool's own output: capped at 150 lines, the last saying how many
// were left out, and whole in CI. The failed Tests check's report is cut between failures instead
// (failure-cut.unit.spec.ts)

import { describe, expect, test } from 'bun:test';

import { capLines, MAX_LINES, trimFailure } from './trim.ts';

// A number of lines, each its own number
const lines = (n: number) => Array.from({ length: n }, (_, index) => `line ${index + 1}`);

describe('capLines', () => {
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
  test('caps the output of a check', () => {
    const output = Array.from({ length: 200 }, (_, index) => `@bfloo/cli check: problem ${index}`);

    const trimmed = trimFailure(output.join('\n'), 'bun run verify -v');

    expect(trimmed.split('\n')).toHaveLength(MAX_LINES);
    expect(trimmed.startsWith('@bfloo/cli check: problem 0\n')).toBe(true);
  });

  test('cuts nothing in CI, where every line stays', () => {
    const output = Array.from({ length: 400 }, (_, index) => `@bfloo/cli check: problem ${index}`);

    const trimmed = trimFailure(output.join('\n'), 'bun run verify -v', true);

    expect(trimmed).toBe(output.join('\n'));
  });
});
