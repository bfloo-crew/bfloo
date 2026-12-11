// `byteOrderOf` on hand-made rule texts: the byte order told from the header of the one 12-byte
// `text` constant the rule of `pg_roles` holds, and `unknown` for every text that does not tell it
// (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { byteOrderOf } from './byte-order.ts';

// A constant of a type and a datum of the bytes given, written as a server writes it
function constant(type: number, length: number, bytes: string): string {
  return (
    `{CONST :consttype ${type} :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false ` +
    `:constisnull false :location -1 :constvalue ${length} [ ${bytes} ]}`
  );
}

// A rule that holds the constant given deep inside it, as the rule of a view does
function ruleWith(...constants: string[]): string {
  return (
    '({QUERY :commandType 1 :rtable ({RTE :relid 1259}) :targetList (' +
    constants.map((one, at) => `{TARGETENTRY :expr ${one} :resno ${at + 1}}`).join(' ') +
    ') :jointree {FROMEXPR :fromlist ({RANGETBLREF :rtindex 1})}})'
  );
}

// The constant `'********'` as a little-endian server writes it
const MASK_LITTLE = constant(25, 12, '48 0 0 0 42 42 42 42 42 42 42 42');

// The same constant as a big-endian server writes it
const MASK_BIG = constant(25, 12, '0 0 0 12 42 42 42 42 42 42 42 42');

describe('byteOrderOf', () => {
  test('tells a little-endian server from a header of 12 shifted left by two', () => {
    expect(byteOrderOf(ruleWith(MASK_LITTLE))).toBe('little');
  });

  test('tells a big-endian server from a header of 12', () => {
    expect(byteOrderOf(ruleWith(MASK_BIG))).toBe('big');
  });

  test('finds the constant whatever else the rule holds before it', () => {
    const other = constant(25, 5, '20 0 0 0 97');

    expect(byteOrderOf(ruleWith(other, MASK_BIG))).toBe('big');
  });

  test('is not changed by the sign a byte after the header is written with', () => {
    // The four header bytes are below 128, so every platform prints them alike; only a byte after
    // them could be printed signed (one above 127 is a negative number on x86-64), and the probe
    // reads none of those
    const signed = constant(25, 12, '48 0 0 0 -42 -42 -42 -42 -42 -42 -42 -42');

    expect(byteOrderOf(ruleWith(signed))).toBe('little');
  });

  test('passes by a constant of another type of the same length', () => {
    const integers = constant(23, 12, '0 0 0 12 42 42 42 42 42 42 42 42');

    expect(byteOrderOf(ruleWith(integers, MASK_LITTLE))).toBe('little');
  });

  test('takes the first constant that is the probe', () => {
    expect(byteOrderOf(ruleWith(MASK_BIG, MASK_LITTLE))).toBe('big');
  });

  test.each([
    { why: 'a rule with no constant', rule: ruleWith() },
    {
      why: 'a rule with no constant of the type text',
      rule: ruleWith(constant(23, 12, '48 0 0 0 1 1 1 1 1 1 1 1'))
    },
    { why: 'a rule with no constant of 12 bytes', rule: ruleWith(constant(25, 5, '20 0 0 0 97')) },
    {
      why: 'a header that is neither',
      rule: ruleWith(constant(25, 12, '7 7 7 7 1 1 1 1 1 1 1 1'))
    },
    { why: 'a text that is no tree', rule: 'not a tree' },
    { why: 'a text that is empty', rule: '' }
  ])('gives unknown for $why', ({ rule }) => {
    expect(byteOrderOf(rule)).toBe('unknown');
  });
});
