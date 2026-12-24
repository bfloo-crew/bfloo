// The changes between the indexes of one table in two snapshots: which are added, removed,
// renamed, or kept with other fields

import { byBytes } from '../snapshot/order.ts';
import { type TreesByName, treesByName } from '../snapshot/trees-by-name.ts';
import type { SnapshotIndex } from '../snapshot/types.ts';
import { sameIndexAcross } from './index-across.ts';
import { sameNumbers } from './numbers.ts';
import type { AcrossTables } from './same-across.ts';
import { sameColumnsRead } from './stored-columns.ts';
import { sameStrings } from './strings.ts';
import type { Across, AcrossProblem, Change, Difference, IndexField, TableName } from './types.ts';

// A change with the name it sorts at: the index's later name, or its earlier one if removed
interface Placed {
  name: string;
  change: Change;
}

// The fields of an index that differ between its two snapshots of one database; empty when none
// does. They are told by what PostgreSQL stores, so a definition reprinted because a column it
// uses was renamed is no change: every stored field in turn, then the validity
function fieldsChangedWithin(before: SnapshotIndex, after: SnapshotIndex): IndexField[] {
  const fields: IndexField[] = [];
  if (before.method !== after.method) fields.push('method');
  if (before.unique !== after.unique) fields.push('unique');
  if (!sameNumbers(before.columns, after.columns)) fields.push('columns');
  if (!sameNumbers(before.includes, after.includes)) fields.push('includes');
  if (before.expressionsStored !== after.expressionsStored) fields.push('expressions');
  if (before.predicateStored !== after.predicateStored) fields.push('predicate');
  if (before.nullsNotDistinct !== after.nullsNotDistinct) fields.push('nullsNotDistinct');
  // The storage options show in the printed definition too, but a definition is not compared here
  if (!sameStrings(before.options, after.options)) fields.push('options');

  // Whether the index is usable: stored either way
  if (before.valid !== after.valid) fields.push('valid');
  return fields;
}

// The fields of an index that differ between its two snapshots of two databases: `definition` when
// what it refers to differs (`sameIndexAcross`, as of 2026-12-10) with what differs named, then the
// validity, which no definition shows; or the problem of a part a side could not read
function fieldsChangedAcross(
  before: SnapshotIndex,
  after: SnapshotIndex,
  across: AcrossTables,
  trees: { before: TreesByName; after: TreesByName }
): { fields: IndexField[]; differences?: Difference[] } | { problem: AcrossProblem } {
  const told = sameIndexAcross(before, after, across, trees);
  if ('problem' in told) return told;
  const fields: IndexField[] = told.same ? [] : ['definition'];
  if (before.valid !== after.valid) fields.push('valid');
  return told.same ? { fields } : { fields, differences: told.differences };
}

// Whether an index removed and added again under its name is the same one: the same printed
// definition, method, uniqueness and validity, over the same stored columns (the key's, the INCLUDE
// list's, and those its expressions and condition read), as a printed definition names columns and
// two columns can have the same name one after the other. Known limit (as of 2026-11-13): an index
// made again around a rename of its table or of a column it covers prints another definition and
// is told as changed, as the snapshot does not hold each column's order, operator class and
// collation, which would decide it.
function sameMadeAgain(before: SnapshotIndex, after: SnapshotIndex): boolean {
  return (
    before.definition === after.definition &&
    before.method === after.method &&
    before.unique === after.unique &&
    before.valid === after.valid &&
    sameNumbers(before.columns, after.columns) &&
    sameNumbers(before.includes, after.includes) &&
    sameColumnsRead(before.expressionsStored, after.expressionsStored) &&
    sameColumnsRead(before.predicateStored, after.predicateStored)
  );
}

// What an index removed and added again under its name comes to: nothing if it is the same one,
// else one change of it holding both. The fields are those that differ as stored, or
// `definition` when only the printed form tells (a column made DESC).
function madeAgain(table: TableName, before: SnapshotIndex, after: SnapshotIndex): Change | null {
  if (sameMadeAgain(before, after)) return null;
  // The fields as one database tells them, by what PostgreSQL stores
  const fields = fieldsChangedWithin(before, after);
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
 * @param across - The table in each snapshot with its snapshot, for a comparison across two
 * databases; `null` when both snapshots were read from one database. In one database indexes are
 * matched by oid, so a renamed one is told from one dropped and created again (a removal and an
 * addition), and compared as PostgreSQL stores them. Across two they are matched by name, none is
 * renamed, and a kept one is compared by what it refers to, each object named by what its own
 * database says it is (`sameIndexAcross`): a difference is the field `definition`, beside the
 * validity. An index on one side only is added or removed whatever it holds, and nothing of it is
 * read. In one database, a removal and an addition of the same name are one index made again with
 * a new oid (ALTER COLUMN ... TYPE does): both are dropped if the printed definition, method,
 * uniqueness, validity and stored columns are equal, else replaced by one `index-changed` that
 * holds the index as
 * it was and as it is, with an oid each. A kept index's change holds both of one oid, and across
 * two databases one from each.
 * @param adopted - The oids of the indexes that back the table's constraints in the later
 * snapshot. In one database, a removed index with one of these oids is left out: `ADD CONSTRAINT
 * ... USING INDEX` adopts the index, which the snapshot then leaves out, so the constraint's
 * change (its addition, or a rename or remaking) tells it (as of 2026-11-13). Ignored across two
 * databases.
 * @returns The changes, none for identical indexes, each carrying the printed `SnapshotIndex`;
 * or, across two databases, the first part of an index a side could not read.
 */
export function diffIndexes(
  table: TableName,
  before: SnapshotIndex[],
  after: SnapshotIndex[],
  across: AcrossTables | null,
  adopted: ReadonlySet<number>
): Across {
  // 1. The earlier indexes by the key that identifies one across the two snapshots, and, across two
  // databases, the tables with each side's trees by the index's name (one value, `null` exactly
  // within one database)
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
  const keyOf = (index: SnapshotIndex) => (sameDatabase ? index.oid : index.name);
  const earlier = new Map(before.map((index) => [keyOf(index), index]));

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
    // Same index, other fields: one change listing them, across two databases with what differs
    // named
    let fields: IndexField[];
    let differences: Difference[] | undefined;
    if (compared === null) {
      fields = fieldsChangedWithin(old, index);
    } else {
      const found = fieldsChangedAcross(old, index, compared.tables, compared.trees);
      if ('problem' in found) return found;
      fields = found.fields;
      differences = found.differences;
    }
    if (fields.length > 0) {
      const changed: Change = {
        type: 'index-changed',
        table,
        before: old,
        after: index,
        fields,
        ...(differences === undefined ? {} : { differences })
      };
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
  return { changes: settled.map((item) => item.change) };
}
