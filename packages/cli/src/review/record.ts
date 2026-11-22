// The review record built from a run's inputs: counts, the merged left-out list and the outcome

import { byBytes } from '../diff/order.ts';
import type { Finding, FindingSeverity } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { FAILING_SEVERITIES, FORMAT_VERSION } from './constants.ts';
import { findingDocs } from './finding-docs.ts';
import { findingSentence } from './finding-words.ts';
import type { RecordFinding, ReviewInput, ReviewRecord } from './types.ts';

// A left-out table as one key: its place, why, and the extension or tool named
function leftOutKey(item: SnapshotLeftOut): string {
  const detail =
    item.why === 'extension' ? item.extension : item.why === 'bookkeeping' ? item.tool : '';
  return JSON.stringify([item.namespace, item.name, item.why, detail]);
}

// Both snapshots' left-out lists as one: each table once, ordered by schema and then name
function mergedLeftOut(base: SnapshotLeftOut[], head: SnapshotLeftOut[]): SnapshotLeftOut[] {
  const byKey = new Map<string, SnapshotLeftOut>();
  for (const item of [...base, ...head]) {
    if (!byKey.has(leftOutKey(item))) byKey.set(leftOutKey(item), item);
  }
  return [...byKey.values()].sort(
    (a, b) => byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name)
  );
}

// A finding with the sentence a person reads and the link to its section of the findings page: the
// one place the sentence of a finding is made, for the record, the comment and the gate's text
function recordFindingOf(finding: Finding): RecordFinding {
  return { ...finding, sentence: findingSentence(finding), docs: findingDocs(finding.code) };
}

/**
 * Builds the record of one run: the pull request's two sides, every change as given, every finding
 * with its sentence and its link, what the snapshots left out, the findings counted by severity,
 * and the outcome.
 *
 * @param input - The run's version, revisions, changes, findings and left-out lists.
 * @returns The record, plain data that survives `JSON.stringify` and `JSON.parse` unchanged.
 */
export function reviewRecordOf(input: ReviewInput): ReviewRecord {
  // 1. The findings counted by severity
  const counts: Record<FindingSeverity, number> = { danger: 0, warning: 0, note: 0 };
  for (const found of input.findings) counts[found.severity] += 1;

  // 2. The outcome: failed when any severity that fails the check has a finding
  const failed = FAILING_SEVERITIES.some((severity) => counts[severity] > 0);

  // 3. The record
  return {
    formatVersion: FORMAT_VERSION,
    bflooVersion: input.version,
    base: input.base,
    head: input.head,
    changes: input.changes,
    findings: input.findings.map(recordFindingOf),
    leftOut: mergedLeftOut(input.baseLeftOut, input.headLeftOut),
    counts,
    outcome: failed ? 'failed' : 'passed'
  };
}
