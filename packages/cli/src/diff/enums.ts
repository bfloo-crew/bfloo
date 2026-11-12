// The changes between the enum types of two snapshots: which are added, removed, renamed or moved,
// and which of a kept type's labels are added, renamed, removed or put in another order

import type { SnapshotEnum, SnapshotEnumLabel } from '../snapshot/types.ts';
import { byBytes } from './order.ts';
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
 * The changes between two snapshots' enum types, ordered by the type's schema and name (its later
 * name for a kept type, its earlier for a removed one, a removed one first on a tie), a type's own
 * change first, then its labels renamed, added, removed and reordered. A type added or removed
 * lists no label changes: its labels come with it. The diff puts these before the tables', as a
 * type is made before a column uses it.
 *
 * @param before - The earlier snapshot's enum types.
 * @param after - The later snapshot's enum types.
 * @param sameDatabase - Whether both were read from one database: types are then matched by oid and
 * labels by label oid, so a type renamed or moved and a label renamed are told from one dropped
 * and made again; otherwise types are matched by schema and name, labels by text, and nothing is
 * renamed or moved.
 * @returns The changes; none for identical types.
 */
export function diffEnums(
  before: SnapshotEnum[],
  after: SnapshotEnum[],
  sameDatabase: boolean
): Change[] {
  // 1. The earlier types by the key that identifies one across the two snapshots; a schema name
  // holds no NUL, so the joined key is unambiguous
  const keyOf = (type: SnapshotEnum) =>
    sameDatabase ? String(type.oid) : `${type.namespace}\u0000${type.name}`;
  const earlier = new Map(before.map((type) => [keyOf(type), type]));

  // 2. Each later type: added, or matched with its earlier self
  const groups: Group[] = [];
  const kept = new Set<string>();
  for (const type of after) {
    const old = earlier.get(keyOf(type));
    const at = { namespace: type.namespace, name: type.name, phase: 1 };
    // A type with no earlier self is added
    if (old === undefined) {
      const labels = textsOf(type.labels);
      const added: Change = { type: 'enum-added', enumType: nameOf(type), labels };
      groups.push({ ...at, changes: [added] });
      continue;
    }
    kept.add(keyOf(type));
    groups.push({ ...at, changes: keptChanges(old, type, sameDatabase) });
  }

  // 3. Each earlier type no later one matched is removed
  for (const type of before) {
    if (kept.has(keyOf(type))) continue;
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
