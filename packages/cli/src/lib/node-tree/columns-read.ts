// The columns of the relation a parsed tree reads, found by walking every node for a variable
// (`VAR`) of the tree's own query level, with no table of nodes: which a tree's reader needs
// before it knows what the tree's column numbers mean (as of 2026-12-11)

import type { NodeValue, TreeNode } from './types.ts';

// The tag of the node that reads a column
const VARIABLE_TAG = 'VAR';

// The field of a variable that holds the column's attribute number, 0 for the whole row
const ATTRIBUTE_FIELD = 'varattno';

// The field of a variable that holds how many query levels up its relation is; 0 is the tree's own
const LEVEL_FIELD = 'varlevelsup';

/**
 * The columns a tree reads: the attribute numbers of the relation it belongs to, and whether it
 * reads the whole row, which reads every column.
 */
export interface ColumnsRead {
  /** The attribute numbers read by name (`varattno` above 0), each once, in ascending order. */
  attnums: number[];
  /** Whether a variable reads the whole row (`varattno` 0), so every column of the relation. */
  wholeRow: boolean;
}

// A whole number a node's field holds, or undefined when the field is missing or no whole number
function integerIn(node: TreeNode, name: string): number | undefined {
  const value = node.fields.get(name);
  if (value?.kind !== 'token' || value.quoted || !/^-?\d+$/.test(value.text)) return undefined;
  return Number(value.text);
}

// The values a value holds directly: a node's fields, a list's items; none for a leaf
function childrenOf(value: NodeValue): readonly NodeValue[] {
  if (value.kind === 'node') return [...value.fields.values()];
  return value.kind === 'list' ? value.items : [];
}

/**
 * Finds the columns of its own relation a parsed tree reads: every variable at the tree's own
 * query level (`varlevelsup` 0) gives its column's attribute number, or the whole row for the
 * number 0; a variable of an outer level reads another relation and is left out. The walk is
 * iterative, so a deep tree needs no stack, and reads no field but the two of a variable.
 *
 * @param tree - A parsed tree, such as an index's stored expressions or condition.
 * @returns The columns read; or the problem when a variable lacks a whole number in either field,
 * so no column list could be trusted.
 */
export function columnsReadBy(tree: NodeValue): ColumnsRead | { problem: string } {
  const attnums = new Set<number>();
  let wholeRow = false;

  // 1. Every value of the tree, each visited once
  const pending: NodeValue[] = [tree];
  for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
    // 2. A variable gives its column, when it is of the tree's own level
    if (value.kind === 'node' && value.tag === VARIABLE_TAG) {
      const attnum = integerIn(value, ATTRIBUTE_FIELD);
      const level = integerIn(value, LEVEL_FIELD);
      if (attnum === undefined || level === undefined) {
        return {
          problem: `a variable of the tree lacks a whole number in '${ATTRIBUTE_FIELD}' or '${LEVEL_FIELD}'`
        };
      }
      if (level === 0 && attnum === 0) wholeRow = true;
      if (level === 0 && attnum > 0) attnums.add(attnum);
    }

    // 3. Whatever the value holds
    pending.push(...childrenOf(value));
  }
  return { attnums: [...attnums].toSorted((a, b) => a - b), wholeRow };
}
