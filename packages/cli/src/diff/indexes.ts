// The changes between the indexes of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import { byBytes } from '../snapshot/order.ts';
import type { PortableIndex, SnapshotIndex } from '../snapshot/types.ts';
import { sameNumbers } from './numbers.ts';
import { type PortableDefinition, sameDefinitionAcrossDatabases } from './portable.ts';
import { sameStrings } from './strings.ts';
import type { Change, IndexField, TableName } from './types.ts';

// The portable forms of one index on each side of a comparison across two databases, matched by
// the index's name; undefined where a snapshot has none for it (a fixture's)
interface PortableSides {
  before: PortableIndex | undefined;
  after: PortableIndex | undefined;
}

// An index's portable form as a portable definition; undefined where the index has none
function portableOf(form: PortableIndex | undefined): PortableDefinition | undefined {
  if (form === undefined) return undefined;
  return { text: form.definition, uses: form.uses };
}

// A change with the name it sorts at: the index's later name, or its earlier one if removed
interface Placed {
  name: string;
  change: Change;
}

// The fields of an index that differ between its two snapshots; empty when none does. Within one
// database they are told by what PostgreSQL stores, so a definition reprinted because a column it
// uses was renamed is no change; across two, by the printed definition (which holds the method,
// the uniqueness, the columns, the expressions, the condition and NULLS NOT DISTINCT) or its
// portable form, which tells an extension's schema from a change only together with the objects
// the index uses (`sameDefinitionAcrossDatabases`, as of 2026-12-10), and the validity, which no
// definition shows. `portable` is read only across two databases
function fieldsChanged(
  before: SnapshotIndex,
  after: SnapshotIndex,
  sameDatabase: boolean,
  portable: PortableSides
): IndexField[] {
  const fields: IndexField[] = [];

  // Within one database, every stored field in turn; across two, the printed definition
  if (sameDatabase) {
    if (before.method !== after.method) fields.push('method');
    if (before.unique !== after.unique) fields.push('unique');
    if (!sameNumbers(before.columns, after.columns)) fields.push('columns');
    if (!sameNumbers(before.includes, after.includes)) fields.push('includes');
    if (before.expressionsStored !== after.expressionsStored) fields.push('expressions');
    if (before.predicateStored !== after.predicateStored) fields.push('predicate');
    if (before.nullsNotDistinct !== after.nullsNotDistinct) fields.push('nullsNotDistinct');
    // The storage options show in the printed definition too, but a definition is not compared here
    if (!sameStrings(before.options, after.options)) fields.push('options');
  } else if (
    !sameDefinitionAcrossDatabases(
      { before: before.definition, after: after.definition },
      { before: portableOf(portable.before), after: portableOf(portable.after) }
    )
  ) {
    fields.push('definition');
  }

  // Whether the index is usable: stored either way
  if (before.valid !== after.valid) fields.push('valid');
  return fields;
}

// Whether an index removed and added again under its name is the same one: the same printed
// definition, method, uniqueness and validity. Known limit (as of 2026-11-13): an index made again
// around a rename of its table or of a column it covers prints another definition and is told as
// changed, as the snapshot does not hold each column's order, operator class and collation, which
// would decide it.
function sameMadeAgain(before: SnapshotIndex, after: SnapshotIndex): boolean {
  return (
    before.definition === after.definition &&
    before.method === after.method &&
    before.unique === after.unique &&
    before.valid === after.valid
  );
}

// What an index removed and added again under its name comes to: nothing if it is the same one,
// else one change of it holding both. The fields are those that differ as stored, or
// `definition` when only the printed form tells (a column made DESC).
function madeAgain(table: TableName, before: SnapshotIndex, after: SnapshotIndex): Change | null {
  if (sameMadeAgain(before, after)) return null;
  // The fields as one database tells them, by what PostgreSQL stores: no portable forms are read
  const fields = fieldsChanged(before, after, true, { before: undefined, after: undefined });
  return {
    type: 'index-changed',
    table,
    before,
    after,
    fields: fields.length > 0 ? fields : ['definition']
  };
}

/**
 * The changes between a table's indexes in two snapshots, ordered by name in byte order: a kept
 * index by its later name, a removed one by its earlier.
 *
 * @param table - The table, by its later name, which every change carries.
 * @param before - The table's indexes in the earlier snapshot.
 * @param after - The table's indexes in the later snapshot.
 * @param sameDatabase - Whether both snapshots were read from one database: indexes are then
 * matched by oid, so a renamed one is told from one dropped and created again (a removal and an
 * addition), and compared as PostgreSQL stores them; otherwise matched by name, none is renamed,
 * and they are compared as printed or by their portable forms (`portable`). In one database, a
 * removal and an addition of the same name are one index made again with a new oid (ALTER COLUMN
 * ... TYPE does): both are dropped if the printed definition, method, uniqueness and validity are
 * equal, else replaced by one `index-changed` that holds the index as it was and as it is, with an
 * oid each. A kept index's change holds both of one oid, and across two databases one from each.
 * @param adopted - The oids of the indexes that back the table's constraints in the later
 * snapshot. In one database, a removed index with one of these oids is left out: `ADD CONSTRAINT
 * ... USING INDEX` adopts the index, which the snapshot then leaves out, so the constraint's
 * change (its addition, or a rename or remaking) tells it (as of 2026-11-13). Ignored across two databases.
 * @param portable - The portable forms of the table's indexes in each snapshot
 * (`SnapshotTable.portable`), matched to the indexes by name; read only across two databases,
 * where an index is the same when its definition, printed or as the portable text, is the same and
 * it uses the same objects (`PortableIndex`). An index with no entry on a side is compared as
 * printed. A change carries the printed `SnapshotIndex`, never the portable forms.
 * @returns The changes; none for identical indexes.
 */
export function diffIndexes(
  table: TableName,
  before: SnapshotIndex[],
  after: SnapshotIndex[],
  sameDatabase: boolean,
  adopted: ReadonlySet<number>,
  portable: { before: PortableIndex[]; after: PortableIndex[] }
): Change[] {
  // 1. The earlier indexes by the key that identifies one across the two snapshots, and each
  // side's portable forms by the index's name
  const keyOf = (index: SnapshotIndex) => (sameDatabase ? index.oid : index.name);
  const earlier = new Map(before.map((index) => [keyOf(index), index]));
  const portableBefore = new Map(portable.before.map((form) => [form.name, form]));
  const portableAfter = new Map(portable.after.map((form) => [form.name, form]));

  // 2. Each later index: added, or matched with its earlier self and renamed or changed
  const placed: Placed[] = [];
  const kept = new Set<number | string>();
  for (const index of after) {
    const old = earlier.get(keyOf(index));
    const name = index.name;
    // An index with no earlier self is added
    if (old === undefined) {
      placed.push({ name, change: { type: 'index-added', table, index } });
      continue;
    }
    kept.add(keyOf(index));

    // Same key, other name: a rename
    if (old.name !== name) {
      const renamed: Change = {
        type: 'index-renamed',
        table,
        oid: index.oid,
        before: old.name,
        after: name
      };
      placed.push({ name, change: renamed });
    }
    // Same index, other fields: one change listing them
    const fields = fieldsChanged(old, index, sameDatabase, {
      before: portableBefore.get(old.name),
      after: portableAfter.get(index.name)
    });
    if (fields.length > 0) {
      const changed: Change = { type: 'index-changed', table, before: old, after: index, fields };
      placed.push({ name, change: changed });
    }
  }

  // 3. Each earlier index no later one matched is removed, unless a constraint adopted it
  const removed = new Map<string, SnapshotIndex>();
  for (const index of before) {
    if (kept.has(keyOf(index))) continue;
    if (sameDatabase && adopted.has(index.oid)) continue;
    removed.set(index.name, index);
    placed.push({ name: index.name, change: { type: 'index-removed', table, index } });
  }

  // 4. In one database, a removal and an addition of the same name are one index made again with
  // a new oid, as ALTER COLUMN ... TYPE gives every index on the column (as of 2026-11-12): each
  // pair comes to nothing or to one change (null for nothing). One pass over the additions, with
  // the removals found by name in the map
  const again = new Map<string, Change | null>();
  if (sameDatabase) {
    for (const item of placed) {
      if (item.change.type !== 'index-added') continue;
      const old = removed.get(item.name);
      if (old !== undefined) again.set(item.name, madeAgain(table, old, item.change.index));
    }
  }

  // 5. Those pairs' removals and additions out, their changes in; in name order, where a stable
  // sort keeps a rename before its field changes
  const settled = placed.filter(
    (item) =>
      !(
        again.has(item.name) &&
        (item.change.type === 'index-added' || item.change.type === 'index-removed')
      )
  );
  for (const [name, change] of again) {
    if (change !== null) settled.push({ name, change });
  }
  settled.sort((a, b) => byBytes(a.name, b.name));
  return settled.map((item) => item.change);
}
