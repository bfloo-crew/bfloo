// The gate record built from a run's inputs: the review record's fields, the drift, what was
// counted of the target for each finding and the gate's outcome

import { FAILING_SEVERITIES } from './constants.ts';
import { countsOf, reviewRecordOf } from './record.ts';
import type { GateFinding, GateInput, GateRecord } from './types.ts';

/**
 * Builds the record of one gate run. The review record's parts (counts, the merged left-out list)
 * are made as a review makes them, with the target's left-out tables beside the deployed
 * commit's. The dangers the project's file accepts are accepted `by: 'file'`, with their entries,
 * even when `--accept-danger` was given; the flag accepts the other findings that fail the check,
 * `by: 'flag'`. The counts' `accepted` holds both. The gate is `blocked` when the target has
 * drifted from what the deployed commit makes, whatever is accepted, or when a finding has a
 * severity that fails the check and neither way accepts it. Each finding gets `rows`: what the run
 * counted of the target for it, or `null` when it counted nothing for it; a count never changes
 * the outcome.
 *
 * @param input - The run's version, revisions, changes, findings, accepted dangers, database,
 * drift, left-out lists, how it was made (`run`: its major always from the target's database, as
 * of 2026-11-30), the schemas compared, the references into the ones not and what was counted of
 * the target (`rows`, as of 2026-12-10).
 * @returns The record, plain data that survives `JSON.stringify` and `JSON.parse` unchanged.
 */
export function gateRecordOf(input: GateInput): GateRecord {
  // 1. The review's record, made with the commit deployed as its base and the target's left-out
  // tables merged in; its findings are accepted by the file alone, and its outcome is that of the
  // file alone. The format version and bfloo's version are taken out to be put before `deployed`,
  // which takes the place `base` has in a review's record
  const {
    outcome: reviewed,
    base: deployed,
    formatVersion,
    bflooVersion,
    ...record
  } = reviewRecordOf({
    ...input,
    base: input.deployed,
    baseLeftOut: [...input.baseLeftOut, ...input.targetLeftOut]
  });

  // 2. The findings that fail the check and the file did not accept, accepted by the flag when
  // it was given, each with what was counted of the target for it (by its place among the
  // findings, as the run keyed it), in the findings' order
  const findings = record.findings.map((found, place): GateFinding => {
    const failing = FAILING_SEVERITIES.includes(found.severity);
    const rows = input.rows.get(place) ?? null;
    return found.accepted === null && failing && input.acceptDanger
      ? { ...found, accepted: { by: 'flag' }, rows }
      : { ...found, rows };
  });

  // 3. Blocked by drift, or by what fails the check and the file did not accept, unless the flag
  // did
  const blocked = input.drift.length > 0 || (reviewed === 'failed' && !input.acceptDanger);
  return {
    formatVersion,
    bflooVersion,
    deployed,
    ...record,
    findings,
    counts: countsOf(findings),
    environment: input.environment,
    drift: input.drift,
    outcome: blocked ? 'blocked' : 'passed'
  };
}
