// The references a snapshot holds: the rows of the references query made into the snapshot's
// references, for the tables the snapshot keeps, in one order every time (as of 2026-11-28)

import type { ReferenceRow } from './catalog.ts';
import { REFERENCE_KINDS } from './constants.ts';
import { byBytes } from './order.ts';
import type { ReferenceKind, SnapshotReference } from './types.ts';

// The kinds' values, to narrow what a row says to a kind
const KIND_VALUES: ReadonlyMap<string, ReferenceKind> = new Map(
  REFERENCE_KINDS.map((row) => [row.kind, row.kind])
);

// Two lists of strings, element by element in byte order, the shorter first when one begins the
// other
function compareLists(left: readonly string[], right: readonly string[]): number {
  for (let at = 0; at < Math.min(left.length, right.length); at++) {
    const order = byBytes(left[at] ?? '', right[at] ?? '');
    if (order !== 0) {
      return order;
    }
  }
  return left.length - right.length;
}

// The order of the references: by target (schema, then name parts), then referrer (schema, table,
// columns, name), then kind, each in byte order. It ends at the kind, which settles every order
// because the query's DISTINCT gives each such key once; the query itself sorts nothing
function compareReferences(left: SnapshotReference, right: SnapshotReference): number {
  return (
    byBytes(left.target.schema, right.target.schema) ||
    compareLists(left.target.name, right.target.name) ||
    byBytes(left.referrer.schema, right.referrer.schema) ||
    byBytes(left.referrer.table, right.referrer.table) ||
    compareLists(left.referrer.columns, right.referrer.columns) ||
    byBytes(left.referrer.name ?? '', right.referrer.name ?? '') ||
    byBytes(left.kind, right.kind)
  );
}

/**
 * Makes the rows of the references query into the snapshot's references: only those whose table
 * the snapshot keeps (a table left out, an extension's say, refers to nothing a report lists),
 * each named by its table's schema and name, in the order every snapshot of one database has
 * (target schema and name parts, then referrer schema, table, columns and name, then kind, in byte
 * order).
 *
 * @param rows - The rows `REFERENCES` answered.
 * @param kept - The kept tables' schema and name, by `oid`.
 * @returns The references, sorted.
 * @throws {Error} When a row names a kind that `REFERENCE_KINDS` doesn't hold: the query and the
 * table disagree, a bug.
 */
export function referencesOf(
  rows: readonly ReferenceRow[],
  kept: ReadonlyMap<number, { namespace: string; name: string }>
): SnapshotReference[] {
  const references: SnapshotReference[] = [];
  for (const row of rows) {
    // 1. The table the row belongs to, or none: a table left out refers to nothing a report lists
    const table = kept.get(Number(row.table_oid));
    if (table === undefined) {
      continue;
    }

    // 2. The kind, which only the query's own words may be
    const kind = KIND_VALUES.get(row.kind);
    if (kind === undefined) {
      throw new Error(`The references query answered a kind '${row.kind}' that is not one.`);
    }

    // 3. The reference, the referrer by its table and the target by its schema and parts
    references.push({
      kind,
      referrer: {
        schema: table.namespace,
        table: table.name,
        columns: row.columns,
        name: row.referrer_name
      },
      target: { schema: row.target_schema, name: row.target_parts }
    });
  }
  return references.toSorted(compareReferences);
}
