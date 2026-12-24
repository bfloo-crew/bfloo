// The identities of the ids a snapshot's stored trees, rows and constants hold: which of them to
// ask the database about, how its answer becomes an identity for each, and the read itself, so a
// comparison across two databases can say what an id names where the ids differ; and every id some
// trees hold, named or not, which the printed keys of an index and the printed check of a
// constraint refer to (`idsOfTrees`)

import { normalizeTree } from '../lib/node-tree/normalize.ts';
import type { KeyResult, NodeFields, NormalizeKeys } from '../lib/node-tree/types.ts';
import { IDENTITIES, type IdentityRow } from './catalog.ts';
import { IDENTITY_CATALOGS, MAX_IDENTITY_READS, REGISTERED_TYPES } from './constants.ts';
import { type DatumSource, decodeDatum } from './datums.ts';
import type {
  ByteOrder,
  CompositeAttribute,
  DomainBase,
  Identities,
  Identity,
  IdentityCatalog,
  IdentityOwner,
  IdentityResult,
  IdSets,
  NamedIdentity,
  SnapshotTable,
  StoredTree,
  TypeFacts,
  TypeKind
} from './types.ts';

// How deep a type's identity may follow its element or its range before it is called a loop; an
// array of an array of a multirange is three levels
const MAX_TYPE_DEPTH = 8;

// The kind of type each `typtype` letter stands for
const TYPE_KINDS = new Map<string, TypeKind>([
  ['b', 'base'],
  ['c', 'composite'],
  ['d', 'domain'],
  ['e', 'enum'],
  ['p', 'pseudo'],
  ['r', 'range'],
  ['m', 'multirange']
]);

// The alignment in bytes each `typalign` and `attalign` letter stands for
const ALIGNMENTS = new Map<string, number>([
  ['c', 1],
  ['s', 2],
  ['i', 4],
  ['d', 8]
]);

// What the identities of one id or one row need: the rows of each catalog by id, and the facts of
// each type
interface Naming {
  rows: Record<IdentityCatalog, Map<number, IdentityRow>>;
  types: Map<number, TypeFacts>;
}

// A value for each catalog, each made by `make` so no two share one
function perCatalog<Value>(make: () => Value): Record<IdentityCatalog, Value> {
  return {
    type: make(),
    function: make(),
    operator: make(),
    'operator-class': make(),
    'operator-family': make(),
    collation: make(),
    relation: make(),
    schema: make(),
    role: make(),
    'enum-label': make(),
    'text-search-configuration': make(),
    'text-search-dictionary': make()
  };
}

/**
 * Makes sets with no id in any catalog.
 *
 * @returns One empty set for each catalog.
 */
export function emptyIdSets(): IdSets {
  return perCatalog(() => new Set<number>());
}

/**
 * Makes identities that name nothing: what a snapshot has before its ids are read, and what a
 * snapshot made by hand in a test has.
 *
 * @returns No id named in any catalog, and no type known.
 */
export function emptyIdentities(): Identities {
  return { names: perCatalog(() => new Map<number, IdentityResult>()), types: new Map() };
}

/**
 * Makes what a constant is read with from the byte order and the identities a snapshot holds.
 *
 * @param byteOrder - The byte order the snapshot read.
 * @param identities - The identities the snapshot read.
 * @returns The source `decodeDatum` takes.
 */
export function sourceOf(byteOrder: ByteOrder, identities: Identities): DatumSource {
  return {
    byteOrder,
    type: (type) => identities.types.get(type),
    identity: (catalog, id) => identities.names[catalog].get(id)
  };
}

// The id a constant of a registered type holds, read before the type's facts are: such a type has an
// id of its own, the same in every database, and its value is a four-byte number in the machine
// word. The id is in the first four bytes on a little-endian server and the last four on a
// big-endian one; undefined for any other constant, a NULL one and a byte order not known
function registeredId(
  type: number,
  bytes: readonly number[],
  byteOrder: ByteOrder
): { catalog: IdentityCatalog; id: number } | undefined {
  const catalog = REGISTERED_TYPES.get(type);
  if (catalog === undefined || bytes.length !== 8 || byteOrder === 'unknown') {
    return undefined;
  }
  const four = byteOrder === 'big' ? bytes.slice(4) : bytes.slice(0, 4).toReversed();
  return { catalog, id: four.reduce((value, byte) => value * 256 + byte, 0) };
}

// What a walk does with each id it meets: `recordingKeys` hands it every one, the id 0 included
type Recorder = (catalog: IdentityCatalog, id: number) => void;

// The keys of a walk that hands every id it meets to `record`, and answers every key with nothing,
// so the walk goes through the whole tree. A constant is read as far as the types the identities
// know go, which names more ids as the types in it become known
function recordingKeys(
  byteOrder: ByteOrder,
  identities: Identities,
  record: Recorder
): NormalizeKeys {
  // 1. What a constant is read with: each type and id it meets recorded, and answered with what
  // the identities hold
  const source: DatumSource = {
    byteOrder,
    type: (type) => {
      record('type', type);
      return identities.types.get(type);
    },
    identity: (catalog, id) => {
      record(catalog, id);
      return identities.names[catalog].get(id);
    }
  };

  // 2. The five keys: four record what they are asked and answer with nothing, and the fifth, a
  // row's arguments, keeps every place without recording, as the row's type is the id field of its
  // node, which the `id` key records
  const nothing: KeyResult = { normalized: null };
  return {
    id: (catalog, oid) => {
      record(catalog, oid);
      return nothing;
    },
    column: () => nothing,
    datum: (datum) => {
      // The id of a registered object is read before its type is known, which spares a read
      const registered = registeredId(datum.type, datum.bytes, byteOrder);
      if (registered !== undefined) {
        record(registered.catalog, registered.id);
      }
      decodeDatum(datum, source);
      return nothing;
    },
    fieldNumber: (compositeType) => {
      record('type', compositeType);
      return nothing;
    },
    rowArguments: () => ({ all: true })
  };
}

// Every expression a table stores, whether it was read as a tree or not
function treesOf(table: SnapshotTable): StoredTree[] {
  const { columns, constraints, indexes, partition } = table.trees;
  const stored = [
    ...columns.flatMap((column) => [column.default, column.generated]),
    ...constraints.flatMap((constraint) => [
      constraint.check,
      constraint.backing?.expressions ?? null,
      constraint.backing?.predicate ?? null
    ]),
    ...indexes.flatMap((index) => [index.expressions, index.predicate]),
    partition.bound,
    partition.key?.expressions ?? null
  ];
  return stored.filter((tree) => tree !== null);
}

// Every id the rows of a table hold outside its trees, each with its catalog: the type and the
// collation of its columns (the collation 0 of a type with none names nothing and is left out
// with the rest), the operators of its constraints, the table a foreign key points at, and the
// operator classes and collations of the keys of its indexes, of the indexes behind its primary
// key, unique and exclusion constraints, and of its partition key
function rowIds(table: SnapshotTable): { catalog: IdentityCatalog; id: number }[] {
  const ids: { catalog: IdentityCatalog; id: number }[] = [];
  for (const column of table.columns) {
    ids.push(
      { catalog: 'type', id: column.typeOid },
      { catalog: 'collation', id: column.collationOid }
    );
  }
  for (const constraint of table.trees.constraints) {
    const operators = [
      ...constraint.primaryForeignEquality,
      ...constraint.primaryEquality,
      ...constraint.foreignEquality,
      ...constraint.exclusion
    ];
    ids.push(...operators.map((id) => ({ catalog: 'operator' as const, id })));
  }
  for (const constraint of table.constraints) {
    if (constraint.references !== null) {
      ids.push({ catalog: 'relation', id: constraint.references.tableOid });
    }
  }
  const keys: { operatorClasses: number[]; collations: number[] }[] = [...table.trees.indexes];
  for (const constraint of table.trees.constraints) {
    if (constraint.backing !== null) {
      keys.push(constraint.backing);
    }
  }
  if (table.trees.partition.key !== null) {
    keys.push(table.trees.partition.key);
  }
  for (const key of keys) {
    ids.push(...key.operatorClasses.map((id) => ({ catalog: 'operator-class' as const, id })));
    ids.push(...key.collations.map((id) => ({ catalog: 'collation' as const, id })));
  }
  return ids;
}

/**
 * Finds the ids a snapshot holds that its identities do not name yet (as of 2026-12-10): every id
 * a stored tree holds in a field of a catalog (`{ id }` and `{ ids }` of the table of nodes, and
 * the types that attribute numbers belong to), every id inside the constants of the trees as far
 * as the types known so far let them be read, and every id the rows keep: the operator classes
 * and collations of the keys of an index, of the index behind a primary key, unique or exclusion
 * constraint and of a partition key, the operators of a constraint, and the table a foreign key
 * points at. The id 0, which names nothing, is never listed.
 *
 * Reading it again once the answer is in finds the ids that answer made readable: a constant of
 * an array of `regclass` holds ids only the array's element type tells. A tree the table of nodes
 * does not know is skipped, as no field of it is read.
 *
 * @param tables - The snapshot's tables, with their trees.
 * @param fields - The table of nodes of the server's major; `undefined` for none, which leaves
 * only the ids of the rows.
 * @param byteOrder - The byte order the snapshot read.
 * @param identities - What is named so far.
 * @returns The ids still to ask the database about, by catalog.
 */
export function missingIds(
  tables: readonly SnapshotTable[],
  fields: NodeFields | undefined,
  byteOrder: ByteOrder,
  identities: Identities
): IdSets {
  // 1. What is recorded: an id the identities do not name yet, never the id 0, which names nothing.
  // A type they name is never asked again, whether or not its facts could be built: the same row
  // would answer the same
  const missing = emptyIdSets();
  const record: Recorder = (catalog, id) => {
    if (id !== 0 && !identities.names[catalog].has(id)) {
      missing[catalog].add(id);
    }
  };
  const keys = recordingKeys(byteOrder, identities, record);
  for (const table of tables) {
    // 2. The ids of the rows, which the tables hold apart from their trees
    for (const { catalog, id } of rowIds(table)) {
      record(catalog, id);
    }

    // 3. The ids of the trees, found by walking each with the recording keys
    for (const stored of treesOf(table)) {
      if ('tree' in stored && fields !== undefined) {
        normalizeTree(stored.tree, fields, keys);
      }
    }
  }
  return missing;
}

/**
 * Finds every id some stored trees hold, by catalog (as of 2026-12-11), whether or not the
 * identities name it: the same walk {@link missingIds} makes of a table's trees, every id in a
 * field of a catalog, every type an attribute number belongs to, and every id inside a constant as
 * far as the types the identities know let it be read. The id 0, which names nothing, is never
 * listed; a tree that could not be read, and every tree when there is no table of nodes, holds
 * none.
 *
 * @param trees - The trees to walk; `null` stands for an expression there is none of.
 * @param fields - The table of nodes of the server's major; `undefined` for none.
 * @param byteOrder - The byte order the snapshot read.
 * @param identities - The identities read so far, which a constant's types are read with.
 * @returns The ids the trees hold, by catalog.
 */
export function idsOfTrees(
  trees: readonly (StoredTree | null)[],
  fields: NodeFields | undefined,
  byteOrder: ByteOrder,
  identities: Identities
): IdSets {
  // 1. Every id but 0 recorded
  const found = emptyIdSets();
  const keys = recordingKeys(byteOrder, identities, (catalog, id) => {
    if (id !== 0) found[catalog].add(id);
  });

  // 2. Each tree that was read whole walked with the recording keys
  for (const stored of trees) {
    if (stored !== null && 'tree' in stored && fields !== undefined) {
      normalizeTree(stored.tree, fields, keys);
    }
  }
  return found;
}

// A number a row holds or null, as a number or null: pg may type a number as a string
function numberOrNull(value: number | null): number | null {
  return value === null ? null : Number(value);
}

// One attribute of a composite type as the query's JSON writes it, or undefined for an entry that
// is not
function attributeOf(entry: unknown): CompositeAttribute | undefined {
  // 1. An object with each field the query writes
  if (
    typeof entry !== 'object' ||
    entry === null ||
    !('number' in entry) ||
    !('name' in entry) ||
    !('type' in entry) ||
    !('dropped' in entry) ||
    !('length' in entry) ||
    !('alignment' in entry)
  ) {
    return undefined;
  }

  // 2. Each field of the kind it should be, the alignment's letter as its number of bytes
  const alignment =
    typeof entry.alignment === 'string' ? ALIGNMENTS.get(entry.alignment) : undefined;
  if (
    typeof entry.number !== 'number' ||
    typeof entry.name !== 'string' ||
    typeof entry.type !== 'number' ||
    typeof entry.dropped !== 'boolean' ||
    typeof entry.length !== 'number' ||
    alignment === undefined
  ) {
    return undefined;
  }
  return {
    number: entry.number,
    name: entry.name,
    type: entry.type,
    dropped: entry.dropped,
    length: entry.length,
    alignment
  };
}

// The attributes of a composite type a query's JSON holds: null for the JSON null of a type that is
// no composite, undefined for a value that is not what the query writes
function attributesOf(value: unknown): CompositeAttribute[] | null | undefined {
  // 1. Only a composite type has attributes
  if (value === null) {
    return null;
  }
  if (!Array.isArray(value)) {
    return undefined;
  }

  // 2. Each attribute, as the query writes it; one that is not is no attribute of a row PostgreSQL
  // writes
  const attributes: CompositeAttribute[] = [];
  for (const entry of value) {
    const attribute = attributeOf(entry);
    if (attribute === undefined) {
      return undefined;
    }
    attributes.push(attribute);
  }
  return attributes;
}

// What a constant of the type a row describes needs, or why the row is no type's
function typeFactsOf(row: IdentityRow): TypeFacts | { problem: string } {
  const kind = TYPE_KINDS.get(row.type_kind ?? '');
  const alignment = ALIGNMENTS.get(row.type_alignment ?? '');
  const attributes = attributesOf(row.type_attributes);
  if (
    kind === undefined ||
    alignment === undefined ||
    attributes === undefined ||
    row.type_length === null ||
    row.type_by_value === null
  ) {
    return { problem: `the row of the type ${row.oid} is not one PostgreSQL writes` };
  }
  return {
    kind,
    length: Number(row.type_length),
    byValue: row.type_by_value,
    alignment,
    element: numberOrNull(row.type_element),
    baseType: numberOrNull(row.type_base),
    subtype: numberOrNull(row.type_subtype),
    rangeType: numberOrNull(row.type_range),
    attributes
  };
}

// The owner of an object: the extension it is a member of, or else its schema
function ownerOf(row: IdentityRow): IdentityOwner | undefined {
  if (row.extension !== null) {
    return { extension: row.extension };
  }
  return row.namespace === null ? undefined : { schema: row.namespace };
}

// The identity of an object that has an owner and a name, with what tells it apart from another
// of that name
function named(
  kind: NamedIdentity['kind'],
  row: IdentityRow,
  args: readonly (Identity | null)[] | null
): IdentityResult {
  const owner = ownerOf(row);
  if (owner === undefined) {
    return { problem: `the ${kind} ${row.oid} has no schema` };
  }
  return {
    identity: { kind, owner, name: row.name, arguments: args, accessMethod: row.access_method }
  };
}

// The identity of a type: an array through its element, a multirange through its range, any other
// by its owner and its name; or why it has none. `depth` guards a loop no PostgreSQL makes
function typeIdentity(naming: Naming, id: number, depth: number): IdentityResult {
  // 1. The row of the type
  const row = naming.rows.type.get(id);
  if (row === undefined) {
    return { problem: `no type has the id ${id}` };
  }
  if (depth > MAX_TYPE_DEPTH) {
    return { problem: `the type ${id} is made of itself` };
  }
  const facts = naming.types.get(id);

  // 2. A row that says it is made of another type (an array or a multirange) but whose facts could
  // not be built is no row PostgreSQL writes, and is never named as a type of its own
  if (facts === undefined && (row.type_element !== null || row.type_kind === 'm')) {
    return { problem: `the row of the type ${id} is not one PostgreSQL writes` };
  }

  // 3. An array is named through its element, never through its own row
  const element = facts?.element ?? null;
  if (element !== null) {
    const of = typeIdentity(naming, element, depth + 1);
    return 'problem' in of ? of : { identity: { kind: 'array', of: of.identity } };
  }

  // 4. A multirange is named through its range
  const range = facts?.kind === 'multirange' ? facts.rangeType : null;
  if (range !== null) {
    const of = typeIdentity(naming, range, depth + 1);
    return 'problem' in of ? of : { identity: { kind: 'multirange', of: of.identity } };
  }

  // 5. Any other type by its owner, its name and its kind: an enum type and a domain of one name
  // are two types
  const owner = ownerOf(row);
  if (owner === undefined) {
    return { problem: `the type ${id} has no schema` };
  }
  if (facts === undefined) {
    return { problem: `the row of the type ${id} is not one PostgreSQL writes` };
  }

  // 6. A domain by the type it restricts too, with the modifier it gives it: a domain over
  // integer and one over bigint are two types
  const base = facts.kind === 'domain' ? domainBase(naming, id, row, facts, depth) : { base: null };
  if ('problem' in base) {
    return base;
  }
  return {
    identity: { kind: 'type', owner, name: row.name, typeKind: facts.kind, base: base.base }
  };
}

// The type a domain restricts and the modifier it gives it, or why the base has no identity
function domainBase(
  naming: Naming,
  id: number,
  row: IdentityRow,
  facts: TypeFacts,
  depth: number
): { base: DomainBase } | { problem: string } {
  if (facts.baseType === null || row.type_base_modifier === null) {
    return { problem: `the row of the domain ${id} is not one PostgreSQL writes` };
  }
  const type = typeIdentity(naming, facts.baseType, depth + 1);
  if ('problem' in type) {
    return type;
  }
  return { base: { type: type.identity, modifier: Number(row.type_base_modifier) } };
}

// The identities of a list of type ids in order, the id 0 standing for no type, or the first
// problem
function argumentsOf(
  naming: Naming,
  ids: readonly number[]
): { identities: (Identity | null)[] } | { problem: string } {
  const identities: (Identity | null)[] = [];
  for (const id of ids) {
    if (id === 0) {
      identities.push(null);
      continue;
    }
    const found = typeIdentity(naming, id, 0);
    if ('problem' in found) {
      return found;
    }
    identities.push(found.identity);
  }
  return { identities };
}

// The identity of an object with arguments: a function's or an operator's
function withArguments(
  naming: Naming,
  kind: 'function' | 'operator',
  row: IdentityRow
): IdentityResult {
  const args = argumentsOf(naming, (row.argument_types ?? []).map(Number));
  return 'problem' in args ? args : named(kind, row, args.identities);
}

// The identity of an enum label: its type's and its text
function labelIdentity(naming: Naming, row: IdentityRow): IdentityResult {
  const type = typeIdentity(naming, Number(row.argument_types?.[0] ?? 0), 0);
  return 'problem' in type
    ? type
    : { identity: { kind: 'enum-label', type: type.identity, label: row.name } };
}

// The identity of one row of the answer, by its catalog
function identityOfRow(naming: Naming, catalog: IdentityCatalog, row: IdentityRow): IdentityResult {
  switch (catalog) {
    case 'type':
      return typeIdentity(naming, Number(row.oid), 0);
    case 'function':
    case 'operator':
      return withArguments(naming, catalog, row);
    case 'enum-label':
      return labelIdentity(naming, row);
    case 'schema':
    case 'role':
      return { identity: { kind: catalog, name: row.name } };
    default:
      return named(catalog, row, null);
  }
}

// The catalog a row's word names, or undefined for a word that names none
function catalogOf(word: string): IdentityCatalog | undefined {
  return IDENTITY_CATALOGS.find((catalog) => catalog === word);
}

/**
 * Makes the identities of the rows `IDENTITIES` answered with (as of 2026-12-10), from the rows of
 * every read so far and every id asked. Pure, so hand-made rows hold it.
 *
 * An id is named as its catalog says: a type by its owner and name, an array through its element
 * and a multirange through its range, a function and an operator with the identities of their
 * argument types, an operator class and family with their access method, an enum label by its
 * type and text. The owner is the extension an object is a member of, or else its schema, so a
 * built-in object is in `pg_catalog`. An id asked about that no row has is a problem, never a
 * guess; so is a row that names a type no row has.
 *
 * @param rows - Every row the reads answered with, in any order.
 * @param asked - Every id the reads asked about, by catalog.
 * @returns What each id of a row or of `asked` was read as, and the facts of each type of a row.
 */
export function buildIdentities(rows: readonly IdentityRow[], asked: IdSets): Identities {
  // 1. The rows by catalog and id, and the facts of each type
  const naming: Naming = {
    rows: perCatalog(() => new Map<number, IdentityRow>()),
    types: new Map()
  };
  for (const row of rows) {
    const catalog = catalogOf(row.catalog);
    if (catalog !== undefined) {
      naming.rows[catalog].set(Number(row.oid), row);
    }
  }
  for (const [id, row] of naming.rows.type) {
    const facts = typeFactsOf(row);
    if (!('problem' in facts)) {
      naming.types.set(id, facts);
    }
  }

  // 2. An identity for each row, and a problem for each id asked about that no row has
  const names = perCatalog(() => new Map<number, IdentityResult>());
  for (const catalog of IDENTITY_CATALOGS) {
    for (const [id, row] of naming.rows[catalog]) {
      names[catalog].set(id, identityOfRow(naming, catalog, row));
    }
    for (const id of asked[catalog]) {
      if (!naming.rows[catalog].has(id)) {
        names[catalog].set(id, { problem: `no ${catalog} has the id ${id}` });
      }
    }
  }
  return { names, types: naming.types };
}

// How many ids the sets hold in all
function sizeOf(ids: IdSets): number {
  return IDENTITY_CATALOGS.reduce((total, catalog) => total + ids[catalog].size, 0);
}

// The identities with a problem added for each id of `unread`, which came to light after the last
// read and so was never asked about
function withUnread(identities: Identities, unread: IdSets): Identities {
  const names = perCatalog(() => new Map<number, IdentityResult>());
  for (const catalog of IDENTITY_CATALOGS) {
    for (const [id, result] of identities.names[catalog]) {
      names[catalog].set(id, result);
    }
    for (const id of unread[catalog]) {
      names[catalog].set(id, {
        problem: `not read: it came to light after the last of the ${MAX_IDENTITY_READS} reads a snapshot makes`
      });
    }
  }
  return { names, types: identities.types };
}

/**
 * What `readIdentities` asks of a connection (as of 2026-12-10): the one statement `IDENTITIES`,
 * with a list of ids for each catalog, answered with rows. A `pg` client is one.
 */
export interface IdentityClient {
  /**
   * Runs the statement of the identities.
   *
   * @param statement - `IDENTITIES`.
   * @param parameters - The ids to ask about, one list for each catalog, in the order of
   * `IDENTITY_CATALOGS`.
   * @returns The rows that name them.
   */
  query: (statement: string, parameters: number[][]) => Promise<{ rows: IdentityRow[] }>;
}

/**
 * Reads the identities of every id a snapshot's tables hold (as of 2026-12-10), in at most
 * `MAX_IDENTITY_READS` (3) statements of `IDENTITIES`: a snapshot makes 14 other statements (as
 * of 2026-12-24, the clones of the constraints and of the indexes read apart, and, as of
 * 2026-12-11, the names of what the printed keys refer to), so 15 in all, 16 when a constant holds
 * ids only its types' facts reveal (an array or a composite of registered objects) and 17 at most;
 * a snapshot read with the display print makes 3 more, so 18, 19 and 20.
 *
 * 1. The first statement is always sent, even when the tables hold no id (its lists are empty): it
 *    names the ids `missingIds` finds and every type they reach.
 * 2. A later statement is sent only when the answer so far brought more ids to light, until
 *    nothing is left (a fixpoint) or `MAX_IDENTITY_READS` statements were sent.
 * 3. An id that comes to light after the last statement is left with a problem
 *    (`not read: …`), which a comparison that needs it reports, never a guess.
 *
 * @param client - An open connection, in the read-only transaction of the snapshot.
 * @param tables - The snapshot's tables, with their trees.
 * @param fields - The table of nodes of the server's major; `undefined` for none.
 * @param byteOrder - The byte order the snapshot read.
 * @returns What every id the tables hold was read as.
 * @throws {unknown} What `pg` throws when the statement fails.
 */
export async function readIdentities(
  client: IdentityClient,
  tables: readonly SnapshotTable[],
  fields: NodeFields | undefined,
  byteOrder: ByteOrder
): Promise<Identities> {
  let identities = emptyIdentities();
  const rows: IdentityRow[] = [];
  const asked = emptyIdSets();
  for (let read = 0; read < MAX_IDENTITY_READS; read++) {
    // 1. What the answers so far leave unnamed; after the first statement, nothing left is the end
    const missing = missingIds(tables, fields, byteOrder, identities);
    if (read > 0 && sizeOf(missing) === 0) {
      return identities;
    }

    // 2. The database names them in one statement, which the next round reads with
    const answer = await client.query(
      IDENTITIES,
      IDENTITY_CATALOGS.map((catalog) => [...missing[catalog]])
    );
    rows.push(...answer.rows);
    for (const catalog of IDENTITY_CATALOGS) {
      for (const id of missing[catalog]) {
        asked[catalog].add(id);
      }
    }
    identities = buildIdentities(rows, asked);
  }

  // 3. No statement is left: what the last answer brought to light stays unnamed, as a problem
  return withUnread(identities, missingIds(tables, fields, byteOrder, identities));
}
