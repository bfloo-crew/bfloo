// `latestEndOf`: a day and the whole time limit of each of a run's four commands after its start

import { describe, expect, test } from 'bun:test';

import { latestEndOf } from './latest-end.ts';

describe('latestEndOf', () => {
  test('is a day and four time limits after the start', () => {
    const start = Date.parse('2026-12-23T10:00:00.000Z');
    const tenMinutes = 10 * 60 * 1000;

    expect(new Date(latestEndOf(tenMinutes, start)).toISOString()).toBe('2026-12-24T10:40:00.000Z');
  });

  test('counts from now when no start is given', () => {
    const before = latestEndOf(1000, Date.now());
    const end = latestEndOf(1000);

    expect(end).toBeGreaterThanOrEqual(before);
    expect(end).toBeLessThanOrEqual(latestEndOf(1000, Date.now()));
  });
});
