// The record's references: a head snapshot's references into schemas not compared, each marked
// with whether the change adds it (as of 2026-11-28)

import { addedReferences } from '../snapshot/added-references.ts';
import type { SnapshotReference } from '../snapshot/types.ts';
import type { RecordReference } from './types.ts';

/**
 * Makes the record's references from the head's, in the order the snapshot gives them: each with
 * the referrer as `from`, and `added` true when the base has no reference matching it by name
 * (`addedReferences`), false when it has, or `null` for all of them when no base is given: a gate
 * lists what the replayed head makes, not what a change adds.
 *
 * @param head - The head snapshot's references (`Snapshot.references`).
 * @param base - The base snapshot's references; left out for a gate.
 * @returns The record's references; none for none.
 */
export function recordReferencesOf(
  head: readonly SnapshotReference[],
  base?: readonly SnapshotReference[]
): RecordReference[] {
  // 1. The head's references the base lacks, by identity, as `addedReferences` returns the head's
  // own objects; none to look in when there is no base
  const added = base === undefined ? undefined : new Set(addedReferences(base, head));

  // 2. Each reference in the record's shape
  return head.map((reference) => ({
    target: reference.target,
    from: reference.referrer,
    kind: reference.kind,
    added: added === undefined ? null : added.has(reference)
  }));
}
