// The columns a parsed tree reads: variables of its own level by number, the whole row, a variable
// of an outer level left out, and a variable whose numbers cannot be read

import { describe, expect, test } from 'bun:test';

import { columnsReadBy } from './columns-read.ts';
import { parseNodeTree } from './parse.ts';
import type { NodeValue } from './types.ts';

// A variable as the server writes one, of the column and level given
function variable(attnum: number | string, level: number | string = 0): string {
  return `{VAR :varno 1 :varattno ${attnum} :vartype 25 :vartypmod -1 :varcollid 100 :varlevelsup ${level} :varnosyn 1 :varattnosyn 1 :location -1}`;
}

// A text parsed as a tree, or the test fails
function treeOf(text: string): NodeValue {
  const parsed = parseNodeTree(text);
  if ('problem' in parsed) throw new Error(`Expected a tree: ${parsed.problem}`);
  return parsed.tree;
}

describe('columnsReadBy', () => {
  test('finds the column of a variable inside a function call', () => {
    const tree = treeOf(`{FUNCEXPR :funcid 870 :args (${variable(2)})}`);

    expect(columnsReadBy(tree)).toEqual({ attnums: [2], wholeRow: false });
  });

  test('lists each column once, in ascending order, from every item of a list', () => {
    const tree = treeOf(
      `({OPEXPR :opno 98 :args (${variable(3)} ${variable(1)})} {FUNCEXPR :funcid 1 :args (${variable(3)})})`
    );

    expect(columnsReadBy(tree)).toEqual({ attnums: [1, 3], wholeRow: false });
  });

  test('says the whole row is read for the attribute number 0', () => {
    const tree = treeOf(`{FUNCEXPR :funcid 1 :args (${variable(0)})}`);

    expect(columnsReadBy(tree)).toEqual({ attnums: [], wholeRow: true });
  });

  test('leaves out a variable of an outer query level', () => {
    const tree = treeOf(`{FUNCEXPR :funcid 1 :args (${variable(4, 1)} ${variable(2)})}`);

    expect(columnsReadBy(tree)).toEqual({ attnums: [2], wholeRow: false });
  });

  test('reads no column from a tree with no variable', () => {
    expect(columnsReadBy(treeOf('{CONST :consttype 23 :constisnull true}'))).toEqual({
      attnums: [],
      wholeRow: false
    });
  });

  test('refuses a variable whose attribute number is no whole number', () => {
    const result = columnsReadBy(treeOf(`{FUNCEXPR :args (${variable('x')})}`));

    expect(result).toEqual({
      problem: "a variable of the tree lacks a whole number in 'varattno' or 'varlevelsup'"
    });
  });

  test('refuses a variable that lacks its level', () => {
    const result = columnsReadBy(treeOf('{VAR :varno 1 :varattno 2}'));

    expect(result).toEqual({
      problem: "a variable of the tree lacks a whole number in 'varattno' or 'varlevelsup'"
    });
  });
});
