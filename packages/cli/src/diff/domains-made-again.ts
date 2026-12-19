// The domains of one database made again under their name: the column types whose id changed
// though the type is the same by everything the comparison reads, so a column moved to a domain
// dropped and made again, as a migration does to remove a label from the enum type under it, has
// not changed its type

import { sameNormalized } from '../lib/node-tree/normalize.ts';
import type { Identities, Snapshot } from '../snapshot/types.ts';

// An earlier and a later id of one column's type, `[before, after]`
type TypePair = readonly [number, number];

// Whether the types under two ids are the same, walked down a domain's base and an array's element
// together: the same id is the same type, and so is an enum type made again under its name
// (`enums`, `pairMadeAgain`); two domains or two arrays are the same when what they are made of is.
// Any other pair is not, as a composite's attributes and a range's subtype are not compared, and
// neither is a type a side has no facts for
function sameUnder(
  before: number,
  after: number,
  sides: { before: Identities; after: Identities },
  enums: ReadonlyMap<number, number>
): boolean {
  // 1. The same type, or an enum type made again
  if (before === after || enums.get(before) === after) return true;

  // 2. What each side is made of
  const was = sides.before.types.get(before);
  const is = sides.after.types.get(after);
  if (was === undefined || is === undefined || was.kind !== is.kind) return false;

  // 3. A domain by its base, an array by its element; nothing else is walked
  if (was.kind === 'domain' && was.baseType !== null && is.baseType !== null) {
    return sameUnder(was.baseType, is.baseType, sides, enums);
  }
  if (was.element !== null && is.element !== null) {
    return sameUnder(was.element, is.element, sides, enums);
  }
  return false;
}

// Whether an id's type is a domain, or an array of one
function isDomainOrArrayOfOne(identities: Identities, id: number): boolean {
  const facts = identities.types.get(id);
  if (facts === undefined) return false;
  if (facts.element !== null) return isDomainOrArrayOfOne(identities, facts.element);
  return facts.kind === 'domain';
}

/**
 * Pairs the types of columns that moved to a domain made again under its name, within one
 * database. A pair is made when the earlier and the later type:
 *
 * - are a domain, or an array of one;
 * - are named the same by the snapshots' identities (`Identities.names`), which name a domain by
 *   its schema, its name, and the type it restricts with the modifier it gives it, so a domain
 *   made again over another base or modifier is never paired;
 * - are made of the same types all the way down: each domain's base and each array's element is
 *   the same type, an enum type made again under its name, or a domain made again over those. A
 *   composite, a range or a multirange under it is never paired, as what it holds is not compared;
 * - are each named by one snapshot only: the earlier one is no longer used in the later snapshot,
 *   and the later one was not used in the earlier, so a domain renamed away that a column still
 *   uses is not taken for one made again.
 *
 * An id a side could not name pairs nothing: the change stays as it was read, never a guess.
 *
 * @param pairs - Each column's earlier and later type id, where they differ.
 * @param before - The earlier snapshot's identities.
 * @param after - The later snapshot's identities.
 * @param enums - The enum types made again under their name (`pairMadeAgain`), by the earlier
 * type's oid, and its array type's, to the later's.
 * @returns The earlier type's id to the later's, for each pair made.
 */
export function pairDomainsMadeAgain(
  pairs: readonly TypePair[],
  before: Identities,
  after: Identities,
  enums: ReadonlyMap<number, number>
): Map<number, number> {
  const paired = new Map<number, number>();
  for (const [was, is] of pairs) {
    // 1. A domain or an array of one, each id used on its own side only
    if (!isDomainOrArrayOfOne(before, was) || !isDomainOrArrayOfOne(after, is)) continue;
    if (after.names.type.has(was) || before.names.type.has(is)) continue;

    // 2. Named the same on both sides
    const named = { before: before.names.type.get(was), after: after.names.type.get(is) };
    if (named.before === undefined || 'problem' in named.before) continue;
    if (named.after === undefined || 'problem' in named.after) continue;
    if (!sameNormalized(named.before.identity, named.after.identity)) continue;

    // 3. Made of the same types all the way down
    if (sameUnder(was, is, { before, after }, enums)) paired.set(was, is);
  }
  return paired;
}

/**
 * The earlier and the later type id of every column of a table kept in both snapshots of one
 * database whose type id changed: tables matched by oid, columns by attnum, as the comparison
 * within one database matches them.
 *
 * @param before - The earlier snapshot.
 * @param after - The later snapshot.
 * @returns Each such column's `[earlier, later]` type ids, in the later snapshot's order.
 */
export function retypedIds(before: Snapshot, after: Snapshot): TypePair[] {
  const earlier = new Map(before.tables.map((table) => [table.oid, table]));
  const pairs: TypePair[] = [];
  for (const table of after.tables) {
    // A kept table's earlier column types by attnum
    const old = earlier.get(table.oid);
    if (old === undefined) continue;
    const was = new Map(old.columns.map((column) => [column.attnum, column.typeOid]));

    // Each kept column whose type id is another now
    for (const column of table.columns) {
      const type = was.get(column.attnum);
      if (type !== undefined && type !== column.typeOid) pairs.push([type, column.typeOid]);
    }
  }
  return pairs;
}
