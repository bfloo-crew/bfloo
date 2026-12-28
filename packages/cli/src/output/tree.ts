// What belongs to something, drawn as a tree: a table and its columns, an environment and its
// databases. A wrapped text carries on under itself with the branch kept, so a wrapped line never
// looks like a new item

import { continuation, displayWidth, HANG, printableLine, RIGHT } from '@bfloo/terminal';
import { asName } from '@bfloo/words';

import { COLUMN_GAP, MARK_SLOT_WIDTH, TREE_BRANCHES } from './constants.ts';
import { asCode, asDim, mark } from './spans.ts';
import type { Line, MarkName, Span } from './types.ts';

/** One node of a {@link tree}: a thing, what is said of it, and what belongs to it. */
export interface TreeNode {
  /** The mark before its name; left out: none (its siblings' names still line up). */
  mark?: MarkName;
  /** Its name, shown bold and never broken; one line. */
  name: string;
  /**
   * How its name is shown instead of bold, when it is a thing with a look of its own, such as an
   * environment variable's (`asVariable`); its text must be {@link name}, which sets the column
   * widths. Left out: bold.
   */
  nameSpan?: Span;
  /**
   * Its version, drawn dim after its name (`pg 8.23.1`), for a thing that has one; it counts in the
   * column widths. Left out: none.
   */
  version?: string;
  /**
   * How many things are under it, drawn plain in parentheses after its bold name (`auth (2)`),
   * for a root that counts what it holds; it counts in the column widths. Left out: none.
   */
  count?: number;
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

// The version a node carries, as it is drawn after its name: a space and the version, nothing for a
// node with none
function versionText({ version }: TreeNode): string {
  return version === undefined ? '' : ` ${version}`;
}

// The count a node carries, as it is drawn after its name: a space and the number in parentheses,
// nothing for a node with none
function countText({ count }: TreeNode): string {
  return count === undefined ? '' : ` (${count})`;
}

// The columns a node's name takes with its version and its count, which its siblings' texts line
// up after
function headWidth(node: TreeNode): number {
  return shownWidth(node.name) + shownWidth(versionText(node)) + countText(node).length;
}

/**
 * How a {@link tree} lines up the texts after its names:
 *
 * | Alignment  | The texts of a node start where                                         |
 * | ---------- | ----------------------------------------------------------------------- |
 * | `siblings` | Its siblings' do: each parent's children padded to their widest name    |
 * | `depth`    | Every node's at its depth does, whatever its parent: a column per level |
 * | `tree`     | Every node's does, at whatever depth: one column (as of 2026-12-28)     |
 *
 * `depth` suits a short list under each of a few parents, such as an environment's databases;
 * `tree` one whose texts all say the same kind of thing, such as a licence, the roots' too;
 * `siblings` a long one, where one long name would push every other parent's texts away.
 */
export type TreeAlignment = 'siblings' | 'depth' | 'tree';

// How the names at a level are laid out: the widest name, and whether any has a mark
interface Columns {
  nameWidth: number;
  marked: boolean;
}

// What a level of the tree needs to draw each of its nodes: the guides in front of it (what the
// levels above it leave in the margin), its columns, how deep it is, and, for `depth` and `tree`
// alignment, the columns of every depth
interface Level extends Columns {
  lead: string;
  root: boolean;
  depth: number;
  byDepth: readonly Columns[] | undefined;
}

// The columns of the nodes given, padded to their widest name
function columnsOf(nodes: readonly TreeNode[]): Columns {
  return {
    nameWidth: Math.max(0, ...nodes.map(headWidth)),
    marked: nodes.some((node) => node.mark !== undefined)
  };
}

// The columns of every depth of a tree, from its roots down, each over every node at that depth
function columnsByDepth(nodes: readonly TreeNode[]): Columns[] {
  // 1. Nothing at this depth: no columns, and none below
  if (nodes.length === 0) {
    return [];
  }

  // 2. This depth's columns, then those of the depths under it, over all their nodes together
  return [columnsOf(nodes), ...columnsByDepth(nodes.flatMap(({ children = [] }) => children))];
}

// The columns of every depth of a tree whose texts all start in one column: each depth's names are
// padded by as much more as its branches take less room than the deepest ones
function columnsOfTree(nodes: readonly TreeNode[]): Columns[] {
  const indent = (depth: number) => depth * TREE_BRANCHES.middle.length;
  const depths = columnsByDepth(nodes);
  const widest = Math.max(0, ...depths.map(({ nameWidth }, depth) => indent(depth) + nameWidth));
  const marked = depths.some((columns) => columns.marked);
  return depths.map((_, depth) => ({ nameWidth: widest - indent(depth), marked }));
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
  const padding = ' '.repeat(level.nameWidth - headWidth(node) + COLUMN_GAP);
  const own: Line = [
    ...carried,
    ...(level.root ? [] : [asDim(`${level.lead}${branch}`)]),
    ...slot,
    node.nameSpan ?? asName(node.name),
    ...(node.version === undefined ? [] : [asDim(versionText(node))]),
    ...(node.count === undefined ? [] : [countText(node)]),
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

  // 4. What belongs to it, drawn with its guide in the margin, one level deeper
  const children = drawLevel(node.children ?? [], guide, level.depth + 1, level.byDepth);
  return [own, ...after, ...children];
}

// A level of nodes, padded to the longest name among them, or as wide as its depth's columns are when
// the tree is aligned by depth or as a whole
function drawLevel(
  nodes: readonly TreeNode[],
  lead: string,
  depth: number,
  byDepth: readonly Columns[] | undefined
): Line[] {
  const level: Level = {
    lead,
    root: depth === 0,
    depth,
    byDepth,
    ...(byDepth?.[depth] ?? columnsOf(nodes))
  };
  return nodes.flatMap((node, index) => nodeLines(node, index === nodes.length - 1, level));
}

/**
 * Draws nodes as a tree, a root at the margin and what belongs to it under it with `├─ ` and
 * `└─ `, its children's own children indented under `│  ` or spaces:
 *
 * - a node's line is its mark (when it has one), its name in bold, its version, dim, and its count
 *   in parentheses (each when it has one: `pg 8.23.1`, `auth (2)`), its text, and at the right edge
 *   its code, dim (`RIGHT`: after two spaces where it doesn't fit, or in a pipe);
 * - the names of siblings are padded to the longest, as a terminal draws them (a wide character
 *   two columns), so their texts start in one column, and marks make room in that column for
 *   siblings that have none; aligned by `depth`, every node at a depth is padded alike, whatever
 *   its parent, and by `tree` every node's text starts in one column ({@link TreeAlignment});
 * - a text that wraps goes on under itself, the branch's `│` kept where more follow it, and the
 *   lines after a node (`after`) start in the same column as its text;
 * - it never sorts: the order given is the order drawn.
 *
 * @param nodes - The roots, in the order to draw them.
 * @param alignment - Whose names a node's is padded with: its siblings', its whole depth's or the
 * whole tree's; left out: its siblings'.
 * @returns The lines, none for no nodes.
 */
export function tree(nodes: readonly TreeNode[], alignment: TreeAlignment = 'siblings'): Line[] {
  const columns = {
    siblings: () => undefined,
    depth: () => columnsByDepth(nodes),
    tree: () => columnsOfTree(nodes)
  };
  return drawLevel(nodes, '', 0, columns[alignment]());
}
