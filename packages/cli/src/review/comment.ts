// The pull request comment, in Markdown, rendered from a review record

import type { FindingSeverity } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { changeLine } from './change-words.ts';
import {
  BLOCK_RESERVE_CHARS,
  COMMENT_MARKER,
  COMMENT_MAX_CHARS,
  FAILING_SEVERITIES,
  SEVERITIES
} from './constants.ts';
import { findingSentence } from './finding-words.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode } from './names.ts';
import type { ReviewRecord, ReviewRevision } from './types.ts';

// The heading of each severity's group
const GROUP_HEADINGS: Record<FindingSeverity, string> = {
  danger: 'Danger',
  warning: 'Warnings',
  note: 'Notes'
};

// A pull request's side: its ref and the first seven characters of its commit, in code spans
function revisionText(revision: ReviewRevision): string {
  return `${inlineCode(revision.ref)} (${inlineCode(revision.commit.slice(0, 7))})`;
}

// The counts as one line: `danger: 1, warning: 0, note: 2`
function countsLine(record: ReviewRecord): string {
  return SEVERITIES.map((severity) => `${severity}: ${record.counts[severity]}`).join(', ');
}

// The line that stands for the items a cut list leaves out
function moreLine(count: number): string {
  return `- and ${count} more, see the review record`;
}

// How many leading items fit in the room, with space kept for the "more" line when some are cut
function fitCount(items: string[], room: number): number {
  // 1. Everything fits
  const total = items.reduce((sum, item) => sum + item.length + 1, 0);
  if (total <= room) return items.length;

  // 2. The leading items that fit beside the "more" line (counted for all items: never too short)
  const limit = room - moreLine(items.length).length - 1;
  let used = 0;
  let count = 0;
  for (const item of items) {
    used += item.length + 1;
    if (used > limit) break;
    count += 1;
  }
  return count;
}

// The items that fit in the room, then a "more" line for the rest when some were cut
function fitted(items: string[], room: number): string[] {
  const count = fitCount(items, room);
  if (count === items.length) return items;
  return [...items.slice(0, count), moreLine(items.length - count)];
}

// The room left for items in the comment so far, with the given number of collapsed blocks still
// to come kept back
function roomLeft(lines: string[], blocks: number): number {
  return COMMENT_MAX_CHARS - (lines.join('\n').length + 1) - blocks * BLOCK_RESERVE_CHARS;
}

// One severity's findings under its heading; nothing for a severity without any
function group(severity: FindingSeverity, entries: [FindingSeverity, string][]): string[] {
  const own = entries.filter(([found]) => found === severity).map(([, line]) => line);
  if (own.length === 0) return [];
  return [`### ${GROUP_HEADINGS[severity]}`, '', ...own, ''];
}

// The findings grouped by severity, the gravest first, cut to the room: the gravest are kept and
// the rest are counted in one line
function findingsLines(record: ReviewRecord, room: number): string[] {
  // 1. Each finding as a bullet, the gravest severity first (the order within one is kept)
  const entries = SEVERITIES.flatMap((severity) =>
    record.findings
      .filter((found) => found.severity === severity)
      .map((found): [FindingSeverity, string] => [severity, `- ${findingSentence(found)}`])
  );

  // 2. The bullets that fit, after the room the three headings may take
  const headings = SEVERITIES.reduce((sum, s) => sum + GROUP_HEADINGS[s].length + 6, 0);
  const count = fitCount(
    entries.map(([, line]) => line),
    room - headings
  );
  const kept = entries.slice(0, count);

  // 3. The groups, then the count of the findings cut
  const lines = SEVERITIES.flatMap((severity) => group(severity, kept));
  if (count < entries.length) lines.push(moreLine(entries.length - count), '');
  return lines;
}

// A left-out table's line: where it is and why bfloo did not compare it
function leftOutLine(item: SnapshotLeftOut): string {
  const table = tableCode(item);
  switch (item.why) {
    case 'bfloo':
      return `- ${table}: bfloo's own table.`;
    case 'extension':
      return `- ${table}: created by the extension ${inlineCode(item.extension)}.`;
    case 'bookkeeping':
      // `tool` is one string, naming every tool that shares the table's name
      return `- ${table}: named as a migration tool's own table (${inlineCode(item.tool)}).`;
  }
}

// A collapsed block: the summary line, a blank line (so the list renders as Markdown), the lines
function details(summary: string, lines: string[]): string[] {
  return ['<details>', `<summary>${summary}</summary>`, '', ...lines, '', '</details>', ''];
}

/**
 * Renders the pull request comment from a record. Its first line is `COMMENT_MARKER`, so a later
 * run edits this comment instead of adding another. Then a heading with the outcome, the two sides
 * compared and the counts; the findings grouped danger, warning, note, each a sentence; every
 * change in a collapsed block; and the tables left out in another. A record with no changes and
 * no findings says `No schema changes.`. Every name and type a team wrote is in a code span, so
 * none can break the comment or add HTML.
 *
 * The body stays within `COMMENT_MAX_CHARS`, as GitHub refuses a longer one. The marker, heading,
 * sides and counts always stay. The findings come first, the gravest first, and are cut if they
 * alone are too many; the changes and the left-out tables fill what room is left. A list that is
 * cut ends with `- and N more, see the review record`.
 *
 * @param record - The review record.
 * @returns The comment's Markdown, ending with a newline.
 */
export function commentOf(record: ReviewRecord): string {
  // 1. The marker, the heading with the outcome, and what was compared
  const lines = [COMMENT_MARKER, `## bfloo review: ${record.outcome}`, ''];
  lines.push(`Compared ${revisionText(record.base)} with ${revisionText(record.head)}.`, '');

  // 2. The findings, or why there are none (a record with findings is never told as no changes)
  const blocks = [record.changes, record.leftOut].filter((list) => list.length > 0).length;
  if (record.changes.length === 0 && record.findings.length === 0) {
    lines.push('No schema changes.', '');
  } else if (record.findings.length === 0) {
    lines.push('No destructive or risky steps found.', '');
  } else {
    lines.push(`Findings: ${countsLine(record)}.`, '');
    if (record.outcome === 'failed') {
      lines.push(
        `The check fails until the ${FAILING_SEVERITIES.join(' and ')} findings are fixed.`,
        ''
      );
    }
    lines.push(...findingsLines(record, roomLeft(lines, blocks)));
  }

  // 3. Every change, collapsed, as many as the room holds
  if (record.changes.length > 0) {
    const all = record.changes.map((change) => `- ${changeLine(change)}`);
    const shown = fitted(all, roomLeft(lines, blocks));
    lines.push(...details(`All changes (${record.changes.length})`, shown));
  }

  // 4. What the snapshots left out, collapsed, as many as the room holds
  if (record.leftOut.length > 0) {
    const out = record.leftOut.map(leftOutLine);
    const shown = fitted(out, roomLeft(lines, 1));
    const intro = ['bfloo did not compare these tables.', ''];
    lines.push(...details(`Left out (${record.leftOut.length})`, [...intro, ...shown]));
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
