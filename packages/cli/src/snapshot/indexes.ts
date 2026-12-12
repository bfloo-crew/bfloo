// An index row of the catalog made into the snapshot's index and its trees: its numbers turned
// into numbers

import type { IndexRow } from './catalog.ts';
import { namesOf } from './column-names.ts';
import type { StoredExpression } from './trees.ts';
import type { IndexTrees, SnapshotIndex } from './types.ts';

/**
 * An index row as the snapshot holds it, its numbers converted explicitly as pg may type them.
 *
 * @param row - A row of the indexes query (`INDEXES`).
 * @param expressions - The key's expressions as `readExpression` read them; `null` for an index
 * over columns only.
 * @param predicate - The `WHERE` condition as `readExpression` read it; `null` for none.
 * @returns The index.
 * @throws {Error} When a list of names does not fit its numbers one for one (a bug: both come from
 * one catalog row).
 */
export function indexOf(
  row: IndexRow,
  expressions: StoredExpression | null,
  predicate: StoredExpression | null
): SnapshotIndex {
  // The key's and the INCLUDE columns' numbers, which their names of the same row must fit
  const columns = row.columns.map(Number);
  const includes = row.includes.map(Number);
  return {
    oid: Number(row.oid),
    name: row.name,
    definition: row.definition,
    method: row.method,
    unique: row.is_unique,
    columns,
    keyNames: namesOf(row.key_names, columns, `the key columns of index ${row.name}`),
    includes,
    includeNames: namesOf(row.include_names, includes, `the INCLUDE columns of index ${row.name}`),
    expressionsStored: expressions?.review ?? null,
    predicateStored: predicate?.review ?? null,
    nullsNotDistinct: row.nulls_not_distinct,
    valid: row.valid,
    options: row.options
  };
}

/**
 * An index row's trees and ids as the snapshot holds them for a comparison across two databases
 * (as of 2026-12-10): the expressions' and the condition's trees and the operator class,
 * collation, options and operator class options of each key column, converted explicitly as pg
 * may type them; and its keys and condition as printed, with no reference yet:
 * `readPrintedReferences` puts them in, once the trees of every table are read (as of 2026-12-11).
 *
 * @param row - A row of the indexes query (`INDEXES`).
 * @param expressions - The key's expressions as `readExpression` read them; `null` for an index
 * over columns only.
 * @param predicate - The `WHERE` condition as `readExpression` read it; `null` for none.
 * @returns The index's trees.
 */
export function indexTreesOf(
  row: IndexRow,
  expressions: StoredExpression | null,
  predicate: StoredExpression | null
): IndexTrees {
  return {
    name: row.name,
    expressions: expressions?.tree ?? null,
    predicate: predicate?.tree ?? null,
    operatorClasses: row.operator_classes.map(Number),
    collations: row.key_collations.map(Number),
    keyOptions: row.key_options.map(Number),
    classOptions: row.class_options,
    printed: { keys: row.printed_keys, predicate: row.printed_predicate, references: [] }
  };
}
