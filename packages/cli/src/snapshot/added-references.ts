// Which references a head snapshot holds that its base does not: what a review lists as added by
// the change (as of 2026-11-28)

import type { SnapshotReference } from './types.ts';

// A reference's identity by name: its referrer's schema, table, columns and constraint or index
// name, its kind, and its target's schema and name parts. Written as JSON, so no name can run into
// the next one and two references have one key only when every name is the same
function keyOf(reference: SnapshotReference): string {
  const { referrer, kind, target } = reference;
  return JSON.stringify([
    referrer.schema,
    referrer.table,
    referrer.columns,
    referrer.name,
    kind,
    target.schema,
    target.name
  ]);
}

/**
 * Says which of a head's references its base lacks, matched by name and by nothing else: the
 * referrer's schema, table, columns and constraint or index name, the kind, and the target's
 * schema and name parts. A key that is dropped and added again under its name, a foreign key
 * rebuilt by a column type change, and a target made again under its name are the same reference,
 * so not added; a renamed table, column, constraint or index is a new referrer, so added, and a
 * partition attached is a new reference.
 *
 * @param base - The base snapshot's references.
 * @param head - The head snapshot's references.
 * @returns The head's references that the base has none matching, in the head's order.
 */
export function addedReferences(
  base: readonly SnapshotReference[],
  head: readonly SnapshotReference[]
): SnapshotReference[] {
  // 1. The base's references by their names
  const had = new Set(base.map(keyOf));

  // 2. The head's references that the base has none of
  return head.filter((reference) => !had.has(keyOf(reference)));
}
