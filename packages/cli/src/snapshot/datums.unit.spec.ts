// `decodeDatum` on constants written by hand as a server of each byte order writes them: a value
// passed by value, a registered object and an enum label, a text with either header, an array
// with NULLs and padding, a composite with a dropped attribute, a range, a multirange and a domain,
// and every constant it refuses (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { normalizeTree } from '../lib/node-tree/normalize.ts';
import { parseNodeTree } from '../lib/node-tree/parse.ts';
import type { Normalized } from '../lib/node-tree/types.ts';
import {
  arrayOf,
  constantOf,
  datumSourceOf,
  identityOfType,
  longHeader,
  MOOD,
  multirangeOf,
  PG_CLASS,
  PG_CLASS_IDENTITY,
  rangeOf,
  recordOf,
  shortHeader,
  shortImageOf,
  textOf,
  TYPE,
  unsigned,
  wordOf,
  WRITTEN,
  WRITTEN_ORDERS,
  type WrittenOrder
} from './datums.fixtures.ts';
import { decodeDatum } from './datums.ts';

// The flags of a range's last byte: a lower bound included, an upper one included, the lower
// bound open, the upper bound open, and the range empty
const FLAGS = {
  lowerIncluded: 0x02,
  upperIncluded: 0x04,
  lowerOpen: 0x08,
  upperOpen: 0x10,
  empty: 0x01
};

// What a constant of a type reads as: the type's identity and the value
function read(type: number, bytes: readonly number[] | null, order: WrittenOrder) {
  return decodeDatum(constantOf(type, bytes), datumSourceOf(order));
}

// The answer of a read that gave a value: the value of the answer, or the test fails with why not
function valueOf(type: number, bytes: readonly number[] | null, order: WrittenOrder): Normalized {
  const answer = read(type, bytes, order);
  if ('problem' in answer) {
    throw new Error(answer.problem);
  }
  if (typeof answer.normalized !== 'object' || answer.normalized === null) {
    throw new Error('the answer is no object');
  }
  if (Array.isArray(answer.normalized) || !('value' in answer.normalized)) {
    throw new Error('the answer holds no value');
  }
  return answer.normalized.value;
}

// The problem a read gave, or the test fails because it gave a value
function problemOf(
  type: number,
  bytes: readonly number[] | null,
  order: WrittenOrder = 'little'
): string {
  const answer = read(type, bytes, order);
  if (!('problem' in answer)) {
    throw new Error('the constant was read');
  }
  return answer.problem;
}

describe.each(WRITTEN_ORDERS)('a server that writes %s-endian', (order) => {
  describe('a value passed by value', () => {
    test('reads the integer 1 as its own bytes, least significant first', () => {
      expect(read(TYPE.int4, wordOf([1, 0, 0, 0], order), order)).toEqual({
        normalized: { type: identityOfType(TYPE.int4), value: { bytes: [1, 0, 0, 0] } }
      });
    });

    test('reads a number of several bytes as the same bytes whichever order wrote it', () => {
      // 258 is 0x0102
      expect(valueOf(TYPE.int4, wordOf([2, 1, 0, 0], order), order)).toEqual({
        bytes: [2, 1, 0, 0]
      });
    });

    test('reads a bigint and a boolean by their own lengths', () => {
      expect([
        valueOf(TYPE.int8, wordOf([7, 0, 0, 0, 0, 0, 0, 1], order), order),
        valueOf(TYPE.bool, wordOf([1], order), order)
      ]).toEqual([{ bytes: [7, 0, 0, 0, 0, 0, 0, 1] }, { bytes: [1] }]);
    });

    test('refuses bytes that are not a machine word', () => {
      expect(problemOf(TYPE.int4, [1, 0, 0, 0], order)).toBe(
        'a value of the type 23 has bytes of another size than its type'
      );
    });
  });

  describe('NULL', () => {
    test('reads as null under the type’s identity, with no bytes', () => {
      expect(read(TYPE.text, null, order)).toEqual({
        normalized: { type: identityOfType(TYPE.text), value: null }
      });
    });
  });

  describe('a value of variable length', () => {
    test('reads a text with a four-byte header as its characters', () => {
      expect(valueOf(TYPE.text, textOf('hi', order, false), order)).toEqual({ bytes: [104, 105] });
    });

    test('reads a text with a one-byte header as the same characters', () => {
      expect(valueOf(TYPE.text, textOf('hi', order, true), order)).toEqual({ bytes: [104, 105] });
    });

    test('writes each header as its byte order does', () => {
      expect([longHeader(24, order), shortHeader(3, order)]).toEqual([
        WRITTEN[order].header24,
        WRITTEN[order].short3
      ]);
    });

    test('refuses a value that is compressed', () => {
      expect(problemOf(TYPE.text, WRITTEN[order].compressed, order)).toBe(
        'a compressed value (a compressed varlena) cannot be read'
      );
    });

    test('refuses a value kept outside the tree', () => {
      expect(problemOf(TYPE.text, WRITTEN[order].external, order)).toBe(
        'a value kept outside the tree (an external varlena) cannot be read'
      );
    });

    test('refuses a size the bytes do not hold', () => {
      expect(problemOf(TYPE.text, [...longHeader(40, order), 104], order)).toBe(
        'a value of variable length has a size its bytes do not hold'
      );
    });

    test('reads a C string without its end', () => {
      expect(valueOf(TYPE.cstring, [97, 98, 0], order)).toEqual({ bytes: [97, 98] });
    });
  });

  describe('a registered object and an enum label', () => {
    test('names the relation a regclass holds', () => {
      expect(valueOf(TYPE.regclass, wordOf(unsigned(PG_CLASS, 4, 'little'), order), order)).toEqual(
        { object: PG_CLASS_IDENTITY }
      );
    });

    test('reads the id 0 as no object', () => {
      expect(valueOf(TYPE.regclass, wordOf([0, 0, 0, 0], order), order)).toEqual({ object: null });
    });

    test('reads an enum constant as its label’s text', () => {
      expect(valueOf(TYPE.mood, wordOf(unsigned(MOOD.sad, 4, 'little'), order), order)).toEqual({
        label: 'sad'
      });
    });

    test('refuses an id nothing asked about, saying so', () => {
      expect(problemOf(TYPE.regclass, wordOf(unsigned(77, 4, 'little'), order), order)).toBe(
        'the relation 77 was not read'
      );
    });

    test('refuses an id that has no identity, saying why', () => {
      const source = datumSourceOf(order, [['relation', 77, { problem: 'it was dropped' }]]);

      const answer = decodeDatum(
        constantOf(TYPE.regclass, wordOf(unsigned(77, 4, 'little'), order)),
        source
      );

      expect(answer).toEqual({ problem: 'the relation 77 has no identity: it was dropped' });
    });

    test('refuses an enum label that another kind of id names', () => {
      const source = datumSourceOf(order, [['enum-label', 5, { identity: PG_CLASS_IDENTITY }]]);

      const answer = decodeDatum(
        constantOf(TYPE.mood, wordOf(unsigned(5, 4, 'little'), order)),
        source
      );

      expect(answer).toEqual({ problem: 'the enum label 5 is named as something else' });
    });
  });

  describe('an array', () => {
    test('reads the elements with the dimensions and the lower bound', () => {
      const bytes = arrayOf(
        {
          element: TYPE.int4,
          dimensions: [[3, 1]],
          elements: [1, 2, 3].map((one) => unsigned(one, 4, order)),
          alignment: 4
        },
        order
      );

      expect(valueOf(TYPE.int4Array, bytes, order)).toEqual({
        element: identityOfType(TYPE.int4),
        dimensions: [3],
        lowerBounds: [1],
        elements: [{ bytes: [1, 0, 0, 0] }, { bytes: [2, 0, 0, 0] }, { bytes: [3, 0, 0, 0] }]
      });
    });

    test('reads a NULL element as null, through the null bitmap', () => {
      const bytes = arrayOf(
        {
          element: TYPE.int4,
          dimensions: [[3, 1]],
          elements: [unsigned(1, 4, order), null, unsigned(3, 4, order)],
          alignment: 4
        },
        order
      );

      expect(valueOf(TYPE.int4Array, bytes, order)).toEqual({
        element: identityOfType(TYPE.int4),
        dimensions: [3],
        lowerBounds: [1],
        elements: [{ bytes: [1, 0, 0, 0] }, null, { bytes: [3, 0, 0, 0] }]
      });
    });

    test('moves each element up to its type’s alignment', () => {
      // A text is 4-byte aligned, so the second starts after the first's padding
      const bytes = arrayOf(
        {
          element: TYPE.text,
          dimensions: [[2, 1]],
          elements: [textOf('a', order, false), textOf('bc', order, false)],
          alignment: 4
        },
        order
      );

      const value = valueOf(TYPE.textArray, bytes, order);

      expect(value).toMatchObject({ elements: [{ bytes: [97] }, { bytes: [98, 99] }] });
    });

    test('places an element of eight bytes on a multiple of eight after a NULL', () => {
      const bytes = arrayOf(
        {
          element: TYPE.int8,
          dimensions: [[3, 1]],
          elements: [unsigned(5, 8, order), null, unsigned(9, 8, order)],
          alignment: 8
        },
        order
      );

      const value = valueOf(TYPE.int8Array, bytes, order);

      expect(value).toMatchObject({
        elements: [{ bytes: [5, 0, 0, 0, 0, 0, 0, 0] }, null, { bytes: [9, 0, 0, 0, 0, 0, 0, 0] }]
      });
    });

    test('reads the dimensions and the lower bounds of an array of two dimensions', () => {
      const bytes = arrayOf(
        {
          element: TYPE.int4,
          dimensions: [
            [2, 0],
            [2, -3]
          ],
          elements: [1, 2, 3, 4].map((one) => unsigned(one, 4, order)),
          alignment: 4
        },
        order
      );

      expect(valueOf(TYPE.int4Array, bytes, order)).toMatchObject({
        dimensions: [2, 2],
        lowerBounds: [0, -3],
        elements: [
          { bytes: [1, 0, 0, 0] },
          { bytes: [2, 0, 0, 0] },
          { bytes: [3, 0, 0, 0] },
          { bytes: [4, 0, 0, 0] }
        ]
      });
    });

    test('reads an empty array as no dimension and no element', () => {
      const bytes = arrayOf(
        { element: TYPE.int4, dimensions: [], elements: [], alignment: 4 },
        order
      );

      expect(valueOf(TYPE.int4Array, bytes, order)).toEqual({
        element: identityOfType(TYPE.int4),
        dimensions: [],
        lowerBounds: [],
        elements: []
      });
    });

    test('refuses an array whose header names another element type', () => {
      const bytes = arrayOf(
        {
          element: TYPE.text,
          dimensions: [[1, 1]],
          elements: [textOf('a', order, false)],
          alignment: 4
        },
        order
      );

      expect(problemOf(TYPE.int4Array, bytes, order)).toBe(
        'an array of the type 1007 names the element type 25, which its type does not'
      );
    });

    test('reads an array held with a one-byte header as the array it holds, the bytes after it the same', () => {
      const long = arrayOf(
        {
          element: TYPE.int4,
          dimensions: [[2, 1]],
          elements: [1, 2].map((one) => unsigned(one, 4, order)),
          alignment: 4
        },
        order
      );

      expect(valueOf(TYPE.int4Array, shortImageOf(long, order), order)).toEqual(
        valueOf(TYPE.int4Array, long, order)
      );
    });

    test('refuses an array held with a one-byte header whose bytes end before its own header does', () => {
      expect(problemOf(TYPE.int4Array, [shortHeader(4, order), 0, 0, 0], order)).toBe(
        'an array of the type 1007 has fewer bytes than its header'
      );
    });
  });

  describe('a value of variable length packed with a one-byte header inside a tuple or a range', () => {
    // An array of integers as a tuple packs it: the one-byte header, the bytes after it unchanged
    const items = (...values: number[]) =>
      shortImageOf(
        arrayOf(
          {
            element: TYPE.int4,
            dimensions: [[values.length, 1]],
            elements: values.map((one) => unsigned(one, 4, order)),
            alignment: 4
          },
          order
        ),
        order
      );

    // The value `decodeDatum` gives an array of the integers
    const integers = (...values: number[]) => ({
      element: identityOfType(TYPE.int4),
      dimensions: [values.length],
      lowerBounds: [1],
      elements: values.map((one) => ({ bytes: [one, 0, 0, 0] }))
    });

    // A range of integers [1,5) as a tuple packs it
    const span = shortImageOf(
      rangeOf(
        TYPE.int4range,
        [unsigned(1, 4, order), unsigned(5, 4, order)],
        FLAGS.lowerIncluded,
        4,
        order
      ),
      order
    );

    // A range of texts [a,c) whose bounds a range packs with a one-byte header, never padded, and
    // the same range as a tuple packs it
    const wordsRange = rangeOf(
      TYPE.textrange,
      [textOf('a', order, true), textOf('c', order, true)],
      FLAGS.lowerIncluded,
      4,
      order,
      true
    );
    const words = shortImageOf(wordsRange, order);

    // The attributes of a `wrapper`, each packed short
    const wrapperAttributes = [
      { bytes: items(1, 2), alignment: 4, short: true },
      { bytes: span, alignment: 4, short: true },
      { bytes: textOf('hi', order, true), alignment: 4, short: true },
      { bytes: words, alignment: 4, short: true }
    ];

    // What a `wrapper` of those attributes reads as
    const wrapperValue = {
      fields: {
        items: integers(1, 2),
        span: {
          empty: false,
          lower: { inclusive: true, value: { bytes: [1, 0, 0, 0] } },
          upper: { inclusive: false, value: { bytes: [5, 0, 0, 0] } }
        },
        label: { bytes: [104, 105] },
        words: {
          empty: false,
          lower: { inclusive: true, value: { bytes: [97] } },
          upper: { inclusive: false, value: { bytes: [99] } }
        }
      }
    };

    test('reads an array, a range, a text and a range of texts packed short in a composite', () => {
      const bytes = recordOf(TYPE.wrapper, wrapperAttributes, order);

      expect(valueOf(TYPE.wrapper, bytes, order)).toEqual(wrapperValue);
    });

    test('reads a composite packed short in a composite, with an array packed short beside it', () => {
      const inner = shortImageOf(recordOf(TYPE.wrapper, wrapperAttributes, order), order);
      const bytes = recordOf(
        TYPE.outer,
        [
          { bytes: inner, alignment: 8, short: true },
          { bytes: items(3), alignment: 4, short: true },
          { bytes: textOf('zz', order, true), alignment: 4, short: true }
        ],
        order
      );

      expect(valueOf(TYPE.outer, bytes, order)).toEqual({
        fields: { inner: wrapperValue, items: integers(3), label: { bytes: [122, 122] } }
      });
    });

    test('reads a range of texts whose bounds carry a one-byte header', () => {
      expect(valueOf(TYPE.textrange, wordsRange, order)).toEqual(wrapperValue.fields.words);
    });
  });

  describe('a composite', () => {
    // The attributes of `pair` as a tuple holds them: `a`, `b`, the dropped `c` and `d`
    const attributes = (c: number[] | null, d: number[] | null = unsigned(9, 4, order)) => [
      { bytes: unsigned(7, 4, order), alignment: 4 },
      { bytes: textOf('hi', order, true), alignment: 4, short: true },
      { bytes: c, alignment: 4 },
      { bytes: d, alignment: 4 }
    ];

    test('reads each attribute by its name, passing over a dropped one', () => {
      // A tuple made before `c` was dropped still holds its bytes
      const bytes = recordOf(TYPE.pair, attributes(unsigned(5, 4, order)), order);

      expect(valueOf(TYPE.pair, bytes, order)).toEqual({
        fields: { a: { bytes: [7, 0, 0, 0] }, b: { bytes: [104, 105] }, d: { bytes: [9, 0, 0, 0] } }
      });
    });

    test('reads a tuple made after the drop, which holds NULL for the dropped attribute', () => {
      const bytes = recordOf(TYPE.pair, attributes(null), order);

      expect(valueOf(TYPE.pair, bytes, order)).toEqual({
        fields: { a: { bytes: [7, 0, 0, 0] }, b: { bytes: [104, 105] }, d: { bytes: [9, 0, 0, 0] } }
      });
    });

    test('reads a NULL attribute as null', () => {
      const bytes = recordOf(TYPE.pair, attributes(null, null), order);

      expect(valueOf(TYPE.pair, bytes, order)).toEqual({
        fields: { a: { bytes: [7, 0, 0, 0] }, b: { bytes: [104, 105] }, d: null }
      });
    });

    test('reads the attributes a tuple made before an ADD COLUMN lacks as null', () => {
      // The tuple holds two attributes: the type has since gained more
      const bytes = recordOf(TYPE.pair, attributes(null, null).slice(0, 2), order);

      expect(valueOf(TYPE.pair, bytes, order)).toEqual({
        fields: { a: { bytes: [7, 0, 0, 0] }, b: { bytes: [104, 105] }, d: null }
      });
    });

    test('refuses a tuple that names another type', () => {
      const bytes = recordOf(TYPE.mood, attributes(null), order);

      expect(problemOf(TYPE.pair, bytes, order)).toBe(
        'a composite value of the type 9100 names the type 9001'
      );
    });

    test('refuses an anonymous record', () => {
      const bytes = recordOf(TYPE.record, attributes(null), order);

      expect(problemOf(TYPE.pair, bytes, order)).toBe(
        'an anonymous record means nothing in another database'
      );
    });
  });

  describe('a range', () => {
    test('reads the bounds and whether each is included', () => {
      const bytes = rangeOf(
        TYPE.int4range,
        [unsigned(1, 4, order), unsigned(5, 4, order)],
        FLAGS.lowerIncluded,
        4,
        order
      );

      expect(valueOf(TYPE.int4range, bytes, order)).toEqual({
        empty: false,
        lower: { inclusive: true, value: { bytes: [1, 0, 0, 0] } },
        upper: { inclusive: false, value: { bytes: [5, 0, 0, 0] } }
      });
    });

    test('reads an open bound as null and an included upper bound', () => {
      const bytes = rangeOf(
        TYPE.int4range,
        [unsigned(5, 4, order)],
        FLAGS.lowerOpen | FLAGS.upperIncluded,
        4,
        order
      );

      expect(valueOf(TYPE.int4range, bytes, order)).toEqual({
        empty: false,
        lower: null,
        upper: { inclusive: true, value: { bytes: [5, 0, 0, 0] } }
      });
    });

    test('reads a range with no upper bound', () => {
      const bytes = rangeOf(
        TYPE.int4range,
        [unsigned(1, 4, order)],
        FLAGS.lowerIncluded | FLAGS.upperOpen,
        4,
        order
      );

      expect(valueOf(TYPE.int4range, bytes, order)).toEqual({
        empty: false,
        lower: { inclusive: true, value: { bytes: [1, 0, 0, 0] } },
        upper: null
      });
    });

    test('reads an empty range as empty', () => {
      const bytes = rangeOf(TYPE.int4range, [], FLAGS.empty, 4, order);

      expect(valueOf(TYPE.int4range, bytes, order)).toEqual({ empty: true });
    });

    test('places the bounds of a range of eight-byte numbers on a multiple of eight', () => {
      const bytes = rangeOf(
        TYPE.int8range,
        [unsigned(1, 8, order), unsigned(5, 8, order)],
        FLAGS.lowerIncluded,
        8,
        order
      );

      expect(valueOf(TYPE.int8range, bytes, order)).toMatchObject({
        lower: { value: { bytes: [1, 0, 0, 0, 0, 0, 0, 0] } },
        upper: { value: { bytes: [5, 0, 0, 0, 0, 0, 0, 0] } }
      });
    });

    test('refuses a range that names another type', () => {
      const bytes = rangeOf(TYPE.int8range, [], FLAGS.empty, 4, order);

      expect(problemOf(TYPE.int4range, bytes, order)).toBe(
        'a range of the type 3904 names the type 3926'
      );
    });
  });

  describe('a multirange', () => {
    // The two ranges [1,3) and [5,8), each of two bounds of four bytes
    const ranges = [
      { flags: FLAGS.lowerIncluded, bounds: [unsigned(1, 4, order), unsigned(3, 4, order)] },
      { flags: FLAGS.lowerIncluded, bounds: [unsigned(5, 4, order), unsigned(8, 4, order)] }
    ];

    test('reads each range from where the items say it starts', () => {
      const bytes = multirangeOf(TYPE.int4multirange, ranges, [8], 4, order);

      expect(valueOf(TYPE.int4multirange, bytes, order)).toEqual({
        ranges: [
          {
            empty: false,
            lower: { inclusive: true, value: { bytes: [1, 0, 0, 0] } },
            upper: { inclusive: false, value: { bytes: [3, 0, 0, 0] } }
          },
          {
            empty: false,
            lower: { inclusive: true, value: { bytes: [5, 0, 0, 0] } },
            upper: { inclusive: false, value: { bytes: [8, 0, 0, 0] } }
          }
        ]
      });
    });

    test('adds the lengths back to the nearest item that holds an offset', () => {
      // Three ranges, the first item an offset (flag 0x80000000) and the second a length
      const three = [
        ...ranges,
        { flags: FLAGS.lowerIncluded, bounds: [unsigned(10, 4, order), unsigned(12, 4, order)] }
      ];
      const bytes = multirangeOf(TYPE.int4multirange, three, [0x80000008, 8], 4, order);

      expect(valueOf(TYPE.int4multirange, bytes, order)).toMatchObject({
        ranges: [
          { lower: { value: { bytes: [1, 0, 0, 0] } } },
          { lower: { value: { bytes: [5, 0, 0, 0] } } },
          { lower: { value: { bytes: [10, 0, 0, 0] } } }
        ]
      });
    });

    test('reads a multirange of no range as no ranges', () => {
      const bytes = multirangeOf(TYPE.int4multirange, [], [], 4, order);

      expect(valueOf(TYPE.int4multirange, bytes, order)).toEqual({ ranges: [] });
    });

    test('refuses a multirange that names another type', () => {
      const bytes = multirangeOf(TYPE.int8multirange, [], [], 8, order);

      expect(problemOf(TYPE.int4multirange, bytes, order)).toBe(
        'a multirange of the type 4451 names the type 4536'
      );
    });
  });

  describe('a domain', () => {
    test('reads as its base type, under the domain’s own identity', () => {
      expect(read(TYPE.positive, wordOf([7, 0, 0, 0], order), order)).toEqual({
        normalized: { type: identityOfType(TYPE.positive), value: { bytes: [7, 0, 0, 0] } }
      });
    });
  });

  describe('what is refused', () => {
    test('refuses a constant of the type aclitem, on purpose: it holds the ids of roles, which no name replaces', () => {
      expect(read(TYPE.aclitem, new Array<number>(12).fill(0), order)).toStrictEqual({
        problem: 'a constant of the type aclitem cannot be read',
        refused: {
          type: 'aclitem',
          holds: 'the ids of roles',
          byName: false,
          valueType: identityOfType(TYPE.aclitem)
        }
      });
    });

    test('refuses an array of aclitem, saying the array as the value and aclitem as what holds the ids', () => {
      const bytes = arrayOf(
        {
          element: TYPE.aclitem,
          dimensions: [[1, 1]],
          elements: [new Array<number>(12).fill(0)],
          alignment: 4
        },
        order
      );

      expect(read(TYPE.aclitemArray, bytes, order)).toStrictEqual({
        problem: 'a constant of the type aclitem cannot be read',
        refused: {
          type: 'aclitem',
          holds: 'the ids of roles',
          byName: false,
          valueType: identityOfType(TYPE.aclitemArray)
        }
      });
    });

    // An array of object ids holding the ids 5 and 6, and one holding none
    const oids = (...values: number[]) =>
      arrayOf(
        {
          element: TYPE.oid,
          dimensions: values.length === 0 ? [] : [[values.length, 1]],
          elements: values.map((one) => unsigned(one, 4, order)),
          alignment: 4
        },
        order
      );

    // What a constant of a type that holds ids is refused with: the sentence, and the refusal, the
    // type that holds the ids, what they are, whether a name can replace them, and the type of the
    // whole value, which is the one inside only for a type alone
    const refusedAs = (
      held: { type: string; holds: string; byName: boolean },
      valueType: number
    ) => ({
      problem: `a value of the type ${held.type} is not read: it holds ${held.holds}, which mean nothing in another database`,
      refused: { ...held, valueType: identityOfType(valueType) }
    });
    const OIDS = { type: 'oid', holds: 'object ids', byName: true };

    test.each([
      {
        what: 'an oid',
        type: TYPE.oid,
        bytes: wordOf([5], order),
        problem: refusedAs(OIDS, TYPE.oid)
      },
      {
        what: 'an xid',
        type: TYPE.xid,
        bytes: wordOf([5], order),
        problem: refusedAs({ type: 'xid', holds: 'transaction ids', byName: false }, TYPE.xid)
      },
      {
        what: 'an oidvector',
        type: TYPE.oidvector,
        bytes: textOf('x', order, false),
        problem: refusedAs({ type: 'oidvector', holds: 'object ids', byName: true }, TYPE.oidvector)
      },
      {
        what: 'an array of oids',
        type: TYPE.oidArray,
        bytes: oids(5, 6),
        problem: refusedAs(OIDS, TYPE.oidArray)
      },
      {
        what: 'an empty array of oids',
        type: TYPE.oidArray,
        bytes: oids(),
        problem: refusedAs(OIDS, TYPE.oidArray)
      },
      {
        what: 'a domain over oid',
        type: TYPE.oidDomain,
        bytes: wordOf([5], order),
        problem: refusedAs(OIDS, TYPE.oidDomain)
      }
    ])(
      'refuses $what, whose numbers name nothing outside their database, saying the type and what its numbers are',
      (row) => {
        expect(read(row.type, row.bytes, order)).toStrictEqual(row.problem);
      }
    );

    // A constant it cannot read for a reason that is no type of ids: a type no one read, an
    // anonymous record (it holds attributes no catalog names, no ids of a database's own: a limit
    // of what Bfloo reads), an array that claims too much. None is a refusal, so none says one
    test.each([
      {
        what: 'a type no one read',
        answer: () =>
          decodeDatum(
            { ...constantOf(TYPE.int4, wordOf([1], order)), type: TYPE.missing },
            datumSourceOf(order)
          )
      },
      {
        what: 'an anonymous record',
        answer: () => read(TYPE.record, wordOf([1], order), order)
      },
      {
        what: 'an array that claims more elements than its bytes hold',
        answer: () =>
          read(
            TYPE.int4Array,
            arrayOf(
              { element: TYPE.int4, dimensions: [[10_000_000, 1]], elements: [], alignment: 4 },
              order
            ),
            order
          )
      }
    ])('is no refusal on purpose for $what', (row) => {
      expect(row.answer()).toStrictEqual({ problem: expect.any(String) });
    });

    test('refuses an array that claims more elements than its bytes can hold', () => {
      // 10 million elements in the 8 bytes after the header: a count that cannot fit
      const bytes = arrayOf(
        { element: TYPE.int4, dimensions: [[10_000_000, 1]], elements: [], alignment: 4 },
        order
      );

      expect(problemOf(TYPE.int4Array, bytes, order)).toBe(
        'an array of the type 1007 has more elements than its bytes can hold'
      );
    });

    test('refuses an array of NULLs whose count is more than its bitmap can hold', () => {
      // One NULL element and its bitmap, the dimension then made 10 million
      const bytes = arrayOf(
        { element: TYPE.int4, dimensions: [[1, 1]], elements: [null], alignment: 4 },
        order
      );
      bytes.splice(16, 4, ...unsigned(10_000_000, 4, order));

      expect(problemOf(TYPE.int4Array, bytes, order)).toBe(
        'an array of the type 1007 has more elements than its bytes can hold'
      );
    });

    test('refuses a multirange that claims more ranges than its bytes can hold', () => {
      const bytes = multirangeOf(TYPE.int4multirange, [], [], 4, order);
      bytes.splice(8, 4, ...unsigned(10_000_000, 4, order));

      expect(problemOf(TYPE.int4multirange, bytes, order)).toBe(
        'a multirange of the type 4451 has more ranges than its bytes can hold'
      );
    });

    test('refuses a type no one read', () => {
      const unread = { ...constantOf(TYPE.int4, wordOf([1], order)), type: TYPE.missing };

      expect(decodeDatum(unread, datumSourceOf(order))).toEqual({
        problem: 'the type 9999 was not read'
      });
    });

    test('refuses a type that has no identity, saying why', () => {
      const source = datumSourceOf(order, [['type', TYPE.int4, { problem: 'it was dropped' }]]);

      expect(decodeDatum(constantOf(TYPE.int4, wordOf([1], order)), source)).toEqual({
        problem: 'the type 23 has no identity: it was dropped'
      });
    });
  });
});

describe('a server of an unknown byte order', () => {
  test('reads nothing, not even a NULL', () => {
    expect([
      decodeDatum(constantOf(TYPE.int4, wordOf([1], 'little')), datumSourceOf('unknown')),
      decodeDatum(constantOf(TYPE.int4, null), datumSourceOf('unknown'))
    ]).toEqual([
      { problem: 'the byte order of the server is unknown' },
      { problem: 'the byte order of the server is unknown' }
    ]);
  });
});

describe('the byte order decides the bytes', () => {
  test('reads the integer 1 from the word `1 0 0 0 0 0 0 0` on a little-endian server', () => {
    expect(valueOf(TYPE.int4, [1, 0, 0, 0, 0, 0, 0, 0], 'little')).toEqual({ bytes: [1, 0, 0, 0] });
  });

  test('reads the integer 1 from the word `0 0 0 0 0 0 0 1` on a big-endian server', () => {
    expect(valueOf(TYPE.int4, [0, 0, 0, 0, 0, 0, 0, 1], 'big')).toEqual({ bytes: [1, 0, 0, 0] });
  });

  test('reads one word as two numbers under two byte orders', () => {
    const word = [0, 0, 0, 0, 0, 0, 0, 1];

    expect([valueOf(TYPE.int4, word, 'little'), valueOf(TYPE.int4, word, 'big')]).toEqual([
      { bytes: [0, 0, 0, 0] },
      { bytes: [1, 0, 0, 0] }
    ]);
  });

  test('reads a header’s size by the byte order', () => {
    // The four bytes of a header are a size of 6 on a little-endian server, which the text's bytes
    // hold, and a size of 402653184 on a big-endian one, which they do not
    const text = [24, 0, 0, 0, 104, 105];

    expect([valueOf(TYPE.text, text, 'little'), problemOf(TYPE.text, text, 'big')]).toEqual([
      { bytes: [104, 105] },
      'a value of variable length has a size its bytes do not hold'
    ]);
  });
});

describe('a constant in a tree', () => {
  // The constant 1 of type integer as the text of a tree gives it, its bytes as given
  const treeOf = (bytes: string) =>
    `{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ` +
    `:constisnull false :location -1 :constvalue 4 [ ${bytes} ]}`;

  // The tree read with the keys that decode a constant as a little-endian server wrote it
  function walk(text: string) {
    const fields = nodeFieldsOf(16);
    const parsed = parseNodeTree(text);
    if (fields === undefined || 'problem' in parsed) {
      throw new Error('the text is no tree');
    }
    return normalizeTree(parsed.tree, fields, {
      id: (catalog, oid) => ({ normalized: `${catalog}:${oid}` }),
      column: (attnum) => ({ normalized: attnum }),
      datum: (part) => decodeDatum(part, datumSourceOf('little')),
      fieldNumber: (type, number) => ({ normalized: [type, number] }),
      rowArguments: () => ({ all: true })
    });
  }

  test('reads a byte written as a negative number as the same byte written modulo 256', () => {
    const negative = walk(treeOf('-1 -2 0 0 0 0 0 0'));
    const positive = walk(treeOf('255 254 0 0 0 0 0 0'));

    expect(negative).toEqual(positive);
    expect(negative).toMatchObject({
      normalized: { fields: { constvalue: { value: { bytes: [255, 254, 0, 0] } } } }
    });
  });
});
