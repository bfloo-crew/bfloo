// The shape of a review record: what one run of the gate found in a pull request. Plain data only
// (strings, numbers, booleans, null, arrays and objects), as the record is JSON underneath and the
// hosted app takes it unchanged; the comment and the job summary are rendered from it

import type { Change } from '../diff/types.ts';
import type { Finding, FindingSeverity } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';

/** One side of a pull request: the ref as given and the commit it was at. */
export interface ReviewRevision {
  /** The ref's name as the caller gave it (`main`, `feat/orders`). */
  ref: string;
  /** The commit's full hash. */
  commit: string;
}

/** Whether the check passes: the pull request can't merge while it is `failed`. */
export type ReviewOutcome = 'passed' | 'failed';

/** What `reviewRecordOf` is given. */
export interface ReviewInput {
  /** The version of bfloo that ran, as the `program` area has it (that area is not imported). */
  version: string;
  /** The pull request's base. */
  base: ReviewRevision;
  /** The pull request's head. */
  head: ReviewRevision;
  /** The diff's changes, from `diffSnapshots`. */
  changes: Change[];
  /** The findings of those changes, from `findingsOf`. */
  findings: Finding[];
  /** The tables the base snapshot left out. */
  baseLeftOut: SnapshotLeftOut[];
  /** The tables the head snapshot left out. */
  headLeftOut: SnapshotLeftOut[];
}

/**
 * The record of one run. It holds no time: pure code has no clock, so a caller that wants one adds
 * it beside the record.
 */
export interface ReviewRecord {
  /** The record format's version (`FORMAT_VERSION`). */
  formatVersion: number;
  /** The version of bfloo that wrote the record. */
  bflooVersion: string;
  /** The pull request's base. */
  base: ReviewRevision;
  /** The pull request's head. */
  head: ReviewRevision;
  /** Every change between the two snapshots, in the diff's order. */
  changes: Change[];
  /** The destructive and risky steps among them, in the changes' order. */
  findings: Finding[];
  /** The tables either snapshot left out, de-duplicated and ordered by schema and name. */
  leftOut: SnapshotLeftOut[];
  /** How many findings have each severity; a severity with none is `0`. */
  counts: Record<FindingSeverity, number>;
  /** `failed` when a finding has a severity in `FAILING_SEVERITIES`, else `passed`. */
  outcome: ReviewOutcome;
}
