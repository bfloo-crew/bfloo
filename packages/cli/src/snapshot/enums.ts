// The enum rows of the catalog, one per label, grouped into the snapshot's enum types

import type { EnumRow } from './catalog.ts';
import { BFLOO_NAMESPACE } from './constants.ts';
import type { SnapshotEnum } from './types.ts';

/**
 * The enum types the rows of the enums query make, bfloo's own namespace left out like its tables
 * (`leftOutWhy`), without a record of them. The rows come ordered by schema, name and label place,
 * which the types and their labels keep; a type with no label comes as one row with no label.
 *
 * @param rows - The rows of the enums query (`ENUMS`).
 * @returns The enum types, their numbers converted explicitly as pg may type them.
 */
export function enumsOf(rows: EnumRow[]): SnapshotEnum[] {
  const enums: SnapshotEnum[] = [];
  for (const row of rows) {
    // 1. A type in bfloo's own namespace is left out, as its tables are
    if (row.namespace === BFLOO_NAMESPACE) continue;
    const oid = Number(row.oid);

    // 2. A row whose type is not the previous row's type starts a new type
    let current = enums.at(-1);
    if (current === undefined || current.oid !== oid) {
      const arrayOid = Number(row.array_oid);
      current = { oid, arrayOid, namespace: row.namespace, name: row.name, labels: [] };
      enums.push(current);
    }

    // 3. The row's label, if it has one
    if (row.label_oid !== null && row.label !== null) {
      current.labels.push({ oid: Number(row.label_oid), label: row.label });
    }
  }
  return enums;
}
