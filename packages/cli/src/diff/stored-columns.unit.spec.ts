// `sameColumnsRead`: two stored expressions are the same when they read the same columns, whatever
// types surround them, and a form that cannot be read is the same only when equal. Every form is
// one the snapshot's own reader wrote (`storedReading`)

import { describe, expect, test } from 'bun:test';

import { storedReading } from './hand-snapshots.fixtures.ts';
import { sameColumnsRead } from './stored-columns.ts';

describe('sameColumnsRead', () => {
  test('is the same for two that are none', () => {
    expect(sameColumnsRead(null, null)).toBe(true);
  });

  test('is not the same for one that is none and one that is not', () => {
    const stored = storedReading([1]);

    expect([sameColumnsRead(null, stored), sameColumnsRead(stored, null)]).toEqual([false, false]);
  });

  test('is the same for the same columns, in any order and with other types', () => {
    expect(sameColumnsRead(storedReading([1, 2]), storedReading([2, 1], 20))).toBe(true);
  });

  test('is not the same for other columns, or for one more', () => {
    const stored = storedReading([1]);

    expect([
      sameColumnsRead(stored, storedReading([2])),
      sameColumnsRead(stored, storedReading([1, 2]))
    ]).toEqual([false, false]);
  });

  test('is the same for a form it cannot read only when the two are equal', () => {
    const text = '{FUNCEXPR :funcid 1}';

    expect([sameColumnsRead(text, text), sameColumnsRead(text, storedReading([1]))]).toEqual([
      true,
      false
    ]);
  });
});
