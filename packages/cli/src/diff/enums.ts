// The changes between the enum types of two snapshots: which are added, removed, renamed or moved,
// and which of a kept type's labels are added, renamed, removed or put in another order

import { byBytes } from '../snapshot/order.ts';
import type { SnapshotEnum, SnapshotEnumLabel } from '../snapshot/types.ts';
import type { Change, EnumName } from './types.ts';

// One enum type's changes with the place they sort at: its schema, its name, and whether it was
// removed (0) or kept or added (1), as a removed type's name can be a kept type's new one
interface Group {
  namespace: string;
  name: string;
  phase: number;
  changes: Change[];
}

// An enum type's schema and name
function nameOf(type: SnapshotEnum): EnumName {
  return { namespace: type.namespace, name: type.name };
}

// The labels' texts, in their order
function textsOf(labels: SnapshotEnumLabel[]): string[] {
  return labels.map((label) => label.label);
}

// The changes of the labels of an enum type kept in both snapshots: labels renamed, then added,
// then removed (each in the order of the snapshot it is from), then the kept ones put in another
// order. A label is matched by oid in one database and by its text across two
function labelChanges(before: SnapshotEnum, after: SnapshotEnum, same: boolean): Change[] {
  const enumType = nameOf(after);
  const keyOf = (label: SnapshotEnumLabel) => (same ? label.oid : label.label);

  // 1. The labels of each side by key, to find a label's other self in one lookup
  const earlier = new Map(before.labels.map((label) => [keyOf(label), label]));
  const later = new Map(after.labels.map((label) => [keyOf(label), label]));

  // 2. Each later label: renamed or added; the text of the one before it says where an added
  // label stands
  const renamed: Change[] = [];
  const added: Change[] = [];
  after.labels.forEach((label, index) => {
    const old = earlier.get(keyOf(label));
    if (old === undefined) {
      const precededBy = after.labels[index - 1]?.label ?? null;
      added.push({ type: 'enum-label-added', enumType, label: label.label, index, precededBy });
    } else if (old.label !== label.label) {
      const change = { oid: label.oid, before: old.label, after: label.label };
      renamed.push({ type: 'enum-label-renamed', enumType, ...change });
    }
  });

  // 3. Each earlier label no later one matched is removed
  const removed: Change[] = [];
  before.labels.forEach((label, index) => {
    if (!later.has(keyOf(label))) {
      removed.push({ type: 'enum-label-removed', enumType, label: label.label, index });
    }
  });

  // 4. The labels in both, in the order each snapshot gives them: another order is a reorder, and
  // an added or removed label alone never makes one
  const keptBefore = before.labels.filter((label) => later.has(keyOf(label)));
  const keptAfter = after.labels.filter((label) => earlier.has(keyOf(label)));
  const keysAfter = keptAfter.map(keyOf);
  const reordered: Change[] = [];
  if (keptBefore.some((label, i) => keyOf(label) !== keysAfter[i])) {
    const labels = { before: textsOf(keptBefore), after: textsOf(keptAfter) };
    reordered.push({ type: 'enum-labels-reordered', enumType, labels });
  }

  return [...renamed, ...added, ...removed, ...reordered];
}

// The changes of an enum type kept in both snapshots: its name, then its labels
function keptChanges(before: SnapshotEnum, after: SnapshotEnum, same: boolean): Change[] {
  const changes: Change[] = [];

  // 1. A new schema is a move (a new name with it, if any); a new name alone is a rename
  if (before.namespace !== after.namespace) {
    changes.push({ type: 'enum-moved', before: nameOf(before), after: nameOf(after) });
  } else if (before.name !== after.name) {
    changes.push({ type: 'enum-renamed', before: nameOf(before), after: nameOf(after) });
  }

  // 2. Its labels
  return [...changes, ...labelChanges(before, after, same)];
}

/**
 * The enum types of one database made again under their name: an earlier type no later type has
 * the oid of, and a later type no earlier type has the oid of, in one schema with one name.
 * PostgreSQL cannot drop an enum label in place, so Prisma makes the type again with fewer labels,
 * moves the columns to it and renames it to the old name. A type renamed away while another takes
 * its name is not one of them: its oid is still in the later snapshot.
 *
 * @param before - The earlier snapshot's enum types.
 * @param after - The later snapshot's enum types.
 * @param sameDatabase - Whether both were read from one database; across two nothing is paired.
 * @returns The earlier type's oid to the later type's, and its array type's oid to the later's;
 * empty across two databases.
 */
export function pairMadeAgain(
  before: SnapshotEnum[],
  after: SnapshotEnum[],
  sameDatabase: boolean
): Map<number, number> {
  const pairs = new Map<number, number>();
  if (!sameDatabase) return pairs;

  // 1. The oids each side holds, to tell a type gone from one kept, and the later types that are
  // new by schema and name
  const earlierOids = new Set(before.map((type) => type.oid));
  const laterOids = new Set(after.map((type) => type.oid));
  const nameKey = (type: SnapshotEnum) => `${type.namespace}\u0000${type.name}`;
  const fresh = new Map(
    after.filter((type) => !earlierOids.has(type.oid)).map((type) => [nameKey(type), type])
  );

  // 2. Each earlier type that is gone and has a new later type of its name
  for (const type of before) {
    if (laterOids.has(type.oid)) continue;
    const later = fresh.get(nameKey(type));
    if (later === undefined) continue;
    pairs.set(type.oid, later.oid);
    pairs.set(type.arrayOid, later.arrayOid);
  }
  return pairs;
}

/**
 * The changes between two snapshots' enum types, ordered by the type's schema and name (its later
 * name for a kept type, its earlier for a removed one, a removed one first on a tie), a type's own
 * change first, then its labels renamed, added, removed and reordered. A type added or removed
 * lists no label changes: its labels come with it. A type made again under its name is a kept one.
 * The diff puts these before the tables', as a type is made before a column uses it.
 *
 * @param before - The earlier snapshot's enum types.
 * @param after - The later snapshot's enum types.
 * @param sameDatabase - Whether both were read from one database: types are then matched by oid and
 * labels by label oid, so a type renamed or moved and a label renamed are told from one dropped
 * and made again; otherwise types are matched by schema and name, labels by text, and nothing is
 * renamed or moved.
 * @param madeAgain - The types made again under their name, as `pairMadeAgain` gives them for the
 * same snapshots (empty across two databases). Such a pair is a kept type, not one removed and one
 * added, and as every label of the later is new, its labels are compared by their text.
 * @returns The changes; none for identical types.
 */
export function diffEnums(
  before: SnapshotEnum[],
  after: SnapshotEnum[],
  sameDatabase: boolean,
  madeAgain: Map<number, number>
): Change[] {
  // 1. The key that identifies a type across the two snapshots: its oid (an earlier type made
  // again has its later self's), or its schema and name; a schema name holds no NUL, so the joined
  // key is unambiguous
  const nameKey = (type: SnapshotEnum) => `${type.namespace}\u0000${type.name}`;
  const earlierKey = (type: SnapshotEnum) =>
    sameDatabase ? String(madeAgain.get(type.oid) ?? type.oid) : nameKey(type);
  const laterKey = (type: SnapshotEnum) => (sameDatabase ? String(type.oid) : nameKey(type));
  const earlier = new Map(before.map((type) => [earlierKey(type), type]));

  // 2. Each later type: added, or matched with its earlier self
  const groups: Group[] = [];
  const kept = new Set<string>();
  for (const type of after) {
    const old = earlier.get(laterKey(type));
    const at = { namespace: type.namespace, name: type.name, phase: 1 };
    // A type with no earlier self is added
    if (old === undefined) {
      const labels = textsOf(type.labels);
      const added: Change = { type: 'enum-added', enumType: nameOf(type), labels };
      groups.push({ ...at, changes: [added] });
      continue;
    }
    kept.add(laterKey(type));
    // The labels of a type made again carry new oids, so they are told by their text
    const byLabelOid = sameDatabase && !madeAgain.has(old.oid);
    groups.push({ ...at, changes: keptChanges(old, type, byLabelOid) });
  }

  // 3. Each earlier type no later one matched is removed
  for (const type of before) {
    if (kept.has(earlierKey(type))) continue;
    const removed: Change = {
      type: 'enum-removed',
      enumType: nameOf(type),
      labels: textsOf(type.labels)
    };
    groups.push({ namespace: type.namespace, name: type.name, phase: 0, changes: [removed] });
  }

  // 4. In schema, then name order, removed before kept on a tie
  groups.sort(
    (a, b) => byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name) || a.phase - b.phase
  );
  return groups.flatMap((group) => group.changes);
}
