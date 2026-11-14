// An index row of the catalog made into the snapshot's index: its numbers turned into numbers

import type { IndexRow } from './catalog.ts';
import type { SnapshotIndex } from './types.ts';

/**
 * An index row as the snapshot holds it, its numbers converted explicitly as pg may type them.
 *
 * @param row - A row of the indexes query (`INDEXES`).
 * @returns The index.
 */
export function indexOf(row: IndexRow): SnapshotIndex {
  return {
    oid: Number(row.oid),
    name: row.name,
    definition: row.definition,
    method: row.method,
    unique: row.is_unique,
    columns: row.columns.map(Number),
    includes: row.includes.map(Number),
    expressionsStored: row.expressions_stored,
    predicateStored: row.predicate_stored,
    nullsNotDistinct: row.nulls_not_distinct,
    valid: row.valid,
    options: row.options
  };
}
