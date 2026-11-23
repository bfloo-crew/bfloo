// The counts line of a report: the changes and each severity, a zero dim

import { countsLine } from '../output/counts.ts';
import type { Line } from '../output/types.ts';
import type { ReviewRecord } from '../review/types.ts';

/**
 * The counts of a record: `2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note`, a zero dim. The
 * dangers carry a remark saying how many were accepted, when any were.
 *
 * @param record - The record's changes and the count of each severity.
 * @param accepted - How many dangers were accepted, by the project's file or `--accept-danger`;
 * left out: none.
 * @returns The line.
 */
export function recordCounts(record: Pick<ReviewRecord, 'changes' | 'counts'>, accepted = 0): Line {
  return countsLine([
    { count: record.changes.length, singular: 'change' },
    {
      mark: 'fail',
      count: record.counts.danger,
      singular: 'danger',
      ...(accepted > 0 ? { remark: `(${accepted} accepted)` } : {})
    },
    { mark: 'warn', count: record.counts.warning, singular: 'warning' },
    { mark: 'note', count: record.counts.note, singular: 'note' }
  ]);
}
