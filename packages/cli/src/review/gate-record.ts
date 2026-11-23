// The gate record built from a run's inputs: the review record's fields, the drift, what was
// accepted and the gate's outcome

import { acceptedFinding } from './accepted.ts';
import { FAILING_SEVERITIES } from './constants.ts';
import { reviewRecordOf } from './record.ts';
import type { AcceptedFinding, GateInput, GateRecord } from './types.ts';

/**
 * Builds the record of one gate run. The review record's parts (counts, the merged left-out list)
 * are made as a review makes them, with the target's left-out tables beside the base's. The
 * dangers the project's file accepts are accepted `by: 'file'`, with their entries, even when
 * `--accept-danger` was given; the flag accepts the other findings that fail the check, `by:
 * 'flag'`. The gate is `blocked` when the target has drifted from what the base deploys, whatever
 * is accepted, or when a finding has a severity that fails the check and neither way accepts it.
 *
 * @param input - The run's version, revisions, changes, findings, accepted dangers, database,
 * drift and left-out lists.
 * @returns The record, plain data that survives `JSON.stringify` and `JSON.parse` unchanged.
 */
export function gateRecordOf(input: GateInput): GateRecord {
  // 1. The review's record, with the target's left-out tables merged in; its accepted findings
  // are those the file accepts, and its outcome is that of the file alone
  const { outcome: reviewed, ...record } = reviewRecordOf({
    ...input,
    baseLeftOut: [...input.baseLeftOut, ...input.targetLeftOut]
  });

  // 2. The findings that fail the check, accepted by the file or, on request, by the flag, in the
  // findings' order
  const accepted = record.findings.flatMap((found): AcceptedFinding[] => {
    const byFile = acceptedFinding(record.accepted, found);
    if (byFile !== undefined) return [byFile];
    const failing = FAILING_SEVERITIES.includes(found.severity);
    return failing && input.acceptDanger ? [{ ...found, by: 'flag' }] : [];
  });

  // 3. Blocked by drift, or by what fails the check and the file did not accept, unless the flag
  // did
  const blocked = input.drift.length > 0 || (reviewed === 'failed' && !input.acceptDanger);
  return {
    ...record,
    environment: input.environment,
    drift: input.drift,
    accepted,
    outcome: blocked ? 'blocked' : 'passed'
  };
}
