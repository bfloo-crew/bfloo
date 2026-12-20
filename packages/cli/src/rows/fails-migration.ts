// Whether a finding's count says the migration fails: the one rule the gate's verdict reads, so a
// count of what a change loses never reads as one of what it breaks

import type { GateFinding, RowsCounted } from '../review/types.ts';

// Whether rows found by each kind of count break the migration, one entry for every kind, so a
// kind added without one is a type error. `all` is narrowed in `failsMigration`: it fails for any
// finding but a table's drop, where every row is what the drop loses (as of 2026-12-18)
const FAILS: Record<RowsCounted, boolean> = {
  null: true,
  duplicate: true,
  failing_check: true,
  orphan: true,
  all: true,
  label: true,
  not_fitting: true,
  value: false
};

/**
 * Whether a finding's count says the migration fails (as of 2026-12-18): the gate counted, found
 * at least one row, and the rows found are ones the change refuses, not ones it loses.
 *
 * | `counted`       | Fails the migration           | Because                                                |
 * | --------------- | ----------------------------- | ------------------------------------------------------ |
 * | `null`          | yes                           | a NOT NULL cannot be added while a row holds NULL      |
 * | `duplicate`     | yes                           | a unique key cannot be added over repeated values      |
 * | `failing_check` | yes                           | a check cannot be added while a row breaks it          |
 * | `orphan`        | yes                           | a foreign key cannot be added over a key with no match |
 * | `label`         | yes                           | a column cannot be converted to a type without the     |
 * |                 |                               | label while a row holds it                             |
 * | `not_fitting`   | yes                           | a column cannot be made a narrower type while a row    |
 * |                 |                               | holds a value it does not fit, nor while its identity  |
 * |                 |                               | sequence is at one                                     |
 * | `all`           | yes, but for `table-dropped`  | a new NOT NULL column has nothing in the rows there;   |
 * |                 |                               | a dropped table's rows are what the drop deletes       |
 * | `value`         | no                            | the rows a column drop loses, which fails nothing      |
 *
 * A count of 0, a finding with no `rows` and one that was not counted (`notCounted` set) say
 * nothing of failing. A `not_fitting` count fails on `count`: the rows the migration changes
 * without failing on them (`changed`, as of 2026-12-20) fail nothing, so a finding with a count of
 * 0 and rows changed is false, and on `sequenceValue` (as of 2026-12-20): the last value of an
 * identity column's sequence outside the new type fails the migration though every row fits, so a
 * count of 0 with a `sequenceValue` is true.
 *
 * @param finding - The gate record's finding: its code and what was counted of it.
 * @returns Whether its count says the migration fails.
 */
export function failsMigration(finding: Pick<GateFinding, 'code' | 'rows'>): boolean {
  // 1. No count, or no number: nothing is said
  const { rows } = finding;
  if (rows === null || rows.notCounted !== null || rows.count === null) return false;

  // 2. A sequence at a value the new type cannot hold fails the migration with no row failing
  if (rows.sequenceValue !== null) return true;

  // 3. None found: nothing is said
  if (rows.count <= 0) return false;

  // 4. A drop's every row is what it loses; any other `all` is rows a change refuses
  if (rows.counted === 'all') return finding.code !== 'table-dropped';

  // 5. The other kinds of count by what they are
  return FAILS[rows.counted];
}
