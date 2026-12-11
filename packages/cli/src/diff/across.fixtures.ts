// Test only: the changes between two databases for a spec that expects the comparison to be made,
// used by the specs of the diff, the stacks, the report, the findings and the review

import type { Snapshot } from '../snapshot/types.ts';
import { diffSnapshots } from './compare.ts';
import type { Change } from './types.ts';

/**
 * The changes between the snapshots of two databases, as `diffSnapshots` gives them across two
 * databases (as of 2026-12-10), for a spec that expects the comparison to be made: a problem
 * (a definition it cannot read, two byte orders) throws, so the spec fails with its cause, not
 * with a wrong shape. A spec of the refusal calls `diffSnapshots` itself.
 *
 * @param before - The earlier database's snapshot.
 * @param after - The later database's snapshot.
 * @returns The changes, as `diffSnapshots` gives them.
 * @throws {Error} When the comparison gives a problem.
 */
export function changesAcross(before: Snapshot, after: Snapshot): Change[] {
  // 1. The comparison across two databases
  const compared = diffSnapshots(before, after, { sameDatabase: false });

  // 2. A problem stops the spec, saying what it was
  if ('problem' in compared) {
    throw new Error(`The comparison gave a problem: ${JSON.stringify(compared.problem)}`);
  }
  return compared.changes;
}

/**
 * Gives changes without what differs in each, for a spec of a whole migration that holds the
 * changes' other fields and leaves what the gate names of each difference to the specs that tell
 * one part at a time (`compare.integration.spec.ts`, as of 2026-12-10).
 *
 * @param changes - The changes `changesAcross` gave.
 * @returns The same changes, none carrying `differences`.
 */
export function withoutDifferences(changes: readonly Change[]): Change[] {
  return changes.map((change) => {
    // A change that carries no differences stands as it is
    if (!('differences' in change)) return change;
    const { differences: _named, ...rest } = change;
    return rest;
  });
}
