// What an index's printed keys and condition, and a constraint's printed check and foreign key
// equality, refer to (as of 2026-12-12): the ids each index's trees and key collations hold and
// each constraint's check tree and equality operators hold, the one statement that names them all
// under the snapshot's pinned path, and the snapshot's tables with each one's references put in

import type { NodeFields } from '../lib/node-tree/types.ts';
import { PRINTED_REFERENCES, type PrintedReferenceRow } from './catalog.ts';
import { PRINTED_CATALOGS } from './constants.ts';
import { idsOfTrees } from './identities.ts';
import { byBytes } from './order.ts';
import type {
  ByteOrder,
  ConstraintTrees,
  Identities,
  IdSets,
  IndexKeys,
  PrintedCatalog,
  PrintedIds,
  PrintedKeys,
  PrintedReference,
  SnapshotTable
} from './types.ts';

// A set for each printed catalog, none holding an id
function noPrintedIds(): PrintedIds {
  return { function: new Set(), operator: new Set(), type: new Set(), collation: new Set() };
}

// The printed catalog a row's word names, or undefined for a word that names none
function printedCatalogOf(word: string): PrintedCatalog | undefined {
  return PRINTED_CATALOGS.find((catalog) => catalog === word);
}

// The ids of the four printed catalogs among those some trees hold, the rest left out
function printedIdsAmong(inTrees: IdSets): PrintedIds {
  const ids = noPrintedIds();
  for (const catalog of PRINTED_CATALOGS) {
    for (const id of inTrees[catalog]) {
      ids[catalog].add(id);
    }
  }
  return ids;
}

/**
 * Finds the ids an index's printed keys and condition refer to (as of 2026-12-11): every function,
 * operator, type and collation the stored trees of its expressions and its condition hold
 * (`idsOfTrees`), and the collation of each key column (`indcollation`), which no print shows but
 * a key is compared under. The id 0 is never listed; a tree that could not be read holds none.
 *
 * @param keys - The index's keys, an index's own or the one behind a constraint.
 * @param fields - The table of nodes of the server's major; `undefined` for none.
 * @param byteOrder - The byte order the snapshot read.
 * @param identities - The snapshot's identities, which a constant's types are read with.
 * @returns The ids, a set for each printed catalog.
 */
export function printedIdsOf(
  keys: IndexKeys,
  fields: NodeFields | undefined,
  byteOrder: ByteOrder,
  identities: Identities
): PrintedIds {
  // 1. The ids of the trees, those of the four printed catalogs kept
  const ids = printedIdsAmong(
    idsOfTrees([keys.expressions, keys.predicate], fields, byteOrder, identities)
  );

  // 2. The collation of each key column, but the 0 of a key whose type has none
  for (const collation of keys.collations) {
    if (collation !== 0) ids.collation.add(collation);
  }
  return ids;
}

/**
 * Finds the ids a constraint's printed check and foreign key equality refer to (as of
 * 2026-12-12): every function, operator, type and collation the stored tree of its check holds
 * (`idsOfTrees`), and the equality operators of a foreign key (`conpfeqop`). The id 0 is never
 * listed; a tree that could not be read holds none.
 *
 * @param trees - The constraint's trees.
 * @param fields - The table of nodes of the server's major; `undefined` for none.
 * @param byteOrder - The byte order the snapshot read.
 * @param identities - The snapshot's identities, which a constant's types are read with.
 * @returns The ids, a set for each printed catalog.
 */
export function printedIdsOfConstraint(
  trees: ConstraintTrees,
  fields: NodeFields | undefined,
  byteOrder: ByteOrder,
  identities: Identities
): PrintedIds {
  // 1. The ids of the check's tree, those of the four printed catalogs kept
  const ids = printedIdsAmong(idsOfTrees([trees.check], fields, byteOrder, identities));

  // 2. The operator of each key column of a foreign key
  for (const operator of trees.primaryForeignEquality) {
    if (operator !== 0) ids.operator.add(operator);
  }
  return ids;
}

/**
 * Makes what names the printed references of an index or a constraint from the rows
 * `PRINTED_REFERENCES` answered with (as of 2026-12-12), the rows looked up once for every index
 * and constraint. Pure, so hand-made rows hold it. The function it returns lists each id of an
 * index or a constraint once, ordered by catalog (function, operator, type, collation) and then by
 * `signature` in byte order, its candidates sorted in byte order. An id no row names is left out:
 * the snapshot's identities hold the problem for it, as they name every id the trees and the rows
 * hold.
 *
 * @param rows - The rows the statement answered with, of every index and constraint, in any order.
 * @returns What makes the references from the ids of an index (`printedIdsOf`) or a constraint
 * (`printedIdsOfConstraint`).
 */
export function printedReferencesFrom(
  rows: readonly PrintedReferenceRow[]
): (ids: PrintedIds) => PrintedReference[] {
  // 1. Each row as a reference, by catalog and id; a row of a catalog the statement does not
  // write is none
  const byId = new Map<PrintedCatalog, Map<number, PrintedReference>>(
    PRINTED_CATALOGS.map((catalog) => [catalog, new Map()])
  );
  for (const row of rows) {
    const catalog = printedCatalogOf(row.catalog);
    if (catalog === undefined) continue;
    byId.get(catalog)?.set(Number(row.oid), {
      catalog,
      schema: row.schema,
      name: row.name,
      signature: row.signature,
      candidates: row.candidates === null ? null : row.candidates.toSorted(byBytes)
    });
  }

  // 2. An index's ids that a row names, catalog by catalog, each ordered by its signature
  return (ids) =>
    PRINTED_CATALOGS.flatMap((catalog) => {
      const named = byId.get(catalog);
      return [...ids[catalog]]
        .flatMap((id) => named?.get(id) ?? [])
        .toSorted((a, b) => byBytes(a.signature, b.signature));
    });
}

// Every index a table keeps: its own indexes' keys, and those of the indexes behind its primary
// key, unique and exclusion constraints
function indexKeysOf(table: SnapshotTable): IndexKeys[] {
  const keys: IndexKeys[] = [...table.trees.indexes];
  for (const constraint of table.trees.constraints) {
    if (constraint.backing !== null) keys.push(constraint.backing);
  }
  return keys;
}

// A table with the printed references of each of its indexes and backing indexes put in, by what
// `referencesOf` makes of an index's keys, and those of each constraint's check and equality, by
// what `constraintReferencesOf` makes of its trees; nothing else of it changes
function withReferences(
  table: SnapshotTable,
  referencesOf: (keys: IndexKeys) => PrintedReference[],
  constraintReferencesOf: (trees: ConstraintTrees) => PrintedReference[]
): SnapshotTable {
  // An index's printed form with its references
  const printedOf = <Index extends IndexKeys & { printed: PrintedKeys }>(index: Index): Index => ({
    ...index,
    printed: { ...index.printed, references: referencesOf(index) }
  });
  return {
    ...table,
    trees: {
      ...table.trees,
      indexes: table.trees.indexes.map(printedOf),
      constraints: table.trees.constraints.map((constraint) => ({
        ...constraint,
        backing: constraint.backing === null ? null : printedOf(constraint.backing),
        printed: { ...constraint.printed, references: constraintReferencesOf(constraint) }
      }))
    }
  };
}

/**
 * What `readPrintedReferences` asks of a connection (as of 2026-12-11): the one statement
 * `PRINTED_REFERENCES`, with a list of ids for each printed catalog, answered with rows. A `pg`
 * client is one.
 */
export interface PrintedReferenceClient {
  /**
   * Runs the statement of the printed references.
   *
   * @param statement - `PRINTED_REFERENCES`.
   * @param parameters - The ids to name, one list for each catalog, in the order of
   * `PRINTED_CATALOGS`.
   * @returns The rows that name them.
   */
  query: (statement: string, parameters: number[][]) => Promise<{ rows: PrintedReferenceRow[] }>;
}

/**
 * Reads what the printed keys and condition of every index of a snapshot's tables refer to (as of
 * 2026-12-11), the indexes behind primary key, unique and exclusion constraints included, and what
 * the printed check and foreign key equality of every constraint refer to (as of 2026-12-12), in
 * one statement of `PRINTED_REFERENCES` however many tables there are. It is always sent, even when
 * nothing refers to anything (its lists are empty), so a snapshot always makes the same number of
 * statements. It must run under the snapshot's pinned path, as the prints were read: a type in a
 * signature is written by `format_type`, which follows the path.
 *
 * @param client - An open connection, in the read-only transaction of the snapshot, its
 * `search_path` the pinned one.
 * @param tables - The snapshot's tables, with their trees and printed keys.
 * @param fields - The table of nodes of the server's major; `undefined` for none.
 * @param byteOrder - The byte order the snapshot read.
 * @param identities - The snapshot's identities, which a constant's types are read with.
 * @returns The tables, each index's and constraint's printed references put in
 * (`printedReferencesFrom`).
 * @throws {unknown} What `pg` throws when the statement fails.
 */
export async function readPrintedReferences(
  client: PrintedReferenceClient,
  tables: readonly SnapshotTable[],
  fields: NodeFields | undefined,
  byteOrder: ByteOrder,
  identities: Identities
): Promise<SnapshotTable[]> {
  // 1. The ids of each index and of each constraint's check and equality, each walked once, and
  // all of them together
  const idsByIndex = new Map<IndexKeys, PrintedIds>();
  const idsByConstraint = new Map<ConstraintTrees, PrintedIds>();
  const every = noPrintedIds();
  // Adds the ids of one index or constraint to those of all
  const keep = (ids: PrintedIds): void => {
    for (const catalog of PRINTED_CATALOGS) {
      for (const id of ids[catalog]) every[catalog].add(id);
    }
  };
  for (const keys of tables.flatMap(indexKeysOf)) {
    const ids = printedIdsOf(keys, fields, byteOrder, identities);
    idsByIndex.set(keys, ids);
    keep(ids);
  }
  for (const trees of tables.flatMap((table) => table.trees.constraints)) {
    const ids = printedIdsOfConstraint(trees, fields, byteOrder, identities);
    idsByConstraint.set(trees, ids);
    keep(ids);
  }

  // 2. The database names them all in one statement
  const answer = await client.query(
    PRINTED_REFERENCES,
    PRINTED_CATALOGS.map((catalog) => [...every[catalog]])
  );

  // 3. Each index's and each constraint's references from its own ids
  const referencesOf = printedReferencesFrom(answer.rows);
  return tables.map((table) =>
    withReferences(
      table,
      (keys) => referencesOf(idsByIndex.get(keys) ?? noPrintedIds()),
      (trees) => referencesOf(idsByConstraint.get(trees) ?? noPrintedIds())
    )
  );
}
