// The shape of a review record: what one run of the gate found in a pull request. Plain data only
// (strings, numbers, booleans, null, arrays and objects), as the record is JSON underneath and the
// hosted app takes it; the comment and the job summary are rendered from it. The fields here are
// camelCase, as the code's are; the JSON's keys are snake_case (`formatVersion` is
// `format_version`), made once at the edge by `recordJson` (`record-json.ts`), so `--json` and
// `--record` never show a camelCase key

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

/** What a record adds to each finding: the words a person reads and where the page tells it. */
export interface FindingWords {
  /**
   * The sentence the comment and the record tell the finding in, as `findingSentence` tells it,
   * every name in a code span. The review's terminal text tells it in two parts instead
   * (`findingParts`, as of 2026-11-20); the gate's still prints this sentence.
   */
  sentence: string;
  /** The link to the finding's section of the findings page, from `findingDocs`. */
  docs: string;
}

/** A finding as a record holds it: the finding and its `sentence` and `docs`. */
export type RecordFinding = Finding & FindingWords;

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

/** Whether a deploy may go on: `bfloo gate` blocks it on drift or on a danger finding. */
export type GateOutcome = 'passed' | 'blocked';

/** What `gateRecordOf` is given: a review's input, plus the drift and whether danger is accepted. */
export interface GateInput extends ReviewInput {
  /** The differences between what the base deploys and the target, from `diffSnapshots`. */
  drift: Change[];
  /** Whether `--accept-danger` was given: danger findings are let through. */
  acceptDanger: boolean;
  /** The tables the target's snapshot left out. */
  targetLeftOut: SnapshotLeftOut[];
  /** The config's environment whose database is the target. */
  environment: string;
}

/**
 * The record of one gate run: the review record's fields (the base is the commit deployed, as
 * given, and the changes and findings are those of base to head), plus the drift of the target and
 * what was accepted, and a gate's own outcome (as of 2026-11-12). It holds no time, as the review
 * record, and its JSON has snake_case keys as the review record's.
 */
export interface GateRecord extends Omit<ReviewRecord, 'outcome'> {
  /** The config's environment whose database was the target; never its address. */
  environment: string;
  /**
   * What differs between the database the base's migrations make and the target, as `base` to
   * `target` changes, by name; none when the target is what the base deploys.
   */
  drift: Change[];
  /** The danger findings `--accept-danger` let through; none without it. */
  accepted: RecordFinding[];
  /** `blocked` when there is drift or an unaccepted finding that fails the check, else `passed`. */
  outcome: GateOutcome;
}

/**
 * The record of one run. It holds no time: pure code has no clock, so a caller that wants one adds
 * it beside the record. Its fields are camelCase here; in the JSON of `--json` and `--record` every
 * key, nested ones too, is snake_case (`format_version`, `bfloo_version`, `left_out`), through
 * `recordJson`, and the format version stays 1 as nothing was published with the camelCase keys
 * (as of 2026-11-19).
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
  /**
   * The destructive and risky steps among them, in the changes' order, each with its `sentence`
   * and `docs` link.
   */
  findings: RecordFinding[];
  /** The tables either snapshot left out, de-duplicated and ordered by schema and name. */
  leftOut: SnapshotLeftOut[];
  /** How many findings have each severity; a severity with none is `0`. */
  counts: Record<FindingSeverity, number>;
  /** `failed` when a finding has a severity in `FAILING_SEVERITIES`, else `passed`. */
  outcome: ReviewOutcome;
}
