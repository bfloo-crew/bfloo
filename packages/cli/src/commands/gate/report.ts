// What `bfloo gate` shows, pure: the outcome and why, what was checked, the drift of the target in
// the words of a comparison of two databases (`review`'s `driftLine`), the findings in the words of
// `review`, what `--accept-danger` let through, then where the record was written. The unit spec
// checks it whole

import { asKey, asPath, say } from '@bfloo/words';

import { shortCommit } from '../../lib/git.ts';
import type { ExitCode, Line, Text } from '../../output/types.ts';
import { SEVERITIES, SHOWN_LEFT_OUT } from '../../review/constants.ts';
import { driftLine } from '../../review/drift-words.ts';
import { findingsDocsLine, leftOutLines } from '../../review/report-words.ts';
import type { GateRecord, ReviewRevision } from '../../review/types.ts';
import { SHOWN_DRIFT, SHOWN_FINDINGS } from './constants.ts';

// A side as a person reads it: its ref and its commit in the short form
function revisionText(revision: ReviewRevision): string {
  return `${revision.ref} (${shortCommit(revision.commit)})`;
}

// What the drift, changes and findings come to, in one line: `Drift: 1. Changes: 3. Findings: ...`
function countsLine(record: GateRecord): string {
  const counts = SEVERITIES.map((severity) => `${severity} ${record.counts[severity]}`);
  return `Drift: ${record.drift.length}. Changes: ${record.changes.length}. Findings: ${counts.join(', ')}.`;
}

// Why the gate blocks, a line for each reason; one line saying nothing blocks when it passes
function reasonLines(record: GateRecord): Line[] {
  // 1. A pass
  if (record.outcome === 'passed') {
    return [['Nothing blocks this deploy.']];
  }

  // 2. Drift, which no switch lets through
  const lines: Line[] = [];
  if (record.drift.length > 0) {
    lines.push([
      `Blocked: the target differs from what ${record.base.ref} deploys. Nothing lets drift through; put the target right, or deploy what it holds.`
    ]);
  }

  // 3. Danger findings not accepted
  const refused = record.counts.danger - record.accepted.length;
  if (refused > 0) {
    lines.push(
      say`Blocked: ${String(refused)} danger ${refused === 1 ? 'finding' : 'findings'}. ${asKey('--accept-danger')}, set only in a job a person approved, lets them through.`
    );
  }
  return lines;
}

/**
 * Renders what a gate found as a person reads it in a terminal: the outcome and why, the target's
 * environment and the two commits, the counts, the drift as one line for each difference, such as
 * `Column ... exists only on the target (`text`).`, `Table ... is missing on the target.` or
 * `Column ... differs: ...` (the first {@link SHOWN_DRIFT}, the rest counted) under `The target
 * differs from what <base> deploys:`, each finding as `severity: sentence (code)` (the
 * first {@link SHOWN_FINDINGS}, the rest counted; an accepted danger marked as such) and, when
 * there is any, the line that says where each is told, the tables left
 * out (the first {@link SHOWN_LEFT_OUT}, the rest counted), what
 * `--accept-danger` let through said plainly, and where the record was written.
 *
 * @param record - The gate record.
 * @param written - The path the record was written to; left out when it was not.
 * @returns The lines to print.
 */
export function renderGate(record: GateRecord, written?: string): Text {
  // 1. The outcome and why, what was checked, and the counts
  const lines: Line[] = [
    [{ text: `bfloo gate: ${record.outcome}`, style: 'heading' }],
    ...reasonLines(record),
    [
      `Checked the ${record.environment} database against ${revisionText(record.base)}, deploying ${revisionText(record.head)}.`
    ],
    [countsLine(record)],
    []
  ];

  // 2. The drift
  if (record.drift.length > 0) {
    lines.push([`The target differs from what ${record.base.ref} deploys:`]);
    for (const change of record.drift.slice(0, SHOWN_DRIFT)) {
      lines.push([`  ${driftLine(change)}`]);
    }
    const moreDrift = record.drift.length - SHOWN_DRIFT;
    if (moreDrift > 0) {
      lines.push([`  And ${moreDrift} more ${moreDrift === 1 ? 'difference' : 'differences'}.`]);
    }
    lines.push([]);
  }

  // 3. The findings, or why there are none; an accepted danger is marked
  if (record.findings.length === 0) {
    lines.push([
      record.changes.length === 0 ? 'No schema changes.' : 'No destructive or risky steps found.'
    ]);
  }
  for (const finding of record.findings.slice(0, SHOWN_FINDINGS)) {
    const mark = record.accepted.includes(finding)
      ? `${finding.severity} (accepted)`
      : finding.severity;
    lines.push([`${mark}: ${finding.sentence} (${finding.code})`]);
  }
  const more = record.findings.length - SHOWN_FINDINGS;
  if (more > 0) {
    lines.push([`And ${more} more ${more === 1 ? 'finding' : 'findings'}.`]);
  }
  if (record.findings.length > 0) lines.push([findingsDocsLine()]);

  // 4. The tables left out, as the review's comment tells them
  lines.push(...leftOutLines(record.leftOut, SHOWN_LEFT_OUT));

  // 5. What --accept-danger accepted, said plainly: let through when the gate passes, but not
  // when drift (which it never accepts) still blocks
  if (record.accepted.length > 0) {
    const count = record.accepted.length;
    const noun = `danger ${count === 1 ? 'finding' : 'findings'}`;
    lines.push(
      [],
      record.outcome === 'passed'
        ? say`${asKey('--accept-danger')} let ${String(count)} ${noun} through; the approval of the job that set it stands for them.`
        : say`${asKey('--accept-danger')} accepted ${String(count)} ${noun}, but the drift above still blocks this deploy.`
    );
  }

  // 6. Where the record was written
  return written === undefined
    ? lines
    : [...lines, [], say`Wrote the record to ${asPath(written)}.`];
}

/**
 * The code a gate ends with: `1` when it blocked, else `0`.
 *
 * @param record - The gate record.
 * @returns The exit code.
 */
export function exitCodeOf(record: GateRecord): ExitCode {
  return record.outcome === 'blocked' ? 1 : 0;
}
