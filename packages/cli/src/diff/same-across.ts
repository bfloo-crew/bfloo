// The one rule that tells whether two stored expressions mean the same in two databases: each tree
// walked with its own database's names for every id, column, constant and attribute number it
// holds, and its own type's live attributes for the places of a row's arguments, then the two
// compared as plain values (as of 2026-12-10)

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { normalizeTree, sameNormalized } from '../lib/node-tree/normalize.ts';
import type {
  Catalog,
  KeyProblem,
  KeyRefusal,
  KeyResult,
  Normalized,
  NormalizeKeys,
  RowArgumentsResult
} from '../lib/node-tree/types.ts';
import { ANONYMOUS_RECORD_TYPE } from '../snapshot/constants.ts';
import { decodeDatum } from '../snapshot/datums.ts';
import { sourceOf } from '../snapshot/identities.ts';
import { byBytes } from '../snapshot/order.ts';
import type { IdentityCatalog, Snapshot, SnapshotTable, StoredTree } from '../snapshot/types.ts';
import type { ConstantReading } from './constant-words.ts';
import { type NamedCatalog, sideWords } from './difference-words.ts';
import { differencesOf, distinct } from './differences-of.ts';
import type { AcrossProblem, Difference, Said, UnreadablePart } from './types.ts';

/** One table of one snapshot, which a stored tree belongs to (as of 2026-12-10). */
export interface AcrossTable {
  /** The snapshot the table is in: its identities, byte order and server. */
  snapshot: Snapshot;
  /** The table: its columns name the attribute numbers its trees hold. */
  table: SnapshotTable;
}

/** The two tables a comparison across two databases matched by name (as of 2026-12-10). */
export interface AcrossTables {
  /** The table in the earlier snapshot. */
  before: AcrossTable;
  /** The table in the later snapshot. */
  after: AcrossTable;
}

/** One stored tree of one table of one snapshot, as `sameAcross` is given it (as of 2026-12-10). */
export interface AcrossTree extends AcrossTable {
  /** The stored tree, or why it cannot be read. */
  tree: StoredTree;
}

/**
 * Makes the problem of a part of a table that one side could not read (as of 2026-12-10).
 *
 * @param side - The snapshot that holds the part.
 * @param part - What was being read.
 * @param table - The table that holds it; for a bound, the partition.
 * @param name - The name of what holds the part: a column's, a constraint's or an index's; `null`
 * for a partition's bound and a partition key.
 * @param cause - Why it cannot be read, as the walk or the read of the names said it.
 * @param refused - Why the walk refused a value on purpose (`KeyProblem.refused`); left out for
 * any other cause.
 * @returns The problem, as a comparison across two databases ends with it.
 */
export function unreadable(
  side: 'before' | 'after',
  part: UnreadablePart,
  table: SnapshotTable,
  name: string | null,
  cause: string,
  refused?: KeyRefusal
): { problem: AcrossProblem } {
  return {
    problem: {
      kind: 'unreadable',
      side,
      part,
      name,
      table: { namespace: table.namespace, name: table.name },
      cause,
      ...(refused === undefined ? {} : { refused })
    }
  };
}

/**
 * Whether a part of a table is the same in two databases, what differs when it is not, or why a
 * side could not be read (as of 2026-12-10): what the rules that compare a part answer. A rule
 * stops at the first part that differs and names that part alone.
 *
 * | Form                                 | When                                                    |
 * | ------------------------------------ | ------------------------------------------------------- |
 * | `{ same: true }`                     | The part is the same in both databases                  |
 * | `{ same: false, differences }`       | It differs, and `differences` (at least one) says what  |
 * | `{ problem }`                        | A side could not be read, which stops the run           |
 */
export type Told =
  | {
      /** The part is the same in both databases. */
      same: true;
    }
  | {
      /** The part differs. */
      same: false;
      /** What differs, at least one item, the earlier database's side as `before`. */
      differences: Difference[];
    }
  | {
      /** Why a side could not be read. */
      problem: AcrossProblem;
    };

/**
 * Makes the `shape` difference of the part a rule compares (`shapeAcross`), only when the part
 * differs: building it reads the printed definitions of both tables (as of 2026-12-11), which a
 * part that is the same never needs. Its `part` is the part every item the rule names is under.
 */
export type Shape = () => Difference;

// The items a walk named, each under the part the rule compares
function stamped(items: readonly Said[], shape: Shape): Difference[] {
  const { part } = shape();
  return items.map((item) => ({ part, ...item }));
}

/**
 * Tells a part that differs by its whole definition: what a rule answers for a part it cannot name
 * what differs in (a method, options, a number of parts).
 *
 * @param shape - The part's two definitions (`shapeAcross`), made here.
 * @returns `same: false` with the shape as its one difference.
 */
export function differsAs(shape: Shape): Told {
  return { same: false, differences: [shape()] };
}

/**
 * Says what an id stands for outside its database: the identity the snapshot read for it, as plain
 * data two databases can compare. The id 0 stands for nothing (no collation, no type) and is the
 * same everywhere. An id the snapshot has no identity for, or one it could not name, is a
 * problem, never the id itself: the same number names another object in another database.
 *
 * @param snapshot - The snapshot the id is in.
 * @param catalog - The catalog the id is from.
 * @param id - The id as the database stores it.
 * @returns The identity as a normalized value, or why there is none.
 */
export function identityAcross(
  snapshot: Snapshot,
  catalog: IdentityCatalog,
  id: number
): KeyResult {
  // 1. 0 names no object, in any catalog
  if (id === 0) {
    return { normalized: null };
  }

  // 2. What the snapshot read for the id: an identity, or the reason it has none
  const named = snapshot.identities.names[catalog].get(id);
  if (named === undefined) {
    return { problem: `the ${catalog} (id ${id}) was not named when the snapshot was read` };
  }
  return 'problem' in named ? { problem: named.problem } : { normalized: named.identity };
}

// The name of a column of the table the tree belongs to, by its attribute number. A whole row
// (0) is the table itself, which both databases name alike, and a system column (below 0) has the
// same number and meaning in every database; any other number that names no column is a column
// dropped, whose number the other database cannot share
function columnAcross(table: SnapshotTable, attnum: number): KeyResult {
  if (attnum === 0) {
    return { normalized: { wholeRow: true } };
  }
  if (attnum < 0) {
    return { normalized: { systemColumn: attnum } };
  }
  const column = table.columns.find((candidate) => candidate.attnum === attnum);
  if (column === undefined) {
    return {
      problem: `the column number ${attnum} of ${table.namespace}.${table.name} names no column (one that was dropped)`
    };
  }
  return { normalized: { column: column.name } };
}

// The name of an attribute of a composite type, by its number: the type must be one whose
// attributes the snapshot read (the anonymous `record` has none), and the attribute one that was
// not dropped
function attributeAcross(snapshot: Snapshot, type: number, number: number): KeyResult {
  const attributes = snapshot.identities.types.get(type)?.attributes;
  if (attributes === undefined || attributes === null) {
    return { problem: `the type (id ${type}) has no attributes to name` };
  }
  const attribute = attributes.find((candidate) => candidate.number === number);
  if (attribute === undefined || attribute.dropped) {
    return {
      problem: `the type (id ${type}) has no attribute number ${number}, or it was dropped`
    };
  }
  return { normalized: attribute.name };
}

// The places of a row's `count` arguments that mean something across two databases. A typed row
// holds an argument for each attribute of its type as the database stores it, the place of a
// dropped attribute too, and the two databases need not have dropped the same attributes:
// production may have dropped one that the replay never made. So only the places of live
// attributes are kept, and `live` gives the type of each live attribute, for the walk to fill the
// places a row stored before an attribute was added lacks. The anonymous `record` names no
// attributes: every argument stays. A type with no attributes read, or with fewer than the row holds
// arguments, is a problem, never a silent cut
function rowArgumentsAcross(snapshot: Snapshot, type: number, count: number): RowArgumentsResult {
  // 1. The anonymous record keeps every argument
  if (type === ANONYMOUS_RECORD_TYPE) {
    return { all: true };
  }

  // 2. The type's attributes, dropped ones included, in the order the row's places follow: a
  // type the snapshot has no facts for, or one that is no composite, has none to read
  const attributes = snapshot.identities.types.get(type)?.attributes;
  if (attributes === undefined || attributes === null) {
    return { problem: `the type (id ${type}) has no attributes to name` };
  }

  // 3. A row cannot hold more arguments than its type has places, the dropped ones counted
  if (count > attributes.length) {
    return {
      problem: `the type (id ${type}) has ${attributes.length} attributes, and the row holds ${count} arguments`
    };
  }

  // 4. A place stays where its attribute is live, and each live attribute gives its type
  return {
    keep: attributes.slice(0, count).map((attribute) => !attribute.dropped),
    live: attributes.filter((attribute) => !attribute.dropped).map((attribute) => attribute.type)
  };
}

/**
 * Whether two lists of ids name the same objects in two databases (as of 2026-12-10): each id by
 * its identity in its own snapshot (`identityAcross`), the two lists compared in order. Lists of
 * two lengths are two lists, and nothing is read of them (the part is told by its `shape`); an id
 * a side has no identity for is a problem, the earlier side's said first. Each position that
 * differs is one difference, of the catalog's kind (`operator-class` as `operator_class`), or the
 * `shape` when an id cannot be said.
 *
 * @param part - What is compared, for the problem's words.
 * @param name - The name of what holds the ids (a constraint's or an index's); `null` for a
 * partition key, which the table holds.
 * @param catalog - The catalog the ids are from.
 * @param ids - The ids in each snapshot, in the order the catalog keeps them.
 * @param ids.before - The ids in the earlier snapshot.
 * @param ids.after - The ids in the later snapshot.
 * @param tables - The table in each snapshot with its snapshot.
 * @param shape - The whole definition of what holds the ids, which tells two lists of two lengths,
 * and the part every item is under.
 * @returns Whether they are the same, and what differs; or the problem of the side that could not
 * be read.
 */
export function sameIdentitiesAcross(
  part: UnreadablePart,
  name: string | null,
  catalog: IdentityCatalog,
  ids: { before: readonly number[]; after: readonly number[] },
  tables: AcrossTables,
  shape: Shape
): Told {
  // 1. Two lengths are two lists
  if (ids.before.length !== ids.after.length) {
    return differsAs(shape);
  }

  // 2. Each side's list named, the earlier side first
  const named = (side: 'before' | 'after') => {
    const where = tables[side];
    const found: Normalized[] = [];
    for (const id of ids[side]) {
      const identity = identityAcross(where.snapshot, catalog, id);
      if ('problem' in identity) {
        return unreadable(side, part, where.table, name, identity.problem);
      }
      found.push(identity.normalized);
    }
    return { found };
  };
  const was = named('before');
  if ('problem' in was) return was;
  const is = named('after');
  if ('problem' in is) return is;

  // 3. The two lists compared as plain values, each position that differs said
  if (sameNormalized(was.found, is.found)) return { same: true };
  return { same: false, differences: positionsThatDiffer(catalog, was.found, is.found, shape) };
}

// The catalogs of an id whose difference is said, as `sideWords` names them
const SAID_CATALOGS = new Map<IdentityCatalog, NamedCatalog>([
  ['function', 'function'],
  ['operator', 'operator'],
  ['type', 'type'],
  ['collation', 'collation'],
  ['operator-class', 'operator-class'],
  ['relation', 'relation']
]);

// The positions of two lists of identities that differ, each one difference of its catalog's kind
// (one item where two positions say the same); the one `shape` when the catalog is none that is
// said or a position cannot be
function positionsThatDiffer(
  catalog: IdentityCatalog,
  before: readonly Normalized[],
  after: readonly Normalized[],
  shape: Shape
): Difference[] {
  const named = SAID_CATALOGS.get(catalog);
  if (named === undefined) return [shape()];
  const items: Said[] = [];
  for (const [at, was] of before.entries()) {
    const is = after[at];
    if (is === undefined || sameNormalized(was, is)) continue;
    const said = sideWords(named, was, is);
    if (said === undefined) return [shape()];
    items.push(said);
  }
  return items.length > 0 ? stamped(distinct(items), shape) : [shape()];
}

// The name of a column by its number, for a comparison of the columns a constraint or an index
// covers: the column's name; the empty text for 0, the slot of an expression, which no column
// name is; and, for a system column, a text that begins with a NUL, which no name does
function nameOfNumber(table: SnapshotTable, attnum: number): string | undefined {
  if (attnum === 0) {
    return '';
  }
  if (attnum < 0) {
    return `\u0000${attnum}`;
  }
  return table.columns.find((candidate) => candidate.attnum === attnum)?.name;
}

/**
 * Whether two lists of column numbers name the same columns in two databases (as of 2026-12-10):
 * each number by the name of the column it is in its own table, the two lists of names compared in
 * order or, for a check's, as sets (PostgreSQL keeps those sorted by number, which means nothing
 * across two databases). The number 0, the slot of an expression, is the same as another 0 at the
 * same place and as nothing else. Lists of two lengths are two lists, and nothing is read of them;
 * a number that names no column (a column dropped) is a problem, the earlier side's said first.
 * Columns that differ are told by the `shape` of what holds them.
 *
 * @param part - What is compared, for the problem's words.
 * @param name - The name of what holds the columns (a constraint's or an index's); `null` for a
 * partition key, which the table holds.
 * @param attnums - The column numbers in each snapshot.
 * @param attnums.before - The numbers in the earlier snapshot.
 * @param attnums.after - The numbers in the later snapshot.
 * @param tables - The table in each snapshot with its snapshot.
 * @param asSet - Whether the order of the columns means nothing.
 * @param shape - The whole definition of what holds the columns, made when they differ.
 * @returns Whether they are the same; or the problem of the side that could not be read.
 */
export function sameColumnNamesAcross(
  part: UnreadablePart,
  name: string | null,
  attnums: { before: readonly number[]; after: readonly number[] },
  tables: AcrossTables,
  asSet: boolean,
  shape: Shape
): Told {
  // 1. Two lengths are two lists
  if (attnums.before.length !== attnums.after.length) {
    return differsAs(shape);
  }

  // 2. Each side's numbers named, the earlier side first
  const named = (side: 'before' | 'after') => {
    const { table } = tables[side];
    const found: string[] = [];
    for (const attnum of attnums[side]) {
      const column = nameOfNumber(table, attnum);
      if (column === undefined) {
        const cause = `the column number ${attnum} of ${table.namespace}.${table.name} names no column (one that was dropped)`;
        return unreadable(side, part, table, name, cause);
      }
      found.push(column);
    }
    return { found: asSet ? found.toSorted(byBytes) : found };
  };
  const was = named('before');
  if ('problem' in was) return was;
  const is = named('after');
  if ('problem' in is) return is;

  // 3. The two lists compared
  return was.found.every((column, at) => column === is.found[at])
    ? { same: true }
    : differsAs(shape);
}

// What a walk of the table's trees in this snapshot asks the snapshot: each id its identity, each
// column its name, each constant its value with the ids in it named, each attribute its name, and
// each row which of its places are live attributes
function keysOf({ snapshot, table }: AcrossTable): NormalizeKeys {
  const source = sourceOf(snapshot.byteOrder, snapshot.identities);
  return {
    id: (catalog: Catalog, oid) => identityAcross(snapshot, catalog, oid),
    column: (attnum) => columnAcross(table, attnum),
    datum: (datum) => decodeDatum(datum, source),
    fieldNumber: (type, number) => attributeAcross(snapshot, type, number),
    rowArguments: (type, count) => rowArgumentsAcross(snapshot, type, count)
  };
}

/**
 * Walks one stored tree with the names of its own database (as of 2026-12-10), so what it holds
 * is what the database says it is, never an id or a column number. The walk is by the table of
 * nodes of the snapshot's server, and a problem of any key stops it.
 *
 * @param side - The tree with the table and the snapshot it belongs to.
 * @returns The normalized tree, or why it cannot be read: the tree's own problem, a server with no
 * table of nodes, or the first thing the walk could not name.
 */
export function normalizeAcross(side: AcrossTree): { normalized: Normalized } | KeyProblem {
  // 1. A tree the snapshot could not read at all
  if ('problem' in side.tree) {
    return { problem: side.tree.problem };
  }

  // 2. The table of nodes of the major the tree was stored by
  const fields = nodeFieldsOf(side.snapshot.server.major);
  if (fields === undefined) {
    return { problem: `there is no table of nodes for PostgreSQL ${side.snapshot.server.major}` };
  }

  // 3. The walk, with this database's names
  return normalizeTree(side.tree.tree, fields, keysOf(side));
}

/**
 * Whether two stored trees mean the same in two databases: each walked with its own database's
 * names (`normalizeAcross`), the two compared as plain values. A tree that cannot be read on
 * either side is a problem, never a guess in either direction; the earlier snapshot's is said
 * first.
 *
 * @param before - The tree in the earlier snapshot, with its table and its snapshot.
 * @param after - The tree in the later snapshot, with its table and its snapshot.
 * @returns `same: true` when they are one; `same: false` with the two walked trees when they are
 * not, which `differencesOf` tells apart; or the side that could not be read, and why.
 */
export function sameAcross(
  before: AcrossTree,
  after: AcrossTree
):
  | { same: true }
  | { same: false; before: Normalized; after: Normalized }
  | (KeyProblem & { side: 'before' | 'after' }) {
  // 1. Each side walked with its own names
  const was = normalizeAcross(before);
  if ('problem' in was) {
    return { ...was, side: 'before' };
  }
  const is = normalizeAcross(after);
  if ('problem' in is) {
    return { ...is, side: 'after' };
  }

  // 2. The two values compared
  return sameNormalized(was.normalized, is.normalized)
    ? { same: true }
    : { same: false, before: was.normalized, after: is.normalized };
}

// How the bytes of a constant are read when the two servers differ: the byte order they share, and
// the encoding of a text, UTF-8 only when both servers are in it (a byte of 128 or more is another
// character in another encoding)
function valuesAcross(tables: AcrossTables): ConstantReading {
  const { before, after } = tables;
  return {
    littleEndian: before.snapshot.byteOrder === 'little' && after.snapshot.byteOrder === 'little',
    text:
      before.snapshot.server.encoding === 'UTF8' && after.snapshot.server.encoding === 'UTF8'
        ? 'utf8'
        : 'ascii'
  };
}

/**
 * Whether a part of one table held as a stored tree is the same in two databases (as of
 * 2026-12-10): the one place that settles a tree a snapshot holds none of, a part one side has
 * and the other lacks, and the problem of a tree a side cannot read, named with the part, the
 * table and the side it is in. A comparison of a column's default, a partition's bound and what
 * later parts hold calls this and nothing else.
 *
 * - A side whose snapshot holds no entry for the part (`undefined`) is a problem: the snapshot
 *   holds one for every part that exists, even when it holds no tree in it.
 * - A part that is none on a side (`null`, a column with no default) is the same as none on the
 *   other and differs from any tree; nothing is read of the tree on the other side.
 * - Two trees are told by `sameAcross`; a side that cannot be read is a problem, never a guess.
 *
 * What differs is named by `differencesOf` when the two trees line up leaf by leaf, and is the
 * part's `shape` when they do not or when the part is none on one side.
 *
 * @param part - What is compared.
 * @param name - The name of what holds the part (a column's); `null` for a partition's bound and
 * a partition key.
 * @param trees - The part's tree in each snapshot: `undefined` for no entry, `null` for none.
 * @param trees.before - The tree in the earlier snapshot.
 * @param trees.after - The tree in the later snapshot.
 * @param tables - The table in each snapshot with its snapshot.
 * @param shape - The part's whole definition on each side (`shapeAcross`), made when the part
 * differs: it tells a part where no leaf can be named, and its `part` is the one every item is
 * under.
 * @returns Whether it is the same, and what differs; or the problem of the side that could not be
 * read.
 */
export function sameStoredAcross(
  part: UnreadablePart,
  name: string | null,
  trees: { before: StoredTree | null | undefined; after: StoredTree | null | undefined },
  tables: AcrossTables,
  shape: Shape
): Told {
  // 1. A snapshot that holds no entry for the part, the earlier one said first
  if (trees.before === undefined) {
    return unreadable(
      'before',
      part,
      tables.before.table,
      name,
      'the snapshot holds no entry for it'
    );
  }
  if (trees.after === undefined) {
    return unreadable(
      'after',
      part,
      tables.after.table,
      name,
      'the snapshot holds no entry for it'
    );
  }

  // 2. A part that is none on a side: the same only when it is none on both
  if (trees.before === null || trees.after === null) {
    return trees.before === trees.after ? { same: true } : differsAs(shape);
  }

  // 3. The two trees, a side's problem named with the part
  const compared = sameAcross(
    { ...tables.before, tree: trees.before },
    { ...tables.after, tree: trees.after }
  );
  if ('problem' in compared) {
    const where = compared.side === 'before' ? tables.before : tables.after;
    return unreadable(compared.side, part, where.table, name, compared.problem, compared.refused);
  }
  if (compared.same) return { same: true };

  // 4. What differs, leaf by leaf by the table of nodes of the server's major, or the part's shape
  // when the trees do not line up
  const fields = nodeFieldsOf(tables.before.snapshot.server.major);
  const named =
    fields === undefined
      ? undefined
      : differencesOf(compared.before, compared.after, fields, valuesAcross(tables));
  return { same: false, differences: named === undefined ? [shape()] : stamped(named, shape) };
}
