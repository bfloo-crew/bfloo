// The changes between the constraints of one table in two snapshots: which are added, removed,
// renamed, made again as the same rule, or kept with other fields

import { byBytes } from '../snapshot/order.ts';
import { type TreesByName, treesByName } from '../snapshot/trees-by-name.ts';
import type { SnapshotConstraint } from '../snapshot/types.ts';
import { sameConstraintAcross } from './constraint-across.ts';
import { sameNumbers, sameNumberSet } from './numbers.ts';
import type { AcrossTables } from './same-across.ts';
import { sameColumnsRead } from './stored-columns.ts';
import type {
  Across,
  AcrossProblem,
  Change,
  ConstraintField,
  Difference,
  TableName
} from './types.ts';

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

// The flags of a constraint that differ between its two snapshots, which are stored the same way
// in one database and in two: whether it may be deferred, whether it is, whether it checks rows and
// whether it was checked
function flagsChanged(before: SnapshotConstraint, after: SnapshotConstraint): ConstraintField[] {
  const fields: ConstraintField[] = [];
  if (before.deferrable !== after.deferrable) fields.push('deferrable');
  if (before.deferred !== after.deferred) fields.push('deferred');
  // Whether PostgreSQL checks rows against it, and whether it checked the rows already there. A
  // constraint is in one of three states (enforced and validated, enforced and NOT VALID, NOT
  // ENFORCED, never validated), so a move into or out of NOT ENFORCED is `enforced` alone, and
  // `validated` only a move between the two enforced states, never a second change beside it
  if (before.enforced !== after.enforced) {
    fields.push('enforced');
  } else if (before.validated !== after.validated) {
    fields.push('validated');
  }
  return fields;
}

// Whether a constraint is over the same columns in its two snapshots of one database: those it
// covers, and those the index behind it reads beside them (its INCLUDE list, an exclusion's
// expressions and condition)
function sameColumns(before: SnapshotConstraint, after: SnapshotConstraint): boolean {
  // 1. The covered columns, stored for every kind
  if (!sameNumbers(before.columns, after.columns)) return false;

  // 2. The index's others; a constraint with no index has none
  const old = before.backingStored;
  const now = after.backingStored;
  if (old === null || now === null) return old === now;
  return (
    sameNumbers(old.includes, now.includes) &&
    sameColumnsRead(old.expressions, now.expressions) &&
    sameColumnsRead(old.predicate, now.predicate)
  );
}

// The fields of a constraint that differ between its two snapshots of one database; empty when
// none does. They are told by what PostgreSQL stores, so a definition reprinted because a column it
// uses was renamed is no change: the columns, the reference and a check's stored expression, then
// the flags
function fieldsChangedWithin(
  before: SnapshotConstraint,
  after: SnapshotConstraint
): ConstraintField[] {
  const fields: ConstraintField[] = [];
  if (!sameColumns(before, after)) fields.push('columns');
  fields.push(...referenceFieldsChanged(before, after));
  if (before.checkStored !== after.checkStored) fields.push('check');
  fields.push(...flagsChanged(before, after));
  return fields;
}

// The fields of a constraint that differ between its two snapshots of two databases: `definition`
// when what it refers to differs (`sameConstraintAcross`, as of 2026-12-10) with what differs
// named, then the flags; or the problem of a part a side could not read
function fieldsChangedAcross(
  before: SnapshotConstraint,
  after: SnapshotConstraint,
  across: AcrossTables,
  trees: { before: TreesByName; after: TreesByName }
): { fields: ConstraintField[]; differences?: Difference[] } | { problem: AcrossProblem } {
  const told = sameConstraintAcross(before, after, across, trees);
  if ('problem' in told) return told;
  const fields: ConstraintField[] = told.same ? [] : ['definition'];
  fields.push(...flagsChanged(before, after));
  return told.same ? { fields } : { fields, differences: told.differences };
}

// Whether a constraint removed and added again under its name, of one kind, is the same one: equal
// flags, NO INHERIT and stored columns, then by kind. A foreign key by its reference; a check by
// its printed or its stored form (either equal: a type's oid moving changes only the stored one, a
// retyped column's rebuilt check only the printed one); any other kind by its printed definition.
// Known limits (as of 2026-11-13): (1) a primary key, unique or exclusion constraint's index
// storage options and tablespace are in neither form, so one made again with other ones is no
// change; (2) one of those made again around a rename of a column it covers prints another
// definition and is told as changed, as the snapshot does not hold what would decide it (NULLS NOT
// DISTINCT, an exclusion's operators); (3) a key made again from an index with another
// operator class or collation prints the same definition and counts as the same rule.
function sameMadeAgain(before: SnapshotConstraint, after: SnapshotConstraint): boolean {
  // The flags and NO INHERIT, stored for every kind (false but for a check)
  if (
    before.deferrable !== after.deferrable ||
    before.deferred !== after.deferred ||
    before.validated !== after.validated ||
    before.enforced !== after.enforced ||
    before.noInherit !== after.noInherit
  ) {
    return false;
  }

  // The columns, as stored: a printed form names columns, and two columns can have the same name one
  // after the other
  if (!sameColumns(before, after)) return false;

  // The rest, by kind
  if (before.kind === 'foreign-key') return referenceFieldsChanged(before, after).length === 0;
  if (before.kind === 'check') {
    return before.definition === after.definition || before.checkStored === after.checkStored;
  }
  return before.definition === after.definition;
}

// Whether PostgreSQL made a constraint again by itself because a column's stored type changed:
// `ALTER COLUMN ... TYPE` gives every constraint on the column a new oid, and a foreign key also
// when a column it points at is retyped. `retyped` holds the retyped columns' attnums by their
// table's oid, so a column of another table with the same attnum does not count. The attnums of
// both constraints are asked, as a column renamed or one of a key made again may sit in either
function retypedUnder(
  before: SnapshotConstraint,
  after: SnapshotConstraint,
  tableOid: number,
  retyped: Map<number, Set<number>>
): boolean {
  // 1. The columns the constraint covers, in its own table
  const own = retyped.get(tableOid);
  if (own !== undefined && [...before.columns, ...after.columns].some((a) => own.has(a))) {
    return true;
  }

  // 2. For a foreign key, the columns it points at, in the table it points at
  const references = after.references;
  if (references === null) return false;
  const target = retyped.get(references.tableOid);
  return target !== undefined && references.columns.some((attnum) => target.has(attnum));
}

// What a constraint removed and added again under its name, of one kind, comes to. The same rule:
// nothing if PostgreSQL made it again for a retyped column (the column's own change tells it), else
// one `constraint-made-again`. Another rule: one `constraint-changed`. A person may have rewritten
// it in the same migration, which the diff cannot tell, so a difference is shown with both printed
// forms; the fields are those that differ as stored, or `definition` when only the printed form
// tells (NULLS NOT DISTINCT). A check made again for a retyped column, with only its stored form
// moved, is marked `retyped`: PostgreSQL re-parses a check for the column's new type, so it was
// probably not edited, which the diff cannot prove. As of 2026-11-13: PostgreSQL also makes a
// constraint again under its name when a column it covers is set again to the type it has
// (`ALTER COLUMN ... TYPE` with the same type, which Rails' `change_column` writes), without
// checking rows or building an index; the two snapshots cannot tell that from a drop and an add,
// so the change says "made again" and its finding is a note that names the wait as a condition.
function madeAgain(
  table: TableName,
  before: SnapshotConstraint,
  after: SnapshotConstraint,
  byType: boolean
): Change | null {
  if (sameMadeAgain(before, after)) {
    return byType ? null : { type: 'constraint-made-again', table, before, after };
  }
  // The fields as one database tells them, by what PostgreSQL stores
  const fields = fieldsChangedWithin(before, after);
  // Whether PostgreSQL probably re-wrote this check for its column's new type: its stored form is
  // the only difference, NO INHERIT included, which `fields` does not list
  const isRetyped =
    byType &&
    before.kind === 'check' &&
    fields.join() === 'check' &&
    before.noInherit === after.noInherit;
  return {
    type: 'constraint-changed',
    table,
    before,
    after,
    fields: fields.length > 0 ? fields : ['definition'],
    ...(isRetyped ? { retyped: true as const } : {})
  };
}

// The pairs of a removed and an added constraint of one kind that are the same rule under two
// names. Removed ones go in name order, each taking the first added one in name order that is
// the same rule and not yet taken; the added ones are bucketed by kind, so a removed one is only
// compared with those of its own kind
function pairUnderTwoNames(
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
 * kept constraint, or one removed and added again, by its later name; a removed one by its
 * earlier.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param tableOid - The table's oid, to find its retyped columns in `retyped` (unused across two
 * databases).
 * @param before - The table's constraints in the earlier snapshot.
 * @param after - The table's constraints in the later snapshot.
 * @param across - The table in each snapshot with its snapshot, for a comparison across two
 * databases; `null` when both snapshots were read from one database. In one database constraints
 * are matched by oid, so a renamed one (one oid, another name: `constraint-renamed`) is told from
 * one dropped and added again, and compared as PostgreSQL stores them. Across two they are matched
 * by name, none is renamed, and a kept one is compared by what it refers to, each object named by
 * what its own database says it is (`sameConstraintAcross`): a difference is the field
 * `definition`, beside the flags. A constraint on one side only is added or removed whatever it
 * holds, and nothing of it is read.
 * In one database, a removal and an addition of the same name and kind are one constraint made
 * again with a new oid (a drop and an add does, and so does ALTER COLUMN ... TYPE): if it is the
 * same rule (equal flags, NO INHERIT and stored columns; a foreign key by its reference, a check
 * by its printed or its stored form, any other kind by its printed definition) it is one
 * `constraint-made-again`, but nothing when PostgreSQL made it again for a retyped column
 * (`retyped`); else it is one `constraint-changed` that holds the constraint as it was and as it
 * is, marked `retyped` when it is a check made again for a retyped column and only its stored form
 * differs. A kept constraint's change holds both of one oid; across two databases, one from each. A
 * removal and an addition of one name but two kinds stay. Of the removals and additions left, one
 * of each of one kind that are the same rule under two names are one `constraint-made-again` at the
 * later name, as Django does to a foreign key whose table was renamed, whatever the columns are
 * called.
 * Each removal pairs with at most one addition and the other way round; with several candidates,
 * the first in name order (byte order) on each side. Two that are not the same rule stay a removal
 * and an addition.
 * @param retyped - The columns of kept tables whose stored type, modifier or collation changed
 * between the snapshots, as their attnums by the oid of their table; empty across two databases.
 * @returns The changes, none for identical constraints, each carrying the printed definition; or,
 * across two databases, the first part of a constraint a side could not read.
 */
export function diffConstraints(
  table: TableName,
  tableOid: number,
  before: SnapshotConstraint[],
  after: SnapshotConstraint[],
  across: AcrossTables | null,
  retyped: Map<number, Set<number>>
): Across {
  // 1. The earlier constraints by the key that identifies one across the two snapshots, and, across
  // two databases, the tables with each side's trees by the constraint's name (one value, `null`
  // exactly within one database)
  const compared =
    across === null
      ? null
      : {
          tables: across,
          trees: {
            before: treesByName(across.before.table),
            after: treesByName(across.after.table)
          }
        };
  const sameDatabase = compared === null;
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
    // Same constraint, other fields: one change listing them, across two databases with what
    // differs named
    let fields: ConstraintField[];
    let differences: Difference[] | undefined;
    if (compared === null) {
      fields = fieldsChangedWithin(old, constraint);
    } else {
      const found = fieldsChangedAcross(old, constraint, compared.tables, compared.trees);
      if ('problem' in found) return found;
      fields = found.fields;
      differences = found.differences;
    }
    if (fields.length > 0) {
      const changed: Change = {
        type: 'constraint-changed',
        table,
        before: old,
        after: constraint,
        fields,
        ...(differences === undefined ? {} : { differences })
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
      const now = item.change.constraint;
      again.set(item.name, madeAgain(table, old, now, retypedUnder(old, now, tableOid, retyped)));
    }
  }

  // 5. In one database, of the removals and additions left, those of one kind that are the same
  // rule under two names: one constraint made again under another name, at its later name
  const pairs = sameDatabase
    ? pairUnderTwoNames(
        [...removed.values()].filter((constraint) => !again.has(constraint.name)),
        placed.flatMap(({ name, change }) =>
          change.type === 'constraint-added' && !again.has(name) ? [change.constraint] : []
        )
      )
    : [];
  const pairedFrom = new Set(pairs.map(([old]) => old.name));
  const pairedTo = new Set(pairs.map(([, now]) => now.name));

  // 6. Those pairs' removals and additions out, their changes in; in name order, where a stable
  // sort keeps a rename before its field changes
  const settled = placed.filter(({ name, change }) => {
    if (change.type === 'constraint-added') return !again.has(name) && !pairedTo.has(name);
    if (change.type === 'constraint-removed') return !again.has(name) && !pairedFrom.has(name);
    return true;
  });
  for (const [name, change] of again) {
    if (change !== null) settled.push({ name, change });
  }
  for (const [old, now] of pairs) {
    settled.push({
      name: now.name,
      change: { type: 'constraint-made-again', table, before: old, after: now }
    });
  }
  settled.sort((a, b) => byBytes(a.name, b.name));
  return { changes: settled.map((item) => item.change) };
}
