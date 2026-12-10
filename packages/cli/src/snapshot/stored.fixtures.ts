// Test only: what a snapshot made by hand holds of its stored trees, its byte order and its
// identities, as a snapshot that read none (the specs that build a snapshot or a table literal)

import { emptyIdentities } from './identities.ts';
import type { Snapshot, StoredTrees } from './types.ts';

/** The trees of a table made by hand: no column, constraint or index has one, and it is no partition. */
export const NO_TREES: StoredTrees = {
  columns: [],
  constraints: [],
  indexes: [],
  partition: { bound: null, key: null }
};

/**
 * The fields of a snapshot made by hand that no spec of its own reads: a little-endian server and
 * no id named. A function, so no two snapshots share the maps.
 *
 * @returns `byteOrder` and `identities`, to spread into a snapshot literal.
 */
export function nothingRead(): Pick<Snapshot, 'byteOrder' | 'identities'> {
  return { byteOrder: 'little', identities: emptyIdentities() };
}
