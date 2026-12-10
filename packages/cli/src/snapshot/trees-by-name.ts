// A table's stored trees found by the name of the column, constraint or index that holds them: how
// a comparison across two databases ties the trees of a table in one snapshot to those of the same
// table in another, by name and never by position or by id

import type { ColumnTrees, ConstraintTrees, IndexTrees, SnapshotTable } from './types.ts';

/** The trees of one table, each by the name of what holds it (as of 2026-12-10). */
export interface TreesByName {
  /** The trees of each column (`default`, `generated`), by the column's name. */
  columns: ReadonlyMap<string, ColumnTrees>;
  /** The trees and operator ids of each constraint, by the constraint's name. */
  constraints: ReadonlyMap<string, ConstraintTrees>;
  /** The trees and key ids of each index, by the index's name. */
  indexes: ReadonlyMap<string, IndexTrees>;
}

/**
 * Finds a table's trees by name, so a comparison asks for "the default of column `a`" or "the
 * check of constraint `ck`" in each of two snapshots and never matches by position. The partition's
 * bound and key stay where they are (`table.trees.partition`), as a table has one of each.
 *
 * @param table - A table of a snapshot.
 * @returns The trees of its columns, constraints and indexes, each by name; the names of a table
 * are each its own (a column, a constraint and an index may share one).
 */
export function treesByName(table: SnapshotTable): TreesByName {
  const { columns, constraints, indexes } = table.trees;
  return {
    columns: new Map(columns.map((trees) => [trees.name, trees])),
    constraints: new Map(constraints.map((trees) => [trees.name, trees])),
    indexes: new Map(indexes.map((trees) => [trees.name, trees]))
  };
}
