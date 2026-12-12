// What differs between two stored expressions that are not the same in two databases: the two
// normalized trees walked together, each leaf that differs said as a difference of the kind its
// field is (as of 2026-12-10)

import { isList, isRecord } from '../lib/node-tree/guards.ts';
import { sameNormalized } from '../lib/node-tree/normalize.ts';
import type { FieldKind, NodeFields, Normalized } from '../lib/node-tree/types.ts';
import { type ConstantReading, constantSides } from './constant-words.ts';
import { columnSides, type NamedCatalog, sideWords } from './difference-words.ts';
import type { Said } from './types.ts';

// What a walk answers: the differences it named, in order, or `undefined` when a part differs that
// no leaf can be named for
type Named = Said[] | undefined;

// What a walk reads the trees with: the table of nodes of the server's major, and how the bytes of
// a value are read (their order, the encoding of a text)
interface Reading {
  fields: NodeFields;
  values: ConstantReading;
}

// A normalized node's tag and its fields by name
interface NodeParts {
  tag: string;
  fields: { readonly [key: string]: Normalized };
}

// The catalogs of an id field whose difference is said; the other catalogs of a stored tree's
// fields (the operator families) have no words
const NAMED_CATALOGS = new Map<string, NamedCatalog>([
  ['function', 'function'],
  ['operator', 'operator'],
  ['type', 'type'],
  ['collation', 'collation']
]);

// A normalized node, `{ tag, fields }`: its tag and its fields by name, or undefined for any other
// value
function nodeOf(value: Normalized | undefined): NodeParts | undefined {
  if (!isRecord(value)) return undefined;
  const { tag, fields } = value;
  if (typeof tag !== 'string' || !isRecord(fields)) return undefined;
  return { tag, fields };
}

// The one difference two sides make, or none to name when a side cannot be said
function itemOf(said: Said | undefined): Named {
  return said === undefined ? undefined : [said];
}

/**
 * Drops the items that say what an earlier one says (as of 2026-12-11): one kind, one `before`
 * and one `after`, as when a tree holds one collation twice. The first of each stays, in order.
 *
 * @typeParam Item - What the items are: a difference, placed or not.
 * @param items - The differences a walk named.
 * @returns The same items without a repeat.
 */
export function distinct<Item extends Said>(items: readonly Item[]): Item[] {
  const seen = new Set<string>();
  return items.filter(({ kind, before, after }) => {
    const key = JSON.stringify([kind, before, after]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The catalog of an id field whose difference is said, or undefined for a field of another kind
// or a catalog nothing is said of
function catalogOf(kind: FieldKind): NamedCatalog | undefined {
  if (typeof kind !== 'object') return undefined;
  return NAMED_CATALOGS.get('id' in kind ? kind.id : kind.ids);
}

// A list of ids that differs: each position that differs, said by the catalog; lists of two lengths
// have no positions to compare
function listOfIds(catalog: NamedCatalog, before: Normalized, after: Normalized): Named {
  if (!isList(before) || !isList(after) || before.length !== after.length) return undefined;
  const items: Said[] = [];
  for (const [at, was] of before.entries()) {
    const is = after[at];
    if (is === undefined || sameNormalized(was, is)) continue;
    const said = sideWords(catalog, was, is);
    if (said === undefined) return undefined;
    items.push(said);
  }
  return items;
}

// One field that differs, by its kind
function leafOf(kind: FieldKind, before: Normalized, after: Normalized, reading: Reading): Named {
  // 1. A node, a list, or NULL: walked. A row's arguments are a list of children whose dropped
  // places are already left out, so two rows of one length line up place by place
  if (kind === 'child' || kind === 'row-arguments') return walk(before, after, reading);

  // 2. A column of the tree's relation, or a constant. A constant whose two sides read alike (two
  // types that hold one number) has nothing to say of its value: the type's own field says what
  // differs
  if (kind === 'column') return itemOf(columnSides(before, after));
  if (kind === 'datum') {
    const said = constantSides(before, after, reading.values);
    return said === 'alike' ? [] : itemOf(said);
  }

  // 3. An id, or a list of ids, of a catalog that is told
  const catalog = catalogOf(kind);
  if (catalog === undefined || typeof kind !== 'object') return undefined;
  return 'id' in kind
    ? itemOf(sideWords(catalog, before, after))
    : listOfIds(catalog, before, after);
}

// The fields of two nodes of one tag that differ, in the table's order, each said
function walkNode(before: NodeParts, after: NodeParts, reading: Reading): Named {
  const spec = reading.fields.get(before.tag);
  if (spec === undefined) return undefined;
  const items: Said[] = [];
  for (const [name, kind] of spec.fields) {
    if (kind === 'ignored') continue;
    const was = before.fields[name];
    const is = after.fields[name];
    if (was === undefined || is === undefined) return undefined;
    if (sameNormalized(was, is)) continue;
    // A plain field that differs (`AND` against `OR`) has no leaf to name
    const found = kind === 'plain' ? undefined : leafOf(kind, was, is, reading);
    if (found === undefined) return undefined;
    items.push(...found);
  }
  return items;
}

// Two values walked together: lists of one length item by item, nodes of one tag field by field,
// anything else cannot be told apart leaf by leaf
function walk(before: Normalized, after: Normalized, reading: Reading): Named {
  // 1. Equal values differ nowhere
  if (sameNormalized(before, after)) return [];

  // 2. Lists of one length, item by item
  if (isList(before) && isList(after)) {
    if (before.length !== after.length) return undefined;
    const items: Said[] = [];
    for (const [at, was] of before.entries()) {
      const is = after[at];
      if (is === undefined) return undefined;
      const found = walk(was, is, reading);
      if (found === undefined) return undefined;
      items.push(...found);
    }
    return items;
  }

  // 3. Nodes of one tag, field by field
  const was = nodeOf(before);
  const is = nodeOf(after);
  return was !== undefined && is !== undefined && was.tag === is.tag
    ? walkNode(was, is, reading)
    : undefined;
}

/**
 * Names what differs between two normalized trees that are not equal, walking both together in the
 * order of the table of nodes (as of 2026-12-10): one item for each leaf that differs, of the kind
 * its field is.
 *
 * | A field of the kind                       | Is said as                                       |
 * | ----------------------------------------- | ------------------------------------------------ |
 * | An id of a function                       | `calls`, or `uses` when both sides print alike   |
 * | An id of an operator                      | `operator`                                       |
 * | An id of a type                           | `type`                                           |
 * | An id of a collation                      | `collation`                                      |
 * | A column                                  | `column`                                         |
 * | A constant of a type that has words       | `constant`, or `relation`, `type`, `calls`, `operator` or `collation` for the object a `reg*` value names |
 *
 * A list of ids gives one item for each position that differs, and an item that says what an earlier
 * one says (one kind, one pair of sides) is left out. A constant whose two sides read
 * alike says nothing of its value (the type's own field says what differs).
 *
 * Nothing is named for a tree that cannot be told apart leaf by leaf: two nodes of another kind,
 * two lists of another length, a plain field that differs (`AND` against `OR`), an attribute of a
 * row, an id of a catalog nothing is said of, a constant that has no words, and a walk that finds
 * no leaf at all. The whole walk then answers `undefined`, never part of the differences: a part
 * named beside a part left out would show the first as the only one.
 *
 * @param before - The tree in the earlier database, as `normalizeAcross` made it.
 * @param after - The tree in the later database.
 * @param fields - The table of nodes of the server's major, which both trees were walked with.
 * @param values - How both servers' bytes of a value are read: whether a value held by reference
 * (a `numeric`) is written least significant byte first (`Snapshot.byteOrder`), and the encoding of
 * a text (`utf8` when both servers are `UTF8`, `Snapshot.server.encoding`); a constant has no words
 * otherwise.
 * @returns The differences, at least one, in the order they were met; `undefined` when the two
 * trees must be told by their whole definition.
 */
export function differencesOf(
  before: Normalized,
  after: Normalized,
  fields: NodeFields,
  values: ConstantReading
): Said[] | undefined {
  const items = walk(before, after, { fields, values });
  return items === undefined || items.length === 0 ? undefined : distinct(items);
}
