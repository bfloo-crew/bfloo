// The review record built from a run's inputs: counts, the merged left-out list and the outcome

import type { Change } from '../diff/types.ts';
import type { Finding } from '../findings/types.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import { byBytes } from '../snapshot/order.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { changeSql } from './change-sql.ts';
import { FAILING_SEVERITIES, FORMAT_VERSION } from './constants.ts';
import { findingDocs } from './finding-docs.ts';
import { findingSentence } from './finding-words.ts';
import { majorOf } from './sql-steps.ts';
import type {
  FileAcceptance,
  RecordChange,
  RecordCounts,
  RecordFinding,
  ReviewInput,
  ReviewRecord,
  SqlContext
} from './types.ts';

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

// A change with the SQL that makes it, written from the two snapshots it comes from
function recordChangeOf(change: Change, context: SqlContext): RecordChange {
  return { ...change, sql: changeSql(change, context) };
}

// A finding with the sentence a person reads, the link to its section of the findings page and how
// it was accepted: the one place the sentence of a finding is made, for the record (the comment
// and the terminal's text tell a finding in parts, `findingParts`). The entry that accepts it is
// found among the input's by the finding's identity: the run's findings are the very objects
// `matchDangers` was given, and a finding has no key of its own that two findings never share.
// Its changes carry their SQL as the record's do, and its link opens the manual of the version
// that made the record (as of 2026-12-07)
function recordFindingOf(
  finding: Finding,
  acceptances: readonly FileAcceptance[] | undefined,
  context: SqlContext,
  version: string
): RecordFinding {
  const match = acceptances?.find((one) => one.finding === finding);
  return {
    ...finding,
    changes: finding.changes.map((change) => recordChangeOf(change, context)),
    sentence: findingSentence(finding),
    docs: findingDocs(finding.code, version),
    accepted: match === undefined ? null : { by: 'file', match: match.match, entry: match.entry }
  };
}

/**
 * The record's counts: the findings of each severity, and how many were accepted, however they
 * were.
 *
 * @param findings - The record's findings, each with how it was accepted.
 * @returns The counts; a count with none is `0`.
 */
export function countsOf(findings: readonly RecordFinding[]): RecordCounts {
  const counts: RecordCounts = { danger: 0, warning: 0, note: 0, accepted: 0 };
  for (const found of findings) {
    counts[found.severity] += 1;
    if (found.accepted !== null) counts.accepted += 1;
  }
  return counts;
}

/**
 * Builds the record of one run: the pull request's two sides, the database it checked and the
 * PostgreSQL version it was replayed on (`engineVersion`, as of 2026-11-23), whether the
 * repository has git submodules the replay did not check out (`submodules`, as of 2026-11-23),
 * how the run was made (`run`, as of 2026-11-30), every change as given with the SQL that makes it
 * (`sql`, as of 2026-11-30, written from the two snapshots), every finding with its
 * sentence, its link and how it was accepted (the entry of the file that accepts it, with whether
 * the entry is new), the schemas compared and not and the
 * references into the ones not (as of 2026-11-28), what the snapshots left out, what a
 * snapshot checks and does not check (`checked` and `notChecked`, as of 2026-11-23), the
 * findings counted by severity and the accepted ones counted, and the outcome. The counts hold
 * every finding, accepted or not; the outcome is `failed` only for a finding that fails the check
 * and is not accepted.
 *
 * @param input - The run's version, revisions, changes and the two snapshots they were diffed
 * from, findings, accepted dangers, database, how it was made and left-out lists.
 * @returns The record, plain data that survives `JSON.stringify` and `JSON.parse` unchanged.
 */
export function reviewRecordOf(input: ReviewInput): ReviewRecord {
  // 1. What the SQL of each change is written from: the snapshots and the server's major
  const context: SqlContext = { ...input.snapshots, major: majorOf(input.engineVersion) };

  // 2. The findings as the record holds them, each with how the file accepts it, if it does
  const findings = input.findings.map((found) =>
    recordFindingOf(found, input.accepted, context, input.version)
  );

  // 3. The outcome: failed when a finding of a severity that fails the check is not accepted
  const failed = findings.some(
    (found) => FAILING_SEVERITIES.includes(found.severity) && found.accepted === null
  );

  // 4. The record, each change with its SQL
  return {
    formatVersion: FORMAT_VERSION,
    bflooVersion: input.version,
    base: input.base,
    head: input.head,
    database: input.database ?? null,
    engineVersion: input.engineVersion,
    submodules: input.submodules,
    run: input.run,
    schemas: input.schemas,
    references: input.references,
    changes: input.changes.map((change) => recordChangeOf(change, context)),
    findings,
    leftOut: mergedLeftOut(input.baseLeftOut, input.headLeftOut),
    checked: SNAPSHOT_CHECKED.map((item) => item.name),
    notChecked: SNAPSHOT_NOT_CHECKED.map((item) => item.name),
    counts: countsOf(findings),
    outcome: failed ? 'failed' : 'passed'
  };
}
