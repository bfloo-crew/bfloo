// The nodes of one kind found in a parsed tree at any depth, a node's whole-number field, its
// arguments, and the values a value holds directly (as of 2026-12-20)

import { describe, expect, test } from 'bun:test';

import { argumentsOf, childrenOf, integerField, nodesTagged } from './find-nodes.ts';
import { parseNodeTree } from './parse.ts';
import type { NodeValue, TreeNode } from './types.ts';

// A text parsed as a tree, or the test fails
function treeOf(text: string): NodeValue {
  const parsed = parseNodeTree(text);
  if ('problem' in parsed) throw new Error(`Expected a tree: ${parsed.problem}`);
  return parsed.tree;
}

// A text parsed as one node, or the test fails
function nodeOf(text: string): TreeNode {
  const tree = treeOf(text);
  if (tree.kind !== 'node') throw new Error('Expected a node');
  return tree;
}

// The tags of the arguments of a node, `list` or the kind for a value that is no node
function argumentTags(node: TreeNode): string[] {
  return argumentsOf(node).map((arg) => (arg.kind === 'node' ? arg.tag : arg.kind));
}

// The values a node's field holds directly, none when the node lacks the field
function fieldChildren(node: TreeNode, name: string): readonly NodeValue[] {
  const value = node.fields.get(name);
  return value === undefined ? [] : childrenOf(value);
}

describe('integerField', () => {
  test('reads a whole number written without quotes, negative ones too', () => {
    const node = nodeOf('{OPEXPR :opno 551 :location -1}');

    expect(integerField(node, 'opno')).toBe(551);
    expect(integerField(node, 'location')).toBe(-1);
  });

  test('reads nothing from a missing field, a word, a string in quotes or a list', () => {
    const node = nodeOf('{OPEXPR :flag true :text "12" :args ({CONST :constisnull true})}');

    expect(integerField(node, 'opno')).toBeUndefined();
    expect(integerField(node, 'flag')).toBeUndefined();
    expect(integerField(node, 'text')).toBeUndefined();
    expect(integerField(node, 'args')).toBeUndefined();
  });
});

describe('childrenOf', () => {
  test('lists the fields of a node and the items of a list, and none for a leaf', () => {
    const node = nodeOf('{FUNCEXPR :funcid 870 :args ({CONST :constisnull true})}');
    const list = treeOf('({CONST :constisnull true} {CONST :constisnull false})');

    expect(childrenOf(node)).toHaveLength(2);
    expect(childrenOf(list)).toHaveLength(2);
    expect(fieldChildren(nodeOf('{CONST :constisnull true}'), 'constisnull')).toEqual([]);
  });
});

describe('argumentsOf', () => {
  test('lists the items of the args list in order', () => {
    const node = nodeOf('{OPEXPR :opno 551 :args ({CONST :consttype 23} {VAR :varattno 1})}');

    expect(argumentTags(node)).toEqual(['CONST', 'VAR']);
  });

  test('lists none for a node with no args list', () => {
    expect(argumentsOf(nodeOf('{CONST :consttype 23}'))).toEqual([]);
  });
});

describe('nodesTagged', () => {
  const TAGS = new Set(['OPEXPR', 'FUNCEXPR']);

  test('finds a node inside another one of the tags, at any depth', () => {
    const tree = treeOf(
      '{OPEXPR :opno 1 :args ({FUNCEXPR :funcid 2 :args ({OPEXPR :opno 3 :args ({VAR :varattno 1})})} {CONST :consttype 23})}'
    );

    const found = nodesTagged(tree, TAGS);

    expect(found.map((node) => node.tag).toSorted()).toEqual(['FUNCEXPR', 'OPEXPR', 'OPEXPR']);
  });

  test('finds the nodes of a list of expressions, and none when no node has the tag', () => {
    const list = treeOf('({OPEXPR :opno 1 :args ()} {OPEXPR :opno 2 :args ()})');

    expect(nodesTagged(list, TAGS)).toHaveLength(2);
    expect(nodesTagged(list, new Set(['VAR']))).toEqual([]);
  });

  test('walks a tree as deep as the parser allows', () => {
    const deep = `${'{OPEXPR :args ('.repeat(900)}{VAR :varattno 1}${')}'.repeat(900)}`;

    expect(nodesTagged(treeOf(deep), TAGS)).toHaveLength(900);
  });
});
