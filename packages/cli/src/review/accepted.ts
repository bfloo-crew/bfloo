// Telling which finding of a record was accepted, and how: a record's accepted findings are copies
// of its findings with `by` (and an entry) added, so they are told apart by what a copy keeps

import type { Finding } from '../findings/types.ts';
import type { AcceptedFinding } from './types.ts';

/**
 * Whether two findings are the same finding: one is the other, or a copy of it that a record made
 * (`{ ...finding, sentence, docs }`, `{ ...finding, by }`), which keeps the same `changes` list. A
 * finding always comes from a change of its own, so no two findings of a run share a list; a spec
 * of `findingsOf` (`findings/rules.unit.spec.ts`) holds that invariant. A record read back from
 * JSON has lost this, and every renderer is given a record just made.
 *
 * @param a - A finding, or a record's copy of one.
 * @param b - Another.
 * @returns `true` when both are the one finding.
 */
export function isSameFinding(a: Finding, b: Finding): boolean {
  return a.changes === b.changes;
}

/**
 * How a finding was accepted, if it was.
 *
 * @param accepted - A record's accepted findings.
 * @param finding - A finding of the record.
 * @returns The accepted finding that is this one, which says `by` how; `undefined` when it was not
 * accepted.
 */
export function acceptedFinding(
  accepted: readonly AcceptedFinding[],
  finding: Finding
): AcceptedFinding | undefined {
  return accepted.find((one) => isSameFinding(one, finding));
}
