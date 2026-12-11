// `samePartitionKeyAcross` on hand-built snapshots: what makes two partition keys one in two
// databases (the strategy, the number of parts, each part's column by name, its operator class and
// collation by identity, the expressions by their trees), the order they are told in, and what a
// side that cannot be read ends in (as of 2026-12-10); what a whole comparison does with the key is
// in compare.unit.spec.ts and compare-refusal.unit.spec.ts

import { describe, expect, test } from 'bun:test';

import {
  column,
  constant,
  INTEGER_FACTS,
  keyOver,
  parsed,
  type Parts,
  READS_A,
  snapshotOf,
  tableOf
} from './hand-snapshots.fixtures.ts';
import { samePartitionKeyAcross } from './partition-key-across.ts';

// The names and the facts the operator classes and the integers the specs use are read with
const NAMED: Parts = {
  objects: [
    ['operator-class', 10, 'int4_ops'],
    ['operator-class', 11, 'text_ops']
  ],
  collations: [
    [100, 'C'],
    [101, 'POSIX']
  ],
  types: [[23, 'integer']],
  facts: [[23, INTEGER_FACTS]]
};

// The table of each snapshot given as `samePartitionKeyAcross` is told them; what it answers is
// held as it is, so a spec says it in plain data
function told(before: Parts, after: Parts): unknown {
  const one = snapshotOf({ ...NAMED, ...before });
  const other = snapshotOf({ ...NAMED, ...after });
  return samePartitionKeyAcross({
    before: { snapshot: one, table: tableOf(one) },
    after: { snapshot: other, table: tableOf(other) }
  });
}

// What a key that differs answers when no leaf of it can be named: the one `shape` item, each
// side's key as it is printed (the earlier snapshot's first)
function shaped(before: string, after: string) {
  return { same: false, differences: [{ part: 'key', kind: 'shape', before, after }] };
}

// The list of one expression that is a constant, as `partexprs` stores it
const IS_ONE = parsed(`(${constant(1)})`);

describe('samePartitionKeyAcross', () => {
  test('tells two keys of the same strategy over the same column as one', () => {
    const key = keyOver('RANGE (a)', [1]);

    expect(told({ partitionKey: key }, { partitionKey: key })).toEqual({ same: true });
  });

  test('tells two strategies as two keys', () => {
    const range = keyOver('RANGE (a)', [1]);
    const list = keyOver('LIST (a)', [1], { strategy: 'list' });

    expect(told({ partitionKey: range }, { partitionKey: list })).toEqual(
      shaped('RANGE (a)', 'LIST (a)')
    );
  });

  test('tells two strategies as two keys by the keys, though their operator classes differ too', () => {
    // A range over `a` of one class, against a list over `a` of another: the strategy says more
    const range = keyOver('RANGE (a)', [1], { operatorClasses: [10] });
    const list = keyOver('LIST (a)', [1], { strategy: 'list', operatorClasses: [11] });

    expect(told({ partitionKey: range }, { partitionKey: list })).toEqual(
      shaped('RANGE (a)', 'LIST (a)')
    );
  });

  test('tells a key over one column and a key over two as two keys', () => {
    const one = keyOver('RANGE (a)', [1]);
    const two = keyOver('RANGE (a, b)', [1, 2]);

    expect(told({ partitionKey: one }, { partitionKey: two })).toEqual(
      shaped('RANGE (a)', 'RANGE (a, b)')
    );
  });

  test('tells a key over another column as another key', () => {
    // A key of one column, the one of the number given, as printed
    const over = (printed: string, attnum: number) => keyOver(printed, [attnum]);

    expect(
      told({ partitionKey: over('RANGE (a)', 1) }, { partitionKey: over('RANGE (b)', 2) })
    ).toEqual(shaped('RANGE (a)', 'RANGE (b)'));
  });

  test('tells the same column under another number as the same key', () => {
    // A column dropped before `b` in the later database moves it from the number 2 to the number 3
    const before = {
      columns: [column(1, 'a'), column(2, 'b')],
      partitionKey: keyOver('RANGE (b)', [2])
    };
    const after = {
      columns: [column(1, 'a'), column(3, 'b')],
      partitionKey: keyOver('RANGE (b)', [3])
    };

    expect(told(before, after)).toEqual({ same: true });
  });

  test('tells the columns of a key in another order as another key', () => {
    const ab = keyOver('RANGE (a, b)', [1, 2]);
    const ba = keyOver('RANGE (b, a)', [2, 1]);

    expect(told({ partitionKey: ab }, { partitionKey: ba })).toEqual(
      shaped('RANGE (a, b)', 'RANGE (b, a)')
    );
  });

  test('tells the slot of an expression as the same only at the same place', () => {
    const first = keyOver('RANGE ((a), b)', [0, 2], { expressions: READS_A });
    const second = keyOver('RANGE (b, (a))', [2, 0], { expressions: READS_A });

    expect(told({ partitionKey: first }, { partitionKey: second })).toEqual(
      shaped('RANGE ((a), b)', 'RANGE (b, (a))')
    );
  });

  test('tells an operator class by what it is named, never by its id', () => {
    // A key over `a` whose operator class is the one of the id given
    const named = (classId: number) => keyOver('RANGE (a)', [1], { operatorClasses: [classId] });

    // The ids 10 and 11 name two classes, which differ, as a difference of the key's own class
    // (the owner and the access method both share are left out); the id 10 on both sides names one
    expect(told({ partitionKey: named(10) }, { partitionKey: named(11) })).toEqual({
      same: false,
      differences: [{ part: 'key', kind: 'operator_class', before: 'int4_ops', after: 'text_ops' }]
    });
    expect(told({ partitionKey: named(10) }, { partitionKey: named(10) })).toEqual({ same: true });
  });

  test('tells one operator class under two ids as the same', () => {
    const one: Parts = { partitionKey: keyOver('RANGE (a)', [1], { operatorClasses: [10] }) };
    const other: Parts = {
      objects: [['operator-class', 77, 'int4_ops']],
      partitionKey: keyOver('RANGE (a)', [1], { operatorClasses: [77] })
    };

    expect(told(one, other)).toEqual({ same: true });
  });

  test('tells a collation by what it is named, and none as another than a named one', () => {
    // A key over `a` whose collation is the one of the id given (0 for none)
    const collated = (collation: number) => keyOver('RANGE (a)', [1], { collations: [collation] });

    expect(told({ partitionKey: collated(100) }, { partitionKey: collated(101) })).toEqual({
      same: false,
      differences: [
        { part: 'key', kind: 'collation', before: 'public."C"', after: 'public."POSIX"' }
      ]
    });
    expect(told({ partitionKey: collated(100) }, { partitionKey: collated(0) })).toEqual({
      same: false,
      differences: [{ part: 'key', kind: 'collation', before: 'public."C"', after: 'none' }]
    });
    expect(told({ partitionKey: collated(100) }, { partitionKey: collated(100) })).toEqual({
      same: true
    });
  });

  test('tells the expressions of a key by their trees', () => {
    // A key over one expression slot, whose expression is the stored text given
    const over = (expressions: typeof READS_A) => keyOver('RANGE ((x))', [0], { expressions });

    expect(told({ partitionKey: over(READS_A) }, { partitionKey: over(READS_A) })).toEqual({
      same: true
    });
    // A column against a constant: no leaf lines up, so the key is told by its shape
    expect(told({ partitionKey: over(READS_A) }, { partitionKey: over(IS_ONE) })).toEqual(
      shaped('RANGE ((x))', 'RANGE ((x))')
    );
  });

  test('is a problem for a snapshot that holds no key for the table, the earlier side said first', () => {
    const key = keyOver('RANGE (a)', [1]);
    const none = { partitionKey: key, trees: { partition: { bound: null, key: null } } };

    expect(told(none, none)).toMatchObject({
      problem: {
        kind: 'unreadable',
        side: 'before',
        part: 'partition key',
        name: null,
        table: { namespace: 'public', name: 't' },
        cause: 'the snapshot holds no entry for it'
      }
    });
    expect(told({ partitionKey: key }, none)).toMatchObject({
      problem: { side: 'after', part: 'partition key' }
    });
  });

  describe('reads only what it compares', () => {
    // A key over an expression whose tree cannot be read
    const unreadable = (printed: string, rest: Parameters<typeof keyOver>[2] = {}) =>
      keyOver(printed, [1, 0], {
        expressions: { problem: 'a node the table lacks' },
        ...rest
      });

    test('is a problem for an expression that cannot be read, once the cheaper parts are the same', () => {
      const key = unreadable('RANGE (a, (x))');

      expect(told({ partitionKey: key }, { partitionKey: key })).toMatchObject({
        problem: { side: 'before', part: 'partition key', cause: 'a node the table lacks' }
      });
    });

    test('is no problem when the strategy differs, whatever the expressions hold', () => {
      const range = unreadable('RANGE (a, (x))');
      const list = unreadable('LIST (a, (x))', { strategy: 'list' });

      expect(told({ partitionKey: range }, { partitionKey: list })).toEqual(
        shaped('RANGE (a, (x))', 'LIST (a, (x))')
      );
    });

    test('is no problem when the number of parts differs, whatever the expressions hold', () => {
      const two = unreadable('RANGE (a, (x))');
      const three = keyOver('RANGE (a, b, (x))', [1, 2, 0], {
        expressions: { problem: 'a node the table lacks' }
      });

      expect(told({ partitionKey: two }, { partitionKey: three })).toEqual(
        shaped('RANGE (a, (x))', 'RANGE (a, b, (x))')
      );
    });

    test('is no problem when a column differs by name, whatever the expressions hold', () => {
      const first = unreadable('RANGE (a, (x))');
      const second = keyOver('RANGE (b, (x))', [2, 0], {
        expressions: { problem: 'a node the table lacks' }
      });

      expect(told({ partitionKey: first }, { partitionKey: second })).toEqual(
        shaped('RANGE (a, (x))', 'RANGE (b, (x))')
      );
    });

    test('is no problem when an operator class differs, whatever the expressions hold', () => {
      const first = unreadable('RANGE (a, (x))');
      const second = unreadable('RANGE (a, (x))', { operatorClasses: [11, 10] });

      expect(told({ partitionKey: first }, { partitionKey: second })).toEqual({
        same: false,
        differences: [
          { part: 'key', kind: 'operator_class', before: 'int4_ops', after: 'text_ops' }
        ]
      });
    });

    test('is no problem when a collation differs, whatever the expressions hold', () => {
      const first = unreadable('RANGE (a, (x))');
      const second = unreadable('RANGE (a, (x))', { collations: [100, 0] });

      expect(told({ partitionKey: first }, { partitionKey: second })).toEqual({
        same: false,
        differences: [{ part: 'key', kind: 'collation', before: 'none', after: 'public."C"' }]
      });
    });

    test('is a problem for an operator class no name was read for, before the expressions are read', () => {
      const key = unreadable('RANGE (a, (x))', { operatorClasses: [99, 10] });

      expect(told({ partitionKey: key }, { partitionKey: key })).toMatchObject({
        problem: {
          side: 'before',
          part: 'partition key',
          cause: 'the operator-class (id 99) was not named when the snapshot was read'
        }
      });
    });

    test('is a problem for a collation no name was read for', () => {
      const key = keyOver('RANGE (a)', [1], { collations: [555] });

      expect(told({ partitionKey: key }, { partitionKey: key })).toMatchObject({
        problem: {
          side: 'before',
          cause: 'the collation (id 555) was not named when the snapshot was read'
        }
      });
    });

    test('is a problem for a key column no column has the number of', () => {
      const dropped = keyOver('RANGE (a)', [7]);
      const kept = keyOver('RANGE (a)', [1]);

      expect(told({ partitionKey: kept }, { partitionKey: dropped })).toMatchObject({
        problem: {
          side: 'after',
          part: 'partition key',
          cause: 'the column number 7 of public.t names no column (one that was dropped)'
        }
      });
    });
  });
});
