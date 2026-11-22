// `wordFor` and `howMany`: the singular for exactly one, the plural for any other number

import { describe, expect, test } from 'bun:test';

import { howMany, wordFor } from './plural.ts';

describe('wordFor', () => {
  test('says the singular for exactly one, and the plural for any other number, zero too', () => {
    expect(wordFor(1, 'danger')).toBe('danger');
    expect(wordFor(0, 'danger')).toBe('dangers');
    expect(wordFor(2, 'danger')).toBe('dangers');
  });
});

describe('howMany', () => {
  test('puts the count before its word', () => {
    expect(howMany(1, 'note')).toBe('1 note');
    expect(howMany(3, 'warning')).toBe('3 warnings');
    expect(howMany(0, 'difference')).toBe('0 differences');
  });
});
