// The one rule that tells whether two partitioned tables of one name are split by the same key in
// two databases: PostgreSQL stores a key as an index stores its keys, so it is told by the index
// rule, each part by what it refers to (as of 2026-12-10)

import type { StoredPartitionKey } from '../snapshot/types.ts';
import { type KeyedIndex, sameKeysAcross } from './index-keys-across.ts';
import type { AcrossTables, Told } from './same-across.ts';
import { shapeAcross } from './shape-across.ts';

// A table's key as `sameKeysAcross` compares an index: the strategy for the method, the key's
// columns and what it stores for each, with no `INCLUDE` column, no option and no condition, which
// a key does not have; `undefined` where the snapshot holds no key for the table
function keyedOf(key: StoredPartitionKey | null): KeyedIndex | undefined {
  if (key === null) {
    return undefined;
  }
  return {
    method: key.strategy,
    columns: key.columns,
    includes: [],
    nullsNotDistinct: false,
    options: null,
    keys: {
      operatorClasses: key.operatorClasses,
      collations: key.collations,
      keyOptions: [],
      classOptions: [],
      expressions: key.expressions,
      predicate: null
    }
  };
}

/**
 * Whether a partitioned table is split by the same key in two databases (as of 2026-12-10), told
 * apart from the keys the two snapshots hold and only as far as the first difference, cheapest
 * first: the strategy (`RANGE`, `LIST`, `HASH`); the number of parts; each part's column by name,
 * the slot of an expression (0) being the same only at the same place; the operator classes and the
 * collations by identity, never by id; the expressions by their stored trees (`sameStoredAcross`),
 * so another id for one object is no difference, and one name for two objects is. What is not
 * compared is not read: a key whose strategy or column names differ is drift whatever its
 * expressions hold, never a problem. A side with no key, or one that cannot be read, is a problem,
 * never a guess; the earlier side's is said first. What differs is named as `sameKeysAcross` names
 * it, the strategy and the columns by the key's `shape`, its whole definition on each side (as of
 * 2026-12-10).
 *
 * @param tables - The partitioned table in each snapshot with its snapshot.
 * @returns Whether the key is the same, and what differs; or the problem of the side that could
 * not be read.
 */
export function samePartitionKeyAcross(tables: AcrossTables): Told {
  return sameKeysAcross(
    'partition key',
    null,
    {
      before: keyedOf(tables.before.table.trees.partition.key),
      after: keyedOf(tables.after.table.trees.partition.key)
    },
    tables,
    () => shapeAcross(tables, { part: 'key' })
  );
}
