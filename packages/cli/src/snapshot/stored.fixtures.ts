// Test only: what a snapshot made by hand holds of its stored trees, its byte order and its
// identities, as a snapshot that read none (the specs that build a snapshot or a table literal);
// and, for the specs that walk real trees for their ids (`identities.unit.spec.ts`,
// `printed-references.unit.spec.ts`), a tree read from PostgreSQL 16's text and the ids listed

import { emptyIdentities } from './identities.ts';
import { readExpression, treeReaderOf } from './trees.ts';
import type {
  BackingIndexTrees,
  ConstraintTrees,
  Identities,
  Identity,
  IdentityResult,
  IndexTrees,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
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
 * A `regclass` constant naming the relation 1259, `pg_class`, as PostgreSQL 16 stores it on a
 * little-endian server: an id of a catalog no identity read or print refers to (as of 2026-12-11).
 */
export const REGCLASS_PG_CLASS =
  '{CONST :consttype 2205 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false :location -1 :constvalue 4 [ -21 4 0 0 0 0 0 0 ]}';

/**
 * The tree a snapshot reads from a text PostgreSQL 16 stores, for the specs that walk real trees
 * (as of 2026-12-11).
 *
 * @param text - The stored text, written for PostgreSQL 16's table of nodes.
 * @returns The tree.
 * @throws {Error} When the text reads as no expression, which fails the test.
 */
export function storedTreeOf(text: string): StoredTree {
  const read = readExpression(text, treeReaderOf(16));
  if (read === null) throw new Error('the expression is none');
  return read.tree;
}

/**
 * Sets of ids by catalog as plain arrays sorted by number, the catalogs with none left out, so a
 * spec compares them with `toEqual` (as of 2026-12-11).
 *
 * @param sets - A set of ids for each catalog.
 * @returns A sorted array for each catalog that holds an id.
 */
export function listedIds(
  sets: Readonly<Record<string, ReadonlySet<number>>>
): Record<string, number[]> {
  return Object.fromEntries(
    Object.entries(sets)
      .filter(([, ids]) => ids.size > 0)
      .map(([catalog, ids]) => [catalog, [...ids].toSorted((left, right) => left - right)])
  );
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

/**
 * The index behind a hand-made primary key, unique or exclusion constraint (as of 2026-12-10): a
 * btree with no option, expression or condition, and no key column's operator class or collation
 * named, so two constraints that differ in nothing else hold the same one; nothing printed and
 * nothing referred to (as of 2026-12-11).
 */
export const PLAIN_BACKING: BackingIndexTrees = {
  method: 'btree',
  includes: [],
  nullsNotDistinct: false,
  operatorClasses: [],
  collations: [],
  keyOptions: [],
  classOptions: [],
  options: null,
  expressions: null,
  predicate: null,
  printed: { keys: [], predicate: null, references: [] }
};

/**
 * The trees of a hand-made table's constraints (as of 2026-12-10), as a read snapshot holds an
 * entry for each: over no period, a check's stored text as its one token, the referenced columns
 * of a foreign key all named `id`, the plain index behind a primary key, unique or exclusion
 * constraint (`PLAIN_BACKING`), no operator, and no printed check, equality or reference (as of
 * 2026-12-12).
 *
 * @param constraints - The table's constraints.
 * @returns One entry for each, in order.
 */
export function treesOfConstraints(constraints: readonly SnapshotConstraint[]): ConstraintTrees[] {
  return constraints.map((constraint) => ({
    name: constraint.name,
    period: false,
    check: treeOfText(constraint.checkStored),
    referencedColumns: (constraint.references?.columns ?? []).map(() => 'id'),
    backing:
      constraint.kind === 'foreign-key' || constraint.kind === 'check' ? null : PLAIN_BACKING,
    primaryForeignEquality: [],
    primaryEquality: [],
    foreignEquality: [],
    exclusion: [],
    printed: { check: null, equality: [], references: [] }
  }));
}

/**
 * The trees of a hand-made table's indexes (as of 2026-12-10), as a read snapshot holds an entry
 * for each: the stored text of the expressions and the condition as one token each, and for each
 * key column the operator class 0, the collation 0, no key option and no operator class option;
 * and a printed key of `null` for each key column, no printed condition and no reference (as of
 * 2026-12-11).
 *
 * @param indexes - The table's indexes.
 * @returns One entry for each, in order.
 */
export function treesOfIndexes(indexes: readonly SnapshotIndex[]): IndexTrees[] {
  return indexes.map((index) => ({
    name: index.name,
    expressions: treeOfText(index.expressionsStored),
    predicate: treeOfText(index.predicateStored),
    operatorClasses: index.columns.map(() => 0),
    collations: index.columns.map(() => 0),
    keyOptions: index.columns.map(() => 0),
    classOptions: index.columns.map(() => []),
    printed: { keys: index.columns.map(() => null), predicate: null, references: [] }
  }));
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

// What names a collation a hand-made column follows from its type, which prints none: the schema
// `pg_catalog` and the name PostgreSQL gives the id (100 is the default one, 950 `C`), as the
// snapshot reads them
function namedFollowed(oid: number): IdentityResult {
  const name = oid === 100 ? 'default' : oid === 950 ? 'C' : `collation_${oid}`;
  return {
    identity: {
      kind: 'collation',
      owner: { schema: 'pg_catalog' },
      name,
      arguments: null,
      accessMethod: null
    }
  };
}

// What names the table a hand-made foreign key points at: its schema and its name
function namedRelation(namespace: string, name: string): IdentityResult {
  return {
    identity: {
      kind: 'relation',
      owner: { schema: namespace },
      name,
      arguments: null,
      accessMethod: null
    }
  };
}

/**
 * The identities of the types and collations the columns of hand-made tables hold (as of
 * 2026-12-10): each id is named by the column's printed type or collation, so one printed text is
 * one object in every snapshot of a spec whatever its id there, and another text is another object.
 * A collation a column follows from its type (printed as none) is named by its id: 100 is the
 * default, 950 is `C`.
 *
 * The table a foreign key points at is named too, by the schema and name its reference holds.
 *
 * @param tables - The tables of the snapshot.
 * @returns The identities, with no other id named and no type known.
 */
export function identitiesOfTables(tables: readonly SnapshotTable[]): Identities {
  const types = new Map<number, IdentityResult>();
  const collations = new Map<number, IdentityResult>();
  const relations = new Map<number, IdentityResult>();
  for (const table of tables) {
    for (const column of table.columns) {
      types.set(column.typeOid, namedAs('type', column.type));
      // A column that prints a collation is named by it; one that follows its type's, by the id
      if (column.collation !== null) {
        collations.set(column.collationOid, namedAs('collation', column.collation));
      } else if (column.collationOid !== 0 && !collations.has(column.collationOid)) {
        collations.set(column.collationOid, namedFollowed(column.collationOid));
      }
    }
    for (const { references } of table.constraints) {
      if (references !== null) {
        relations.set(references.tableOid, namedRelation(references.namespace, references.name));
      }
    }
  }
  const nothing = emptyIdentities();
  return {
    ...nothing,
    names: { ...nothing.names, type: types, collation: collations, relation: relations }
  };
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
    server: { major: 16, version: '16.4', encoding: 'UTF8' }
  };
}
