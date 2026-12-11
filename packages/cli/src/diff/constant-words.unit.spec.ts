// `constantSides` on constants built by hand: the words of each type that has some (numbers, text,
// booleans, enum labels, dates and times, the objects a `reg*` value names), NULL, `alike` for two
// sides that read the same, and `undefined` for every constant that has no words, never its bytes
// (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import type { Normalized } from '../lib/node-tree/types.ts';
import { type ConstantReading, constantSides } from './constant-words.ts';

// A type of `pg_catalog`, as a normalized datum holds it
function builtin(name: string): Normalized {
  return {
    kind: 'type',
    owner: { schema: 'pg_catalog' },
    name,
    typeKind: 'base',
    base: null
  };
}

// A constant of a type of `pg_catalog`, from the bytes of its value
function constant(type: string, bytes: number[]): Normalized {
  return { type: builtin(type), value: { bytes } };
}

// The bytes of a whole number of the size given, least significant first, two's complement
function integerBytes(value: bigint, size: number): number[] {
  const bytes: number[] = [];
  let rest = BigInt.asUintN(size * 8, value);
  for (let at = 0; at < size; at++) {
    bytes.push(Number(rest & 255n));
    rest >>= 8n;
  }
  return bytes;
}

// The bytes of a floating-point number of the size given (4 or 8), little-endian
function floatBytes(value: number, size: 4 | 8): number[] {
  const view = new DataView(new ArrayBuffer(size));
  if (size === 4) view.setFloat32(0, value, true);
  else view.setFloat64(0, value, true);
  return [...new Uint8Array(view.buffer)];
}

// The bytes of a text
function textBytes(text: string): number[] {
  return [...new TextEncoder().encode(text)];
}

// How the bytes are read by default: servers that write the least significant byte first, in UTF-8
const READING: ConstantReading = { littleEndian: true, text: 'utf8' };

// What `constantSides` says of two constants, by default for servers that write the least
// significant byte first and hold their text in UTF-8
function said(before: Normalized, after: Normalized, reading: ConstantReading = READING) {
  return constantSides(before, after, reading);
}

// The words the earlier of two constants is said as, `undefined` when the pair has none
function wordsOf(value: Normalized, other: Normalized): string | undefined {
  const sides = said(value, other);
  return typeof sides === 'object' ? sides.before : undefined;
}

describe('constantSides', () => {
  describe('numbers', () => {
    test.each([
      ['smallint', 'int2', integerBytes(-2n, 2), integerBytes(7n, 2), '-2', '7'],
      ['integer', 'int4', integerBytes(1n, 4), integerBytes(300n, 4), '1', '300'],
      ['bigint', 'int8', integerBytes(-9n, 8), integerBytes(2n ** 40n, 8), '-9', '1099511627776']
    ])('says a %s as the whole number', (_name, type, first, second, before, after) => {
      expect(said(constant(type, first), constant(type, second))).toEqual({
        kind: 'constant',
        before,
        after
      });
    });

    test.each([
      ['double precision', 'float8', 8, 0.4, 0.3, '0.4', '0.3'],
      ['double precision', 'float8', 8, 1e20, 1.5e-5, '1e+20', '1.5e-05'],
      ['double precision', 'float8', 8, 100, 0.1, '100', '0.1'],
      ['double precision', 'float8', 8, -0, Infinity, '-0', "'Infinity'"],
      ['real', 'float4', 4, 0.4, 0.3, '0.4', '0.3'],
      ['real', 'float4', 4, 16777216, NaN, '1.6777216e+07', "'NaN'"]
    ] as const)(
      'says a %s as the shortest digits that read back',
      (_name, type, size, first, second, before, after) => {
        expect(
          said(constant(type, floatBytes(first, size)), constant(type, floatBytes(second, size)))
        ).toEqual({ kind: 'constant', before, after });
      }
    );

    // A float4 is told in exponent form from the sixth digit, a float8 from the fifteenth, as
    // PostgreSQL writes them
    test.each([
      [100000, '100000'],
      [1000000, '1e+06'],
      [123456790, '1.2345679e+08'],
      [16777216, '1.6777216e+07'],
      [0.0001, '0.0001'],
      [0.00001, '1e-05']
    ])('says the float4 %p as %p', (value, words) => {
      expect(
        wordsOf(constant('float4', floatBytes(value, 4)), constant('float4', floatBytes(0.5, 4)))
      ).toBe(words);
    });

    test('says a float8 in exponent form from the fifteenth digit only', () => {
      expect(
        wordsOf(constant('float8', floatBytes(1e6, 8)), constant('float8', floatBytes(0.5, 8)))
      ).toBe('1000000');
      expect(
        wordsOf(constant('float8', floatBytes(1e15, 8)), constant('float8', floatBytes(0.5, 8)))
      ).toBe('1e+15');
    });

    test('says a numeric from its digits in base 10000: a fraction, a whole number, a negative one', () => {
      // 0.3: the short form, weight -1, scale 1, the one digit 3000
      const threeTenths = constant('numeric', [0xff, 0x80, 0xb8, 0x0b]);
      // 123.45: weight 0, scale 2, the digits 123 and 4500
      const mixed = constant('numeric', [0x00, 0x81, 0x7b, 0x00, 0x94, 0x11]);
      // -5: the short form with its sign bit, weight 0, scale 0
      const negative = constant('numeric', [0x00, 0xa0, 0x05, 0x00]);
      // 12345: weight 1, the digits 1 and 2345
      const long = constant('numeric', [0x01, 0x80, 0x01, 0x00, 0x29, 0x09]);

      expect([said(threeTenths, mixed), said(negative, long)]).toEqual([
        { kind: 'constant', before: '0.3', after: '123.45' },
        { kind: 'constant', before: '-5', after: '12345' }
      ]);
    });

    test('has no words for a numeric on a server of the other byte order, or one that is NaN', () => {
      const threeTenths = constant('numeric', [0xff, 0x80, 0xb8, 0x0b]);
      const nan = constant('numeric', [0x00, 0xc0]);

      expect(said(threeTenths, threeTenths, { ...READING, littleEndian: false })).toBeUndefined();
      expect(said(threeTenths, nan)).toBeUndefined();
    });

    test('has no words for a number whose bytes are not the length of its type', () => {
      expect(said(constant('int4', [1, 0]), constant('int4', [2, 0, 0, 0]))).toBeUndefined();
    });
  });

  describe('text, booleans and NULL', () => {
    test('says text as a quoted literal, a quote doubled, whichever of the three types holds it', () => {
      expect(
        said(constant('text', textBytes('eu')), constant('varchar', textBytes("it's")))
      ).toEqual({ kind: 'constant', before: "'eu'", after: "'it''s'" });
      expect(wordsOf(constant('bpchar', textBytes('x ')), constant('text', textBytes('y')))).toBe(
        "'x '"
      );
    });

    test('says text with a byte beyond ASCII in UTF-8, and has no words for it under another encoding', () => {
      const accented = constant('text', [0xc3, 0xa9]);
      const plain = constant('text', textBytes('a'));

      expect(wordsOf(accented, plain)).toBe("'é'");
      expect(said(accented, plain, { littleEndian: true, text: 'ascii' })).toBeUndefined();
      // Text of ASCII alone is the same in every encoding
      expect(
        said(constant('text', textBytes('eu')), plain, { littleEndian: true, text: 'ascii' })
      ).toEqual({ kind: 'constant', before: "'eu'", after: "'a'" });
    });

    test('says a name without the NULs it is padded with', () => {
      const padded = [...textBytes('users'), 0, 0, 0];

      expect(wordsOf(constant('name', padded), constant('text', textBytes('y')))).toBe("'users'");
    });

    test('has no words for text that is not UTF-8 or holds a control character', () => {
      expect(
        said(constant('text', [0xff, 0xfe]), constant('text', textBytes('a')))
      ).toBeUndefined();
      expect(
        said(constant('text', textBytes('a\nb')), constant('text', textBytes('a')))
      ).toBeUndefined();
    });

    test('says a boolean as true or false', () => {
      expect(said(constant('bool', [1]), constant('bool', [0]))).toEqual({
        kind: 'constant',
        before: 'true',
        after: 'false'
      });
    });

    test('says NULL, against a value', () => {
      const missing: Normalized = { type: builtin('int4'), value: null };

      expect(said(missing, constant('int4', integerBytes(1n, 4)))).toEqual({
        kind: 'constant',
        before: 'NULL',
        after: '1'
      });
    });
  });

  describe('dates and times', () => {
    test('says a date as an ISO literal, days from 2000-01-01', () => {
      expect(
        said(constant('date', integerBytes(0n, 4)), constant('date', integerBytes(-1n, 4)))
      ).toEqual({
        kind: 'constant',
        before: "'2000-01-01'",
        after: "'1999-12-31'"
      });
    });

    test('says a time of day with the microseconds it has, trailing zeros left off', () => {
      const at = (microseconds: bigint) => constant('time', integerBytes(microseconds, 8));

      expect(said(at(3_723_500_000n), at(0n))).toEqual({
        kind: 'constant',
        before: "'01:02:03.5'",
        after: "'00:00:00'"
      });
    });

    test('says a timestamp and a timestamp with a time zone, which is UTC, with +00', () => {
      const zero = integerBytes(0n, 8);
      const before = integerBytes(-1n, 8);

      expect(said(constant('timestamp', zero), constant('timestamp', before))).toEqual({
        kind: 'constant',
        before: "'2000-01-01 00:00:00'",
        after: "'1999-12-31 23:59:59.999999'"
      });
      expect(said(constant('timestamptz', zero), constant('timestamptz', before))).toEqual({
        kind: 'constant',
        before: "'2000-01-01 00:00:00+00'",
        after: "'1999-12-31 23:59:59.999999+00'"
      });
    });

    test('has no words for a date outside the years 1 to 9999', () => {
      const infinity = constant('date', integerBytes(2n ** 31n - 1n, 4));

      expect(said(infinity, constant('date', integerBytes(0n, 4)))).toBeUndefined();
    });
  });

  describe('enum labels and the objects a reg value names', () => {
    // A value that is an enum's label, of the type given
    function label(text: string, schema = 'public'): Normalized {
      const type: Normalized = {
        kind: 'type',
        owner: { schema },
        name: 'status',
        typeKind: 'enum',
        base: null
      };
      return { type, value: { label: text } };
    }

    // A value of `regclass`, naming the table given
    function relation(name: string): Normalized {
      return {
        type: builtin('regclass'),
        value: {
          object: {
            kind: 'relation',
            owner: { schema: 'public' },
            name,
            arguments: null,
            accessMethod: null
          }
        }
      };
    }

    test('says a label quoted, with its type', () => {
      expect(said(label('active'), label('closed', 'app'))).toEqual({
        kind: 'constant',
        before: "'active' of public.status",
        after: "'closed' of app.status"
      });
    });

    test('says a reg value as the object it names, told as that kind', () => {
      expect(said(relation('old_seq'), relation('users_seq'))).toEqual({
        kind: 'relation',
        before: 'public.old_seq',
        after: 'public.users_seq'
      });
    });

    test('has no words for a pair told as two kinds, a relation against a number', () => {
      expect(said(relation('old_seq'), constant('int4', integerBytes(1n, 4)))).toBeUndefined();
    });
  });

  describe('what has no words', () => {
    test('is undefined for a type of another schema than pg_catalog, never the bytes', () => {
      const custom = (byte: number): Normalized => ({
        type: {
          kind: 'type',
          owner: { schema: 'public' },
          name: 'money_ish',
          typeKind: 'base',
          base: null
        },
        value: { bytes: [byte] }
      });

      expect(said(custom(1), custom(2))).toBeUndefined();
    });

    test('is undefined for a type of pg_catalog that has no printer, such as a uuid', () => {
      expect(said(constant('uuid', [1, 2, 3]), constant('uuid', [4, 5, 6]))).toBeUndefined();
    });

    test('is undefined for a value that is no datum', () => {
      expect(said('x', 'y')).toBeUndefined();
      expect(said([], [])).toBeUndefined();
    });
  });

  describe('alike', () => {
    test('is alike for two types that hold one number: the type’s own field says what differs', () => {
      expect(
        said(constant('int4', integerBytes(1n, 4)), constant('int8', integerBytes(1n, 8)))
      ).toBe('alike');
    });
  });
});
