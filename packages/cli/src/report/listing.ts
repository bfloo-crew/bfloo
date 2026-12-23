// What a report lists as a tree: the first rows, grouped by table, and how many more the record
// holds, with the option that writes it

import { asCommand } from '@bfloo/words';

import { asDim } from '../output/spans.ts';
import { tree } from '../output/tree.ts';
import type { Line } from '../output/types.ts';
import { RECORD_FLAG } from './constants.ts';
import { groupedTree, type TreeEntry } from './grouped-tree.ts';
import { wordFor } from './plural.ts';

/**
 * The rows of a report as a tree of tables, the first `shown` of them, and a dim line saying how
 * many more there are and how to see them (as of 2026-12-23), as the record holds them all and a
 * run writes it only when asked: `and 14 more findings: --record <file> writes them all`, the
 * option marked as a command. `review` and `gate` both have the option. A run that writes the
 * record has no option left to name, and the line says `and 14 more findings: the record holds
 * them all`, all dim.
 *
 * @param entries - The rows, in the order to show them.
 * @param shown - The most rows to list.
 * @param noun - What a row is, in the singular: `finding`, `change` or `difference`.
 * @param recorded - Whether the run writes the record; left out: it does not.
 * @returns The lines; none for no rows.
 */
export function listed(
  entries: readonly TreeEntry[],
  shown: number,
  noun: string,
  recorded: boolean = false
): Line[] {
  // 1. The first rows as a tree
  const lines = tree(groupedTree(entries.slice(0, shown)));

  // 2. A line for the rest: the count dim, then, when the record is written, that it holds them
  // all, else the option as a command and what it does dim
  const more = entries.length - shown;
  if (more > 0) {
    const count = `and ${more} more ${wordFor(more, noun)}: `;
    lines.push(
      recorded
        ? [asDim(`${count}the record holds them all`)]
        : [asDim(count), asCommand(RECORD_FLAG), asDim(' <file> writes them all')]
    );
  }
  return lines;
}
