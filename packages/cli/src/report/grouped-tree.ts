// What a review or a gate shows by table: findings, changes or drift, grouped under the table or
// enum type they belong to, as the output's tree draws them

import type { Words } from '@bfloo/words';

import type { TreeNode } from '../output/tree.ts';
import type { Line, MarkName } from '../output/types.ts';
import type { FindingGroup } from '../review/finding-parts.ts';
import type { RecordFinding } from '../review/types.ts';

/** One row of a report's tree: where it sits, and what is said of it. */
export interface TreeEntry {
  /** The table or enum type it belongs to. */
  group: FindingGroup;
  /** What it is about under the group; `null` for the group itself. */
  object: string | null;
  /** The mark before its name, for a finding or a difference; left out: none. */
  mark?: MarkName;
  /** The sign before its name, `+`, `-` or `~`, for a change; left out: none. */
  sign?: string;
  /** What is said of it. */
  text: Line;
  /** The code at the line's right edge, for a finding; left out: none. */
  code?: string;
  /**
   * The finding the row is about, as the record holds it, for a text that tells what is told of a
   * finding beyond the row's words (the pull request comment's accepted danger, as of
   * 2026-11-23); left out: a row of a change or a difference.
   */
  finding?: RecordFinding;
  /**
   * Notes under the row, in the column its text starts at, such as a near miss of a danger or the
   * age of the entry that accepted it (as of 2026-11-23), each a sentence of words, so the comment
   * can tell it in Markdown too; left out: none.
   */
  after?: readonly Words[];
}

// The name a group is shown by: a table as it is, an enum type after the word `type`
function groupName({ kind, name }: FindingGroup): string {
  return kind === 'type' ? `type ${name}` : name;
}

// A row's name as the tree shows it: the object, or the group when the row is about the group
// itself, after its sign when it has one
function shownName(entry: TreeEntry): string {
  const name = entry.object ?? groupName(entry.group);
  return entry.sign === undefined ? name : `${entry.sign} ${name}`;
}

// A row as a node, without what belongs to it
function nodeOf(entry: TreeEntry): TreeNode {
  return {
    ...(entry.mark === undefined ? {} : { mark: entry.mark }),
    name: shownName(entry),
    text: entry.text,
    ...(entry.code === undefined ? {} : { code: entry.code }),
    ...(entry.after === undefined ? {} : { after: entry.after })
  };
}

/**
 * Draws rows as a tree of tables: a table, or an enum type after the word `type`, is a root in the
 * order it first appears, and the rows about its columns, constraints, indexes or labels hang
 * under it in the order given. A row about the table or type itself is the root's own line, with
 * its mark or sign; a second such row, which a table rarely has, hangs under the root named as the
 * root is. It never sorts: the caller gives the order.
 *
 * @param entries - The rows, in the order to show them.
 * @returns The roots.
 */
export function groupedTree(entries: readonly TreeEntry[]): TreeNode[] {
  // 1. The rows of each group, the groups in the order they first appear
  const groups = new Map<string, TreeEntry[]>();
  for (const entry of entries) {
    const key = `${entry.group.kind}:${entry.group.name}`;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }

  // 2. Each group as a root: its first row about itself is its own line, the others and the rows
  // about what is under it are its children
  return [...groups.values()].flatMap((rows): TreeNode[] => {
    const [first] = rows;
    if (first === undefined) return [];
    const own = rows.find(({ object }) => object === null);
    const children = rows.filter((row) => row !== own).map(nodeOf);
    const root = own === undefined ? { name: groupName(first.group) } : nodeOf(own);
    return [children.length === 0 ? root : { ...root, children }];
  });
}
