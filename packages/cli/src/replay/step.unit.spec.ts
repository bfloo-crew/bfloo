// `limitWords`: a time limit said in the unit `--time-limit` takes, minutes, and in seconds when it
// is not a whole number of minutes

import { describe, expect, test } from 'bun:test';

import { limitWords } from './step.ts';

describe('limitWords', () => {
  test.each([
    [600_000, '10 minutes'],
    [120_000, '2 minutes'],
    [2_147_460_000, '35791 minutes']
  ])('says %p milliseconds in minutes', (limit, words) => {
    expect(limitWords(limit)).toBe(words);
  });

  test('says one minute in the singular', () => {
    expect(limitWords(60_000)).toBe('1 minute');
  });

  test.each([
    [1000, '1 s'],
    [90_000, '90 s'],
    [61_000, '61 s'],
    [1500, '1.5 s']
  ])('falls back to seconds, never a fraction of a minute, for %p milliseconds', (limit, words) => {
    expect(limitWords(limit)).toBe(words);
  });
});
