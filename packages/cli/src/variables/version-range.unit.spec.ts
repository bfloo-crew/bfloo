// `versionRangeWords`: the versions bfloo works with, as one number or as a range

import { describe, expect, test } from 'bun:test';

import { versionRangeWords } from './version-range.ts';

describe('versionRangeWords', () => {
  test('says the number for one version alone', () => {
    expect(versionRangeWords({ from: 16, to: 16 })).toBe('16');
  });

  test('says the ends with `to` between them for a range', () => {
    expect(versionRangeWords({ from: 15, to: 18 })).toBe('15 to 18');
  });
});
