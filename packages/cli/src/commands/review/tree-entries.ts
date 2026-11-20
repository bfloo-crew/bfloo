// The rows of a review's tree: each finding or change with where it sits, its mark or sign and its
// words, in the order the terminal shows them

import type { Change } from '../../diff/types.ts';
import type { Finding, FindingSeverity } from '../../findings/types.ts';
import type { MarkName } from '../../output/types.ts';
import { changeParts } from '../../review/change-parts.ts';
import { SEVERITIES } from '../../review/constants.ts';
import { findingParts } from '../../review/finding-parts.ts';
import type { TreeEntry } from './grouped-tree.ts';

// The mark of each severity: a danger fails, a warning warns, a note is information
const MARK_OF: Record<FindingSeverity, MarkName> = {
  danger: 'fail',
  warning: 'warn',
  note: 'note'
};

// How grave a severity is: its place in `SEVERITIES`, the gravest first
function rankOf(severity: FindingSeverity): number {
  return SEVERITIES.indexOf(severity);
}

// A finding as a row with the place it sits and its rank
interface RankedEntry {
  entry: TreeEntry;
  rank: number;
  at: number;
}

// A group of rows: where it first appeared, and its gravest row's rank
interface RankedGroup {
  rows: RankedEntry[];
  rank: number;
  at: number;
}

/**
 * The rows of the findings, in the order the terminal shows them: grouped by table (an enum
 * type's findings under the type), the tables holding a danger first, then a warning, then those
 * with only notes, and within a table the gravest first; ties keep the diff's order, which is the
 * findings' own.
 *
 * @param findings - The findings of a record, in the diff's order.
 * @returns The rows, each group's rows together.
 */
export function findingEntries(findings: readonly Finding[]): TreeEntry[] {
  // 1. Each finding as a row, in its group
  const groups = new Map<string, RankedGroup>();
  findings.forEach((finding, at) => {
    const { group, object, predicate } = findingParts(finding);
    const entry: TreeEntry = {
      group,
      object,
      mark: MARK_OF[finding.severity],
      text: [predicate],
      code: finding.code
    };
    const ranked: RankedEntry = { entry, rank: rankOf(finding.severity), at };
    const key = `${group.kind}:${group.name}`;
    const known = groups.get(key);
    if (known === undefined) {
      groups.set(key, { rows: [ranked], rank: ranked.rank, at });
    } else {
      known.rows.push(ranked);
      known.rank = Math.min(known.rank, ranked.rank);
    }
  });

  // 2. The groups with the gravest first, and the rows in each the same way; the sort is stable,
  // so what is equally grave stays in the diff's order
  return [...groups.values()]
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .flatMap(({ rows }) =>
      [...rows].sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ entry }) => entry)
    );
}

/**
 * The rows of the changes, in the diff's order, each with its sign and a few words.
 *
 * @param changes - The changes of a record.
 * @returns The rows.
 */
export function changeEntries(changes: readonly Change[]): TreeEntry[] {
  return changes.map((change) => {
    const { group, object, sign, text } = changeParts(change);
    return { group, object, sign, text: [text] };
  });
}
