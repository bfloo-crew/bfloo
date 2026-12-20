// Finding the nodes of one kind in a parsed tree and reading the plain fields of a node, with no
// table of nodes: what a reader that looks for a call or an operator needs before it knows more of
// the tree (as of 2026-12-20)

import type { NodeValue, TreeNode } from './types.ts';

// The field of a call or an operator that holds its arguments
const ARGUMENTS_FIELD = 'args';

/**
 * Reads the whole number a node's field holds, written without quotes.
 *
 * @param node - A node of a parsed tree.
 * @param name - The field's name, without the colon.
 * @returns The number, or `undefined` when the field is missing or holds no whole number.
 */
export function integerField(node: TreeNode, name: string): number | undefined {
  const value = node.fields.get(name);
  if (value?.kind !== 'token' || value.quoted || !/^-?\d+$/.test(value.text)) return undefined;
  return Number(value.text);
}

/**
 * Lists the values a value holds directly: a node's fields, a list's items; none for a leaf.
 *
 * @param value - Any value of a parsed tree.
 * @returns Its children, in the order they were written.
 */
export function childrenOf(value: NodeValue): readonly NodeValue[] {
  if (value.kind === 'node') return [...value.fields.values()];
  return value.kind === 'list' ? value.items : [];
}

/**
 * Lists the arguments of a call or an operator: the items of its `args` list.
 *
 * @param node - A node of a parsed tree, such as `FUNCEXPR` or `OPEXPR`.
 * @returns The arguments in order; none when the node has no `args` list.
 */
export function argumentsOf(node: TreeNode): readonly NodeValue[] {
  const value = node.fields.get(ARGUMENTS_FIELD);
  return value?.kind === 'list' ? value.items : [];
}

/**
 * Finds every node of the given tags in a tree, at any depth, a node inside another one too. The
 * walk is iterative, so a deep tree needs no stack.
 *
 * @param tree - A parsed tree.
 * @param tags - The tags to find, in capitals (`OPEXPR`).
 * @returns The nodes found, each once.
 */
export function nodesTagged(tree: NodeValue, tags: ReadonlySet<string>): TreeNode[] {
  const found: TreeNode[] = [];
  const pending: NodeValue[] = [tree];
  for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
    if (value.kind === 'node' && tags.has(value.tag)) found.push(value);
    pending.push(...childrenOf(value));
  }
  return found;
}
