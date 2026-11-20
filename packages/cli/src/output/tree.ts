// What belongs to something, drawn as a tree: a table and its columns, an environment and its
// databases. A wrapped text carries on under itself with the branch kept, so a wrapped line never
// looks like a new item

import { continuation, displayWidth, HANG, printableLine, RIGHT } from '@bfloo/terminal';

import { COLUMN_GAP, MARK_SLOT_WIDTH, TREE_BRANCHES } from './constants.ts';
import { asCode, asDim, asName, mark } from './spans.ts';
import type { Line, MarkName, Span } from './types.ts';

/** One node of a {@link tree}: a thing, what is said of it, and what belongs to it. */
export interface TreeNode {
  /** The mark before its name; left out: none (its siblings' names still line up). */
  mark?: MarkName;
  /** Its name, shown bold and never broken; one line. */
  name: string;
  /** What is said of it, which wraps under itself; left out: none. */
  text?: Line;
  /** A code at the line's right edge, dim, such as a finding's; left out: none. */
  code?: string;
  /** Lines under it, in the column its text starts at, such as a `Next:` hint; left out: none. */
  after?: readonly Line[];
  /** What belongs to it, drawn under it; left out: none. */
  children?: readonly TreeNode[];
}

// The columns a name is drawn in once made safe for a terminal (a control character shown as its
// code, a tab as a space), which a name taken from a database may hold
function shownWidth(name: string): number {
  return displayWidth(printableLine(name));
}

// What a level of the tree needs to draw each of its nodes: the guides in front of it (what the
// levels above it leave in the margin), its siblings' widest name, and whether they have marks
interface Level {
  lead: string;
  root: boolean;
  nameWidth: number;
  marked: boolean;
}

// The column a node's text starts at, counted from the end of its branch: its mark's slot, its
// name padded to the widest name, and the gap
function textOffset({ nameWidth, marked }: Level): number {
  return (marked ? MARK_SLOT_WIDTH : 0) + nameWidth + COLUMN_GAP;
}

// A guide as the lines under a node show it: dim where it holds a branch, as it is where it is
// only spaces (the continuation mark that keeps it on a wrapped line is added by `nodeLines`)
function guideSpans(guide: string): Span[] {
  return guide.includes('│') ? [asDim(guide)] : guide === '' ? [] : [guide];
}

// The lines of one node: its own line, the lines after it, then its children
function nodeLines(node: TreeNode, last: boolean, level: Level): Line[] {
  // 1. The branch it hangs from, and the guide its own lines and its children's carry on under:
  // a root has no branch, and its children start at its own column
  const branch = last ? TREE_BRANCHES.last : TREE_BRANCHES.middle;
  const guide = level.root
    ? ''
    : `${level.lead}${last ? TREE_BRANCHES.closed : TREE_BRANCHES.open}`;
  const carried = guide.includes('│') ? [continuation(guide)] : [];

  // 2. Its mark's slot, its name padded to its siblings' widest so the texts line up, and its text
  const slot = !level.marked
    ? []
    : node.mark === undefined
      ? [' '.repeat(MARK_SLOT_WIDTH)]
      : [mark(node.mark), ' '];
  const padding = ' '.repeat(level.nameWidth - shownWidth(node.name) + COLUMN_GAP);
  const own: Line = [
    ...carried,
    ...(level.root ? [] : [asDim(`${level.lead}${branch}`)]),
    ...slot,
    asName(node.name),
    ...(node.text === undefined || node.text.length === 0 ? [] : [padding, HANG, ...node.text]),
    ...(node.code === undefined ? [] : [RIGHT, asCode(node.code)])
  ];

  // 3. Each line after it, in the column its text starts at, led by the same continuation mark
  // as its own line so a wrapped one keeps the branch
  const after = (node.after ?? []).map((line): Line => [
    ...carried,
    ...guideSpans(guide),
    ' '.repeat(textOffset(level)),
    HANG,
    ...line
  ]);

  // 4. What belongs to it, drawn with its guide in the margin
  const children = drawLevel(node.children ?? [], guide);
  return [own, ...after, ...children];
}

// A level of nodes, the longest name found for all of them
function drawLevel(nodes: readonly TreeNode[], lead: string, root = false): Line[] {
  const level: Level = {
    lead,
    root,
    nameWidth: Math.max(0, ...nodes.map(({ name }) => shownWidth(name))),
    marked: nodes.some((node) => node.mark !== undefined)
  };
  return nodes.flatMap((node, index) => nodeLines(node, index === nodes.length - 1, level));
}

/**
 * Draws nodes as a tree, a root at the margin and what belongs to it under it with `├─ ` and
 * `└─ `, its children's own children indented under `│  ` or spaces:
 *
 * - a node's line is its mark (when it has one), its name in bold, its text, and at the right
 *   edge its code, dim (`RIGHT`: after two spaces where it doesn't fit, or in a pipe);
 * - the names of siblings are padded to the longest, as a terminal draws them (a wide character
 *   two columns), so their texts start in one column, and marks make room in that column for
 *   siblings that have none;
 * - a text that wraps goes on under itself, the branch's `│` kept where more follow it, and the
 *   lines after a node (`after`) start in the same column as its text;
 * - it never sorts: the order given is the order drawn.
 *
 * @param nodes - The roots, in the order to draw them.
 * @returns The lines, none for no nodes.
 */
export function tree(nodes: readonly TreeNode[]): Line[] {
  return drawLevel(nodes, '', true);
}
