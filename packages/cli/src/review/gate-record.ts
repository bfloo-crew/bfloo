// The gate record built from a run's inputs: the review record's fields, the drift, what was
// accepted and the gate's outcome

import { FAILING_SEVERITIES } from './constants.ts';
import { reviewRecordOf } from './record.ts';
import type { GateInput, GateRecord } from './types.ts';

/**
 * Builds the record of one gate run. The review record's parts (counts, the merged left-out list)
 * are made as a review makes them, with the target's left-out tables beside the base's. The gate
 * is `blocked` when the target has drifted from what the base deploys, or when a finding has a
 * severity that fails the check and `--accept-danger` was not given; drift is never accepted.
 *
 * @param input - The run's version, revisions, changes, findings, drift and left-out lists.
 * @returns The record, plain data that survives `JSON.stringify` and `JSON.parse` unchanged.
 */
export function gateRecordOf(input: GateInput): GateRecord {
  // 1. The review's record, with the target's left-out tables merged in
  const { outcome: reviewed, ...record } = reviewRecordOf({
    ...input,
    baseLeftOut: [...input.baseLeftOut, ...input.targetLeftOut]
  });

  // 2. The findings that fail the check, let through only on request
  const failing = record.findings.filter((found) => FAILING_SEVERITIES.includes(found.severity));
  const accepted = input.acceptDanger ? failing : [];

  // 3. Blocked by drift, or by what fails the check and was not accepted
  const blocked = input.drift.length > 0 || (reviewed === 'failed' && !input.acceptDanger);
  return {
    ...record,
    environment: input.environment,
    drift: input.drift,
    accepted,
    outcome: blocked ? 'blocked' : 'passed'
  };
}
