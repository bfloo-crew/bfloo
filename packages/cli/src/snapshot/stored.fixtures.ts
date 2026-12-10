// Test only: what a snapshot made by hand holds of its stored trees, its byte order and its
// identities, as a snapshot that read none (the specs that build a snapshot or a table literal)

import { emptyIdentities } from './identities.ts';
import type {
  Identities,
  Identity,
  IdentityResult,
  Snapshot,
  SnapshotColumn,
  SnapshotTable,
  StoredTree,
  StoredTrees
} from './types.ts';

/** The trees of a table made by hand: no column, constraint or index has one, and it is no partition. */
export const NO_TREES: StoredTrees = {
  columns: [],
  constraints: [],
  indexes: [],
  partition: { bound: null, key: null }
};

/**
 * The stored tree a hand-made column holds for its default or generation expression (as of
 * 2026-12-10): one token of its stored text, so two columns hold the same tree exactly where they
 * hold the same text. A walk of it needs no node of the server's table.
 *
 * @param text - The stored text, or `null` for a column that has none.
 * @returns The tree, or `null` for none.
 */
export function treeOfText(text: string | null): StoredTree | null {
  return text === null ? null : { tree: { kind: 'token', text, quoted: true } };
}

/**
 * The trees of a hand-made table's columns (as of 2026-12-10): each column's default and generation
 * expression as the one token of its stored text (`treeOfText`), and no constraint, index or
 * partition tree.
 *
 * @param columns - The table's columns.
 * @returns The trees, with an entry for every column as a read snapshot holds.
 */
export function treesOfColumns(columns: readonly SnapshotColumn[]): StoredTrees {
  return {
    ...NO_TREES,
    columns: columns.map((column) => ({
      name: column.name,
      default: treeOfText(column.defaultStored),
      generated: treeOfText(column.generatedStored)
    }))
  };
}

// What names an object of a hand-made snapshot: a schema `public` and the printed text as its name
function namedAs(kind: 'type' | 'collation', name: string): IdentityResult {
  const owner = { schema: 'public' };
  const identity: Identity =
    kind === 'type'
      ? { kind, owner, name, typeKind: 'base', base: null }
      : { kind, owner, name, arguments: null, accessMethod: null };
  return { identity };
}

/**
 * The identities of the types and collations the columns of hand-made tables hold (as of
 * 2026-12-10): each id is named by the column's printed type or collation, so one printed text is
 * one object in every snapshot of a spec whatever its id there, and another text is another object.
 *
 * @param tables - The tables of the snapshot.
 * @returns The identities, with no other id named and no type known.
 */
export function identitiesOfTables(tables: readonly SnapshotTable[]): Identities {
  const types = new Map<number, IdentityResult>();
  const collations = new Map<number, IdentityResult>();
  for (const table of tables) {
    for (const column of table.columns) {
      types.set(column.typeOid, namedAs('type', column.type));
      if (column.collation !== null) {
        collations.set(column.collationOid, namedAs('collation', column.collation));
      }
    }
  }
  const nothing = emptyIdentities();
  return { ...nothing, names: { ...nothing.names, type: types, collation: collations } };
}

/**
 * The fields of a snapshot made by hand that no spec of its own reads: a little-endian PostgreSQL
 * 16.4 and the types and collations of its columns named (`identitiesOfTables`). A function, so no
 * two snapshots share the maps.
 *
 * @param tables - The tables of the snapshot, whose columns' types and collations are named; none
 * for a snapshot with no column.
 * @returns `byteOrder`, `identities` and `server`, to spread into a snapshot literal.
 */
export function nothingRead(
  tables: readonly SnapshotTable[] = []
): Pick<Snapshot, 'byteOrder' | 'identities' | 'server'> {
  return {
    byteOrder: 'little',
    identities: identitiesOfTables(tables),
    server: { major: 16, version: '16.4' }
  };
}
