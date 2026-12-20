// `failsTest`, `changesTest` and `canChange`: the test of the rows whose value a narrower type does
// not fit, and of those it changes without failing, for each kind of pair, written on a quoted
// column, with the bound of a precision an exact decimal and never a power (as of 2026-12-20)

import { describe, expect, test } from 'bun:test';

import type { Narrowing } from '../findings/type-changes.ts';
import { canChange, changesTest, failsTest } from './fitting-sql.ts';

// What a pair narrows to, one of each kind
const INTEGER_FROM_INTEGER: Narrowing = {
  kind: 'range',
  type: 'integer',
  min: '-2147483648',
  max: '2147483647',
  rounds: false
};
// A numeric type made smallint, which rounds
const SMALLINT_FROM_NUMERIC: Narrowing = {
  kind: 'range',
  type: 'smallint',
  min: '-32768',
  max: '32767',
  rounds: true
};
// A text made an integer
const TEXT: Narrowing = { kind: 'text', type: 'integer' };

// A text made one of at most 50 characters
const LENGTH: Narrowing = { kind: 'length', limit: 50 };

// A numeric made one of 8 digits, 2 of them decimals
const DIGITS: Narrowing = { kind: 'digits', precision: 8, scale: 2 };

describe('failsTest', () => {
  test('tests an integer type made narrower against its range, and nothing is rounded first', () => {
    expect(failsTest(INTEGER_FROM_INTEGER, 'qty')).toBe(
      'qty NOT BETWEEN -2147483648 AND 2147483647'
    );
  });

  test('rounds a numeric first, which puts a NaN and an infinity outside the range', () => {
    expect(failsTest(SMALLINT_FROM_NUMERIC, 'amount')).toBe(
      'round(amount) NOT BETWEEN -32768 AND 32767'
    );
  });

  test('asks whether a text is a valid integer, without converting it', () => {
    expect(failsTest(TEXT, 'code')).toBe("NOT pg_input_is_valid(code, 'integer')");
  });

  test('measures the characters left once the plain trailing spaces are cut, no other blank', () => {
    expect(failsTest(LENGTH, 'name')).toBe("char_length(rtrim(name, ' ')) > 50");
  });

  test('leaves a NaN fitting a numeric type and fails what rounds to the next power of ten', () => {
    expect(failsTest(DIGITS, 'price')).toBe("price <> 'NaN' AND abs(round(price, 2)) >= 1000000");
  });

  test.each([
    [{ kind: 'digits', precision: 5, scale: 5 }, '1'],
    [{ kind: 'digits', precision: 3, scale: 0 }, '1000'],
    [{ kind: 'digits', precision: 2, scale: 3 }, '0.1'],
    [{ kind: 'digits', precision: 1, scale: 3 }, '0.01']
  ] as const)(
    'writes the bound of %j as the exact decimal %s of a power of ten, never with the operator ^',
    (narrowing, bound) => {
      expect(failsTest(narrowing, 'v')).toEndWith(`>= ${bound}`);
      expect(failsTest(narrowing, 'v')).not.toContain('^');
    }
  );

  test('writes the bound of a precision of a thousand digits out whole', () => {
    const written = failsTest({ kind: 'digits', precision: 1000, scale: 0 }, 'v');

    expect(written).toEndWith(`>= 1${'0'.repeat(1000)}`);
  });

  test('quotes a column that needs it, and keeps SQL in a name inside the quotes', () => {
    expect(failsTest(LENGTH, 'Odd "name"; DROP')).toBe(
      'char_length(rtrim("Odd ""name""; DROP", \' \')) > 50'
    );
  });
});

describe('changesTest', () => {
  test('has none for a pair that changes nothing: an integer type made narrower, and a text', () => {
    expect(changesTest(INTEGER_FROM_INTEGER, 'qty')).toBeNull();
    expect(changesTest(TEXT, 'code')).toBeNull();
  });

  test('tests a numeric made a whole number for a fraction, never a row that fails', () => {
    expect(changesTest(SMALLINT_FROM_NUMERIC, 'amount')).toBe(
      '(amount <> round(amount)) AND NOT (round(amount) NOT BETWEEN -32768 AND 32767)'
    );
  });

  test('tests a length for a value longer than it, never a row that fails', () => {
    expect(changesTest(LENGTH, 'name')).toBe(
      "(char_length(name) > 50) AND NOT (char_length(rtrim(name, ' ')) > 50)"
    );
  });

  test('tests the digits for a value with more decimals than the scale, never a row that fails', () => {
    expect(changesTest(DIGITS, 'price')).toBe(
      "(price <> round(price, 2)) AND NOT (price <> 'NaN' AND abs(round(price, 2)) >= 1000000)"
    );
  });
});

describe('canChange', () => {
  test.each<[string, Narrowing, boolean]>([
    ['an integer type made narrower', INTEGER_FROM_INTEGER, false],
    ['a numeric made an integer type', SMALLINT_FROM_NUMERIC, true],
    ['a text made an integer', TEXT, false],
    ['a length', LENGTH, true],
    ['digits', DIGITS, true]
  ])('says %s: %p', (_, narrowing, expected) => {
    expect(canChange(narrowing)).toBe(expected);
    expect(changesTest(narrowing, 'v') !== null).toBe(expected);
  });
});
