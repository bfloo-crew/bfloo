// The changes between the constraints of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import type { SnapshotConstraint } from '../snapshot/types.ts';
import { byBytes } from './order.ts';
import type { Change, ConstraintField, TableName } from './types.ts';

// A change with the name it sorts at: the constraint's later name, or its earlier one if removed
interface Placed {
  name: string;
  change: Change;
}

// Whether two lists of attnums are the same list
function sameNumbers(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((number, index) => number === b[index]);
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
  if (old.onDelete !== now.onDelete) fields.push('onDelete');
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

// Whether a removed and an added constraint are one for a reviewer: the same printed definition,
// kind, deferrable, deferred and validated (their names are already equal)
function sameConstraint(before: SnapshotConstraint, after: SnapshotConstraint): boolean {
  return (
    before.definition === after.definition &&
    before.kind === after.kind &&
    before.deferrable === after.deferrable &&
    before.deferred === after.deferred &&
    before.validated === after.validated
  );
}

/**
 * The changes between a table's constraints in two snapshots, ordered by name in byte order: a
 * kept constraint by its later name, a removed one by its earlier.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param before - The table's constraints in the earlier snapshot.
 * @param after - The table's constraints in the later snapshot.
 * @param sameDatabase - Whether both snapshots were read from one database: constraints are then
 * matched by oid, so a renamed one is told from one dropped and added again (a removal and an
 * addition), and compared as PostgreSQL stores them; otherwise matched by name, none is renamed,
 * and they are compared as printed. In one database, a removal and an addition of the same name
 * with an equal printed definition, kind, deferrable, deferred and validated are dropped, as one
 * constraint that got a new oid (ALTER COLUMN ... TYPE does); one that differs in any stays.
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
      const definition = { before: old.definition, after: constraint.definition };
      placed.push({
        name,
        change: { type: 'constraint-changed', table, constraint: name, fields, definition }
      });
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

  // 4. In one database, a removal and an addition of the same name and the same constraint are
  // one constraint that got a new oid, as ALTER COLUMN ... TYPE gives every constraint on the
  // column (as of 2026-11-12): for a reviewer it is unchanged, and the column's own change tells
  // the cause. Both are dropped; a pair that differs in any field stays a removal and an addition.
  // One pass over the changes, with the removals found by name in the map
  const unchanged = new Set<string>();
  if (sameDatabase) {
    for (const item of placed) {
      if (item.change.type !== 'constraint-added') continue;
      const old = removed.get(item.name);
      if (old !== undefined && sameConstraint(old, item.change.constraint)) {
        unchanged.add(item.name);
      }
    }
  }

  // 5. In name order; a stable sort keeps a rename before its field changes
  placed.sort((a, b) => byBytes(a.name, b.name));
  return placed
    .filter(
      (item) =>
        !(
          unchanged.has(item.name) &&
          (item.change.type === 'constraint-added' || item.change.type === 'constraint-removed')
        )
    )
    .map((item) => item.change);
}
