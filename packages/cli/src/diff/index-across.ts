// The one rule that tells whether two indexes of one name mean the same in two databases: their
// uniqueness and storage options by value, and their keys, expressions and condition by what each
// database names what they refer to (as of 2026-12-10)

import type { TreesByName } from '../snapshot/trees-by-name.ts';
import type { IndexTrees, SnapshotIndex } from '../snapshot/types.ts';
import { type KeyedIndex, sameKeysAcross } from './index-keys-across.ts';
import { type AcrossTables, differsAs, type Told } from './same-across.ts';
import { shapeAcross } from './shape-across.ts';

// An index as `sameKeysAcross` compares it; `undefined` where the snapshot holds no entry of trees
// for it
function keyedOf(index: SnapshotIndex, trees: IndexTrees | undefined): KeyedIndex | undefined {
  if (trees === undefined) {
    return undefined;
  }
  return {
    method: index.method,
    columns: index.columns,
    includes: index.includes,
    nullsNotDistinct: index.nullsNotDistinct,
    options: index.options,
    keys: trees
  };
}

/**
 * Whether an index is the same in two databases, matched by its name (as of 2026-12-10). Told apart
 * from its own row and trees, and only as far as the first difference: whether it is unique, then
 * what `sameKeysAcross` tells: its access method and storage options (`WITH (...)`) as values, its
 * keys by column name, operator classes and collations by identity, key options and operator class
 * options as values, `NULLS NOT DISTINCT`, `INCLUDE` columns by name, and its expressions and
 * condition by their stored trees. Its validity is not compared here: a change lists it as a field
 * of its own. What is not compared is not read. A part a side cannot read is a problem, the earlier
 * side's said first, never a guess. What differs is named as `sameKeysAcross` names it, and
 * uniqueness, which it does not tell, by the index's `shape` (as of 2026-12-10).
 *
 * @param before - The index in the earlier snapshot.
 * @param after - The index in the later snapshot.
 * @param tables - The table in each snapshot with its snapshot.
 * @param trees - Each snapshot's trees of the table, by name (`treesByName`).
 * @param trees.before - The earlier table's.
 * @param trees.after - The later table's.
 * @returns Whether it is the same, and what differs; or the problem of the side that could not be
 * read.
 */
export function sameIndexAcross(
  before: SnapshotIndex,
  after: SnapshotIndex,
  tables: AcrossTables,
  trees: { before: TreesByName; after: TreesByName }
): Told {
  // 1. Whether it is unique, which `sameKeysAcross` does not tell
  const shape = () => shapeAcross(tables, { part: 'index', name: after.name });
  if (before.unique !== after.unique) {
    return differsAs(shape);
  }

  // 2. The keys, each side by the trees it holds for the index
  return sameKeysAcross(
    'index',
    after.name,
    {
      before: keyedOf(before, trees.before.indexes.get(before.name)),
      after: keyedOf(after, trees.after.indexes.get(after.name))
    },
    tables,
    shape
  );
}
