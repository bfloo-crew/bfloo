// Test only: one-table snapshots built by hand (with the parent of a partition, when a spec asks
// for one), with the names of their ids, the facts of their types and a stored tree for each part,
// for the specs of `sameAcross`, of the partition key and of the refusals of a comparison across
// two databases (same-across.unit.spec.ts, partition-key-across.unit.spec.ts,
// compare-refusal.unit.spec.ts), and a stored expression as a snapshot keeps it, for those of the
// columns one reads (stored-columns.unit.spec.ts, compare.unit.spec.ts)

import { parseNodeTree } from '../lib/node-tree/parse.ts';
import {
  nothingRead,
  treesOfColumns,
  treesOfConstraints,
  treesOfIndexes
} from '../snapshot/stored.fixtures.ts';
import { readExpression, treeReaderOf } from '../snapshot/trees.ts';
import type {
  Identity,
  IdentityCatalog,
  IdentityResult,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotTable,
  StoredPartitionKey,
  StoredTree,
  StoredTrees,
  TypeFacts
} from '../snapshot/types.ts';

/**
 * What names a type or a collation outside its database: the schema `public` and a name, a base
 * type for a type.
 */
export function named(kind: 'type' | 'collation', name: string): Identity {
  const owner = { schema: 'public' };
  return kind === 'type'
    ? { kind, owner, name, typeKind: 'base', base: null }
    : { kind, owner, name, arguments: null, accessMethod: null };
}

/**
 * What names an object of a catalog other than the types outside its database: the schema `public`
 * and a name. A kind of identity the catalog has no object of here (a schema, a type) is a bug of
 * the spec.
 */
export function namedObject(catalog: IdentityCatalog, name: string): Identity {
  const owner = { schema: 'public' };
  switch (catalog) {
    case 'function':
    case 'operator':
    case 'operator-class':
    case 'operator-family':
    case 'collation':
    case 'relation':
    case 'text-search-configuration':
    case 'text-search-dictionary':
      return { kind: catalog, owner, name, arguments: null, accessMethod: null };
    default:
      throw new Error(`a spec cannot name an object of the catalog '${catalog}'`);
  }
}

/** The facts of the type `integer`, which a constant of it is read with. */
export const INTEGER_FACTS: TypeFacts = {
  kind: 'base',
  length: 4,
  byValue: true,
  alignment: 4,
  element: null,
  baseType: null,
  subtype: null,
  rangeType: null,
  attributes: null
};

/**
 * The facts of a composite type with the attributes given, numbered from 1 in the order given, the
 * dropped ones keeping their place.
 *
 * @param attributes - Each attribute: its name, `true` when it was dropped, and its type's id (the
 * type `integer`, 23, unless given).
 * @returns The facts a row of the type is read with.
 */
export function compositeFacts(
  attributes: readonly (readonly [string, boolean?, number?])[]
): TypeFacts {
  return {
    ...INTEGER_FACTS,
    kind: 'composite',
    length: -1,
    byValue: false,
    alignment: 8,
    attributes: attributes.map(([name, dropped, type], at) => ({
      number: at + 1,
      name,
      type: dropped === true ? 0 : (type ?? 23),
      dropped: dropped === true,
      length: 4,
      alignment: 4
    }))
  };
}

/** A stored tree of the text given; throws, as a bug of the spec, when the text does not parse. */
export function parsed(text: string): StoredTree {
  const read = parseNodeTree(text);
  if ('problem' in read) throw new Error(read.problem);
  return read;
}

/**
 * A variable of the column number given, of the type given by its id (`integer` unless said), as
 * PostgreSQL 16 writes it.
 */
export function variable(attnum: number, type = 23): string {
  return (
    `{VAR :varno 1 :varattno ${attnum} :vartype ${type} :vartypmod -1 :varcollid 0 :varnullingrels (b) ` +
    `:varlevelsup 0 :varnosyn 1 :varattnosyn ${attnum} :location -1}`
  );
}

/**
 * A stored expression that calls a function on each column given, as a snapshot on PostgreSQL 16
 * keeps it for `bfloo review` (`readExpression`): what `expressionsStored` and `predicateStored`
 * hold.
 *
 * @param attnums - The numbers of the columns, in the order the calls read them.
 * @param type - The id of the columns' type; `integer` unless said.
 * @returns The stored form.
 */
export function storedReading(attnums: readonly number[], type = 23): string {
  // 1. A call for each column, as PostgreSQL writes the tree
  const calls = attnums.map(
    (attnum) =>
      `{FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false ` +
      `:funcformat 0 :funccollid 100 :inputcollid 100 :args (${variable(attnum, type)}) :location 5}`
  );

  // 2. The tree as the snapshot's reader writes it; one it cannot read is a bug of the spec
  const read = readExpression(`(${calls.join(' ')})`, treeReaderOf(16));
  if (read === null || 'problem' in read.tree) throw new Error('The tree could not be read.');
  return read.review;
}

/**
 * The stored text of the expressions of a partition key that reads the column `a` (the number 1),
 * as `partexprs` holds a list of one expression.
 */
export const READS_A: StoredTree = parsed(`(${variable(1)})`);

/**
 * A constant of the type given (`integer` unless said) and the value given, with the location
 * given, as PostgreSQL 16 writes it on a little-endian server.
 */
export function constant(value: number, location = -1, type = 23): string {
  return (
    `{CONST :consttype ${type} :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ` +
    `:constisnull false :location ${location} :constvalue 4 [ ${value} 0 0 0 0 0 0 0 ]}`
  );
}

/**
 * A NULL constant of the type given (`integer` unless said), as PostgreSQL 16 writes the
 * placeholder of a dropped attribute and a NULL written for a live one.
 */
export function nullConstant(type = 23): string {
  return (
    `{CONST :consttype ${type} :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ` +
    ':constisnull true :location -1 :constvalue <>}'
  );
}

/** A NULL constant of the type `integer`, which is `nullConstant()`. */
export const NULL_INTEGER = nullConstant();

/**
 * A typed row of the type given, holding the arguments given (each a node's text), as PostgreSQL 16
 * writes a `ROW(…)` cast to a named type.
 */
export function rowOf(type: number, args: readonly string[]): string {
  return (
    `{ROWEXPR :args ${args.length === 0 ? '<>' : `(${args.join(' ')})`} :row_typeid ${type} ` +
    ':row_format 1 :colnames <> :location -1}'
  );
}

/**
 * A column of the type `text` (the oid 25) and the collation 0, which holds no default and no
 * generation expression unless `rest` says.
 */
export function column(
  attnum: number,
  name: string,
  rest: Partial<SnapshotColumn> = {}
): SnapshotColumn {
  return {
    attnum,
    name,
    type: 'text',
    notNull: false,
    notNullValidated: true,
    default: null,
    identity: null,
    generated: null,
    generatedKind: null,
    collation: null,
    typeOver: null,
    typeOid: 25,
    typeModifier: -1,
    collationOid: 0,
    defaultStored: null,
    generatedStored: null,
    ...rest
  };
}

/** What a snapshot of one table is made of. */
export interface Parts {
  /** The table's columns; `a` and `b`, of the type `text`, unless given. */
  columns?: SnapshotColumn[];
  /** Its trees, laid over those of its columns. */
  trees?: Partial<StoredTrees>;
  /** The id and name of each type the snapshot names, besides `text`. */
  types?: [number, string][];
  /** The id and name of each collation it names. */
  collations?: [number, string][];
  /**
   * The id and name, in the schema `public`, of each object it names of a catalog (an operator
   * class, an operator, a function, a relation), besides the types and collations.
   */
  objects?: [IdentityCatalog, number, string][];
  /**
   * The table's constraints, whose trees follow them (`treesOfConstraints`) unless `trees` sets
   * them.
   */
  constraints?: SnapshotConstraint[];
  /** The table's indexes, whose trees follow them (`treesOfIndexes`) unless `trees` sets them. */
  indexes?: SnapshotIndex[];
  /** The id and facts of each type a constant of it can be read with. */
  facts?: [number, TypeFacts][];
  /** The id of each type that could not be named, and why. */
  problems?: [number, string][];
  /** The parent the table is a partition of, if any. */
  partitionOf?: SnapshotTable['partitionOf'];
  /** The key the table is partitioned by, which makes it a partitioned table; none unless given. */
  partitionKey?: PartitionKeyParts;
  /**
   * The key of the parent the table is a partition of, which adds that parent to the snapshot as a
   * partitioned table named `p` (the oid and name a spec's `partitionOf` gives it); none unless
   * given.
   */
  parentKey?: PartitionKeyParts;
  /** The byte order the server writes in; `little` unless given. */
  byteOrder?: Snapshot['byteOrder'];
  /** The server's major; 16 unless given. */
  major?: number;
  /** The server's encoding; `UTF8` unless given. */
  encoding?: string;
}

/** A partition key as a hand-made table holds it: as it is printed and as it is stored. */
export interface PartitionKeyParts {
  /** The key as `pg_get_partkeydef` prints it (`RANGE (a)`). */
  printed: string;
  /** The key as stored: strategy, columns, operator classes, collations, expressions. */
  stored: StoredPartitionKey;
}

/**
 * The key of a hand-made partitioned table over the columns given (as of 2026-12-10): a key with
 * the operator class 10 and no collation for each column, and no expressions, unless `stored` sets
 * other fields.
 *
 * @param printed - The key as it is printed.
 * @param columns - The attribute number of each key column, 0 for an expression.
 * @param stored - The fields of the stored key to set instead of the plain ones.
 * @returns The key, ready for `Parts.partitionKey`.
 */
export function keyOver(
  printed: string,
  columns: number[],
  stored: Partial<StoredPartitionKey> = {}
): PartitionKeyParts {
  return {
    printed,
    stored: {
      strategy: 'range',
      columns,
      operatorClasses: columns.map(() => 10),
      collations: columns.map(() => 0),
      expressions: null,
      ...stored
    }
  };
}

/**
 * A snapshot of the table `public.t`, the type `text` named and everything else as `parts` says;
 * with `parts.parentKey`, the partitioned table `public.p` of the oid 9 comes first, over the same
 * columns.
 */
export function snapshotOf(parts: Parts = {}): Snapshot {
  const columns = parts.columns ?? [column(1, 'a'), column(2, 'b')];
  const table: SnapshotTable = {
    oid: 1,
    namespace: 'public',
    name: 't',
    kind: parts.partitionKey === undefined ? 'table' : 'partitioned',
    partitionOf: parts.partitionOf ?? null,
    partitionKey: parts.partitionKey?.printed ?? null,
    columns,
    constraints: parts.constraints ?? [],
    indexes: parts.indexes ?? [],
    clonedConstraints: [],
    clonedIndexes: [],
    trees: {
      ...treesOfColumns(columns),
      constraints: treesOfConstraints(parts.constraints ?? []),
      indexes: treesOfIndexes(parts.indexes ?? []),
      ...(parts.partitionKey === undefined
        ? {}
        : { partition: { bound: null, key: parts.partitionKey.stored } }),
      ...parts.trees
    }
  };
  const parent: SnapshotTable[] =
    parts.parentKey === undefined
      ? []
      : [
          {
            ...table,
            oid: 9,
            name: 'p',
            kind: 'partitioned',
            partitionOf: null,
            partitionKey: parts.parentKey.printed,
            trees: {
              ...treesOfColumns(columns),
              partition: { bound: null, key: parts.parentKey.stored }
            }
          }
        ];
  const tables = [...parent, table];
  const types = new Map<number, IdentityResult>([
    [25, { identity: named('type', 'text') }],
    ...(parts.types ?? []).map(([oid, name]): [number, IdentityResult] => [
      oid,
      { identity: named('type', name) }
    ]),
    ...(parts.problems ?? []).map(([oid, problem]): [number, IdentityResult] => [oid, { problem }])
  ]);
  const collations = new Map<number, IdentityResult>(
    (parts.collations ?? []).map(([oid, name]) => [oid, { identity: named('collation', name) }])
  );
  // The base names the table a foreign key points at; the objects the parts name are added to it
  const base = nothingRead(tables);
  const names = { ...base.identities.names, type: types, collation: collations };
  for (const [catalog, oid, name] of parts.objects ?? []) {
    names[catalog] = new Map([...names[catalog], [oid, { identity: namedObject(catalog, name) }]]);
  }
  return {
    tables,
    enums: [],
    leftOut: [],
    schemas: [],
    references: [],
    ...base,
    byteOrder: parts.byteOrder ?? 'little',
    server: { major: parts.major ?? 16, version: '16.4', encoding: parts.encoding ?? 'UTF8' },
    identities: { names, types: new Map(parts.facts ?? []) }
  };
}

/** The one table of a snapshot a spec made; throws, as a bug of the spec, when it has none. */
export function tableOf(snapshot: Snapshot): SnapshotTable {
  const [found] = snapshot.tables;
  if (found === undefined) throw new Error('the snapshot holds no table');
  return found;
}
