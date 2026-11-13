// The changes between the constraints of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import type { SnapshotConstraint } from '../snapshot/types.ts';
import { sameNumbers, sameNumberSet } from './numbers.ts';
import { byBytes } from './order.ts';
import type { Change, ConstraintField, TableName } from './types.ts';

// A change with the name it sorts at: the constraint's later name, or its earlier one if removed
interface Placed {
  name: string;
  change: Change;
}

// The fields of a foreign key's reference that differ between its two snapshots, as PostgreSQL
// stores them; none for constraints that are not foreign keys
function referenceFieldsChanged(
  before: SnapshotConstraint,
  after: SnapshotConstraint
): ConstraintField[] {
  const old = before.references;
  const now = after.references;
  // A reference that appears or goes is a change of the whole reference
  if (old === null || now === null) {
    return old === now ? [] : ['references'];
  }

  // The table it points at and its columns; then what happens on update and delete, and the match
  const fields: ConstraintField[] = [];
  if (old.tableOid !== now.tableOid || !sameNumbers(old.columns, now.columns)) {
    fields.push('references');
  }
  if (old.onUpdate !== now.onUpdate) fields.push('onUpdate');
  // The columns of `ON DELETE SET NULL (...)` are part of the delete action, and a set: their
  // order means nothing
  if (old.onDelete !== now.onDelete || !sameNumberSet(old.onDeleteColumns, now.onDeleteColumns)) {
    fields.push('onDelete');
  }
  if (old.match !== now.match) fields.push('match');
  return fields;
}

// The fields of a constraint that differ between its two snapshots; empty when none does. Within
// one database they are told by what PostgreSQL stores, so a definition reprinted because a column
// it uses was renamed is no change; across two, by the printed definition and the three flags
function fieldsChanged(
  before: SnapshotConstraint,
  after: SnapshotConstraint,
  sameDatabase: boolean
): ConstraintField[] {
  const fields: ConstraintField[] = [];

  // The covered columns, the reference and a check's expression are compared as stored in one
  // database, and by the printed definition across two
  if (sameDatabase) {
    if (!sameNumbers(before.columns, after.columns)) fields.push('columns');
    fields.push(...referenceFieldsChanged(before, after));
    if (before.checkStored !== after.checkStored) fields.push('check');
  } else if (before.definition !== after.definition) {
    fields.push('definition');
  }

  // Whether it may be deferred, whether it is, and whether it was checked: stored either way
  if (before.deferrable !== after.deferrable) fields.push('deferrable');
  if (before.deferred !== after.deferred) fields.push('deferred');
  if (before.validated !== after.validated) fields.push('validated');
  return fields;
}

// Whether a constraint removed and added again under its name, of one kind, is the same one: equal
// flags and NO INHERIT, then by kind. A foreign key by its stored columns and reference; a check by
// its printed or its stored form (either equal: a type's oid moving changes only the stored one, a
// retyped column's rebuilt check only the printed one); any other kind by its printed definition.
// Known limits (as of 2026-11-13): (1) a primary key, unique or exclusion constraint's index
// storage options and tablespace are in neither form, so one made again with other ones is no
// change; (2) one of those made again around a rename of a column it covers prints another
// definition and is told as changed, as the snapshot does not hold what would decide it (INCLUDE,
// NULLS NOT DISTINCT, an exclusion's operators).
function sameMadeAgain(before: SnapshotConstraint, after: SnapshotConstraint): boolean {
  // The flags and NO INHERIT, stored for every kind (false but for a check)
  if (
    before.deferrable !== after.deferrable ||
    before.deferred !== after.deferred ||
    before.validated !== after.validated ||
    before.noInherit !== after.noInherit
  ) {
    return false;
  }

  // The rest, by kind
  if (before.kind === 'foreign-key') {
    return (
      sameNumbers(before.columns, after.columns) &&
      referenceFieldsChanged(before, after).length === 0
    );
  }
  if (before.kind === 'check') {
    return before.definition === after.definition || before.checkStored === after.checkStored;
  }
  return before.definition === after.definition;
}

// What a constraint removed and added again under its name, of one kind, comes to: nothing if it is
// the same one, else one change of it. A person may have rewritten it in the same migration, which
// the diff cannot tell, so a difference is shown with both printed forms; the fields are those
// that differ as stored, or `definition` when only the printed form tells (NULLS NOT DISTINCT).
function madeAgain(
  table: TableName,
  before: SnapshotConstraint,
  after: SnapshotConstraint
): Change | null {
  if (sameMadeAgain(before, after)) return null;
  const fields = fieldsChanged(before, after, true);
  return {
    type: 'constraint-changed',
    table,
    before,
    after,
    fields: fields.length > 0 ? fields : ['definition']
  };
}

// The pairs of a removed and an added constraint of one kind that are the same rule under two
// names. Removed ones go in name order, each taking the first added one in name order that is
// the same rule and not yet taken; the added ones are bucketed by kind, so a removed one is only
// compared with those of its own kind. Known limit (as of 2026-11-13): such a pair was dropped
// and added, so PostgreSQL checked its rows or built its index again, which a rename in place
// does not do; the change is told as a rename all the same, and no finding says so yet
function pairRenamed(
  removed: SnapshotConstraint[],
  added: SnapshotConstraint[]
): [SnapshotConstraint, SnapshotConstraint][] {
  // 1. The added constraints by kind, each bucket in name order
  const byKind = new Map<string, SnapshotConstraint[]>();
  for (const constraint of [...added].sort((a, b) => byBytes(a.name, b.name))) {
    byKind.set(constraint.kind, [...(byKind.get(constraint.kind) ?? []), constraint]);
  }

  // 2. Each removed constraint, in name order, takes the first that is the same rule
  const pairs: [SnapshotConstraint, SnapshotConstraint][] = [];
  for (const old of [...removed].sort((a, b) => byBytes(a.name, b.name))) {
    const candidates = byKind.get(old.kind) ?? [];
    const at = candidates.findIndex((candidate) => sameMadeAgain(old, candidate));
    const match = candidates[at];
    if (match === undefined) continue;
    candidates.splice(at, 1);
    pairs.push([old, match]);
  }
  return pairs;
}

/**
 * The changes between a table's constraints in two snapshots, ordered by name in byte order: a
 * kept constraint, or one removed and added again under another name, by its later name; a
 * removed one by its earlier.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param before - The table's constraints in the earlier snapshot.
 * @param after - The table's constraints in the later snapshot.
 * @param sameDatabase - Whether both snapshots were read from one database: constraints are then
 * matched by oid, so a renamed one is told from one dropped and added again (a removal and an
 * addition), and compared as PostgreSQL stores them; otherwise matched by name, none is renamed,
 * and they are compared as printed. In one database, a removal and an addition of the same name
 * and kind are one constraint made again with a new oid (ALTER COLUMN ... TYPE does, and so does a
 * drop and an add around a rename of the table it points at): both are dropped if it is the same
 * (equal flags and NO INHERIT; a foreign key by its stored columns and reference, a check by its
 * printed or its stored form, any other kind by its printed definition), else replaced by one
 * `constraint-changed` that holds the constraint as it was and as it is. A kept constraint's
 * change holds both of one oid; across two databases, one from each. A removal and an addition of
 * one name but two kinds stay. Of the removals and additions left, one of each of one kind that are
 * the same rule (the test above for equal flags, NO INHERIT and the rest) under two names are one
 * constraint made again under another name, told as one `constraint-renamed` at the later name
 * with the added one's oid, as Django does to a foreign key whose table was renamed. Each
 * removal pairs with at most one addition and the other way round; with several candidates, the
 * first in name order (byte order) on each side. Two that are not the same rule stay a removal
 * and an addition.
 * @returns The changes; none for identical constraints.
 */
export function diffConstraints(
  table: TableName,
  before: SnapshotConstraint[],
  after: SnapshotConstraint[],
  sameDatabase: boolean
): Change[] {
  // 1. The earlier constraints by the key that identifies one across the two snapshots
  const keyOf = (constraint: SnapshotConstraint) =>
    sameDatabase ? constraint.oid : constraint.name;
  const earlier = new Map(before.map((constraint) => [keyOf(constraint), constraint]));

  // 2. Each later constraint: added, or matched with its earlier self and renamed or changed
  const placed: Placed[] = [];
  const kept = new Set<number | string>();
  for (const constraint of after) {
    const old = earlier.get(keyOf(constraint));
    const name = constraint.name;
    // A constraint with no earlier self is added
    if (old === undefined) {
      placed.push({ name, change: { type: 'constraint-added', table, constraint } });
      continue;
    }
    kept.add(keyOf(constraint));

    // Same key, other name: a rename
    if (old.name !== name) {
      const renamed: Change = {
        type: 'constraint-renamed',
        table,
        oid: constraint.oid,
        before: old.name,
        after: name
      };
      placed.push({ name, change: renamed });
    }
    // Same constraint, other fields: one change listing them
    const fields = fieldsChanged(old, constraint, sameDatabase);
    if (fields.length > 0) {
      const changed: Change = {
        type: 'constraint-changed',
        table,
        before: old,
        after: constraint,
        fields
      };
      placed.push({ name, change: changed });
    }
  }

  // 3. Each earlier constraint no later one matched is removed
  const removed = new Map<string, SnapshotConstraint>();
  for (const constraint of before) {
    if (kept.has(keyOf(constraint))) continue;
    removed.set(constraint.name, constraint);
    placed.push({
      name: constraint.name,
      change: { type: 'constraint-removed', table, constraint }
    });
  }

  // 4. In one database, a removal and an addition of the same name and kind are one constraint
  // made again with a new oid, as ALTER COLUMN ... TYPE gives every constraint on the column (as of
  // 2026-11-12): each pair comes to nothing or to one change (null for nothing). One pass over the
  // additions, with the removals found by name in the map; a pair of two kinds stays as it is
  const again = new Map<string, Change | null>();
  if (sameDatabase) {
    for (const item of placed) {
      if (item.change.type !== 'constraint-added') continue;
      const old = removed.get(item.name);
      if (old === undefined || old.kind !== item.change.constraint.kind) continue;
      again.set(item.name, madeAgain(table, old, item.change.constraint));
    }
  }

  // 5. In one database, of the removals and additions left, those of one kind that are the same
  // rule under two names: one constraint made again under another name, told as a rename at its
  // later name
  const pairs = sameDatabase
    ? pairRenamed(
        [...removed.values()].filter((constraint) => !again.has(constraint.name)),
        placed.flatMap(({ name, change }) =>
          change.type === 'constraint-added' && !again.has(name) ? [change.constraint] : []
        )
      )
    : [];
  const renamedFrom = new Set(pairs.map(([old]) => old.name));
  const renamedTo = new Set(pairs.map(([, now]) => now.name));

  // 6. Those pairs' removals and additions out, their changes in; in name order, where a stable
  // sort keeps a rename before its field changes
  const settled = placed.filter(({ name, change }) => {
    if (change.type === 'constraint-added') return !again.has(name) && !renamedTo.has(name);
    if (change.type === 'constraint-removed') return !again.has(name) && !renamedFrom.has(name);
    return true;
  });
  for (const [name, change] of again) {
    if (change !== null) settled.push({ name, change });
  }
  for (const [old, now] of pairs) {
    const renamed: Change = {
      type: 'constraint-renamed',
      table,
      oid: now.oid,
      before: old.name,
      after: now.name
    };
    settled.push({ name: now.name, change: renamed });
  }
  settled.sort((a, b) => byBytes(a.name, b.name));
  return settled.map((item) => item.change);
}
