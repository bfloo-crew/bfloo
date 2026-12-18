// What `steadyParentOf` says of hand-made snapshots: a table is a partition that stays one only
// when both snapshots have it attached to the same parent with the same bounds, and `byTableName`
// sorts by schema then name

import { describe, expect, test } from 'bun:test';

import type { Snapshot, SnapshotTable } from '../snapshot/types.ts';
import { snapshotOf, tableOf } from './hand-snapshots.fixtures.ts';
import { byTableName, steadyParentOf } from './partition-parents.ts';

// The bound of a partition as PostgreSQL prints it
const BOUND = 'FOR VALUES IN (1)';

// A snapshot of the plain table `public.t` (oid 1), as the one every table below is made from
const BASE: SnapshotTable = tableOf(snapshotOf());

// A snapshot of the tables given, the rest as a hand-made snapshot has it
function snapshotWith(...tables: SnapshotTable[]): Snapshot {
  return { ...snapshotOf(), tables };
}

// A table `public.t` (oid 1) that is a partition of the parent given (default: `public.p`, oid 9),
// with the bound given
function partition(bound = BOUND, parent = { oid: 9, name: 'p' }): SnapshotTable {
  return {
    ...BASE,
    partitionOf: { oid: parent.oid, namespace: 'public', name: parent.name, bound }
  };
}

// The name `public.t`
const T = { namespace: 'public', name: 't' };

describe('steadyParentOf', () => {
  test('names the parent of a partition attached the same way on both sides', () => {
    const before = snapshotWith(partition());
    const after = snapshotWith(partition());

    expect(steadyParentOf(before, after, T)).toEqual({ namespace: 'public', name: 'p' });
  });

  test('names the parent by its later name when the parent was renamed', () => {
    const before = snapshotWith(partition());
    const after = snapshotWith(partition(BOUND, { oid: 9, name: 'q' }));

    expect(steadyParentOf(before, after, T)).toEqual({ namespace: 'public', name: 'q' });
  });

  test('names none for a partition attached in the change', () => {
    expect(steadyParentOf(snapshotWith(BASE), snapshotWith(partition()), T)).toBeUndefined();
  });

  test('names none for a partition detached in the change', () => {
    expect(steadyParentOf(snapshotWith(partition()), snapshotWith(BASE), T)).toBeUndefined();
  });

  test('names none for a partition given other bounds', () => {
    const before = snapshotWith(partition());
    const after = snapshotWith(partition('FOR VALUES IN (2)'));

    expect(steadyParentOf(before, after, T)).toBeUndefined();
  });

  test('names none for a partition moved to another parent', () => {
    const before = snapshotWith(partition());
    const after = snapshotWith(partition(BOUND, { oid: 10, name: 'p' }));

    expect(steadyParentOf(before, after, T)).toBeUndefined();
  });

  test('names none for a plain table or a table that inherits: neither has a `partitionOf`', () => {
    expect(steadyParentOf(snapshotWith(BASE), snapshotWith(BASE), T)).toBeUndefined();
  });

  test('names none for a table either snapshot lacks', () => {
    expect(steadyParentOf(snapshotWith(), snapshotWith(partition()), T)).toBeUndefined();
    expect(steadyParentOf(snapshotWith(partition()), snapshotWith(), T)).toBeUndefined();
  });
});

describe('byTableName', () => {
  test('sorts by schema, then by name, in byte order', () => {
    const names = [
      { namespace: 'public', name: 'b' },
      { namespace: 'audit', name: 'z' },
      { namespace: 'public', name: 'B' },
      { namespace: 'public', name: 'a' }
    ];

    expect(names.sort(byTableName).map((one) => `${one.namespace}.${one.name}`)).toEqual([
      'audit.z',
      'public.B',
      'public.a',
      'public.b'
    ]);
  });
});
