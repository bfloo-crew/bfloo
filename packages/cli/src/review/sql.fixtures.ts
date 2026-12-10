// Test only: the tables, columns, enum types and contexts the specs of the SQL writers build
// (`change-sql.unit.spec.ts`, `sql-script.unit.spec.ts`, `record.unit.spec.ts`), as the snapshots
// hold them, with the fields a test does not care about at their plain values (as of 2026-11-30)

import { NO_TREES, nothingRead } from '../snapshot/stored.fixtures.ts';
import type { Snapshot, SnapshotColumn, SnapshotEnum, SnapshotTable } from '../snapshot/types.ts';
import { column } from './review.fixtures.ts';
import type { SqlContext } from './types.ts';

/** Makes a column of the later snapshot: `column`'s, with the fields a test sets. */
export function columnOf(
  name: string,
  type = 'integer',
  parts: Partial<SnapshotColumn> = {}
): SnapshotColumn {
  return { ...column(name, type), ...parts };
}

/**
 * Makes a table of `public` with its oid, name and columns, numbered from 1 in the order given as
 * a table numbers them, and the parts a test sets.
 */
export function tableOf(
  oid: number,
  name: string,
  columns: SnapshotColumn[] = [],
  parts: Partial<SnapshotTable> = {}
): SnapshotTable {
  return {
    oid,
    namespace: 'public',
    name,
    kind: 'table',
    partitionOf: null,
    partitionKey: null,
    columns: columns.map((one, at) => ({ ...one, attnum: at + 1 })),
    constraints: [],
    indexes: [],
    clonedConstraints: [],
    clonedIndexes: [],
    portable: { columns: [], constraints: [], indexes: [] },
    trees: NO_TREES,
    ...parts
  };
}

/** Makes an enum type of `public` with its oid, name and labels in their order. */
export function enumOf(
  oid: number,
  name: string,
  labels: string[],
  parts: Partial<SnapshotEnum> = {}
): SnapshotEnum {
  return {
    oid,
    arrayOid: oid + 1000,
    namespace: 'public',
    name,
    labels: labels.map((label, at) => ({ oid: oid * 100 + at, label })),
    ...parts
  };
}

/** Makes a snapshot of the tables and enum types given. */
export function snapshotOf(tables: SnapshotTable[] = [], enums: SnapshotEnum[] = []): Snapshot {
  return { tables, enums, leftOut: [], schemas: [], references: [], ...nothingRead() };
}

/** Makes the context of a change that ends in the later snapshot, on PostgreSQL 18 unless said. */
export function contextOf(
  after: Snapshot = snapshotOf(),
  before: Snapshot = snapshotOf(),
  major = 18
): SqlContext {
  return { before, after, major };
}
