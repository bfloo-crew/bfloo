// `durationText`: how long a step took, in seconds with a tenth under a minute, in minutes and
// whole seconds from a minute on

import { describe, expect, test } from 'bun:test';

import { durationText } from './duration.ts';

describe('durationText', () => {
  test.each([
    { ms: 0, text: '0.0s' },
    { ms: 40, text: '0.0s' },
    { ms: 60, text: '0.1s' },
    { ms: 400, text: '0.4s' },
    { ms: 2100, text: '2.1s' },
    { ms: 59_949, text: '59.9s' },
    { ms: 59_950, text: '1m 00s' },
    { ms: 60_000, text: '1m 00s' },
    { ms: 63_000, text: '1m 03s' },
    { ms: 63_400, text: '1m 03s' },
    { ms: 600_000, text: '10m 00s' },
    { ms: 3_725_000, text: '62m 05s' }
  ])('writes $ms ms as $text', ({ ms, text }) => {
    expect(durationText(ms)).toBe(text);
  });

  test('writes a time before the start as nothing', () => {
    expect(durationText(-50)).toBe('0.0s');
  });
});
