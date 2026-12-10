// Reading the text form of a stored tree: every form `outfuncs.c` writes, a byte written signed or
// unsigned, and a text that is no tree as a problem and never a throw

import { describe, expect, test } from 'bun:test';

import { MAX_LIST_DEPTH, MAX_TREE_DEPTH } from './constants.ts';
import { parseNodeTree } from './parse.ts';
import type {
  NodeValue,
  NumbersType,
  TreeDatum,
  TreeList,
  TreeNode,
  TreeNull,
  TreeNumbers,
  TreeToken
} from './types.ts';

// The text of a chain of `count` nodes, each the only argument of the one above it, as a long run
// of terms joined by an operator is written
function nestedNodes(count: number): string {
  return '{OPEXPR :args ('.repeat(count - 1) + '{VAR}' + ')}'.repeat(count - 1);
}

// A bare token as the reader gives it
function bare(text: string): TreeToken {
  return { kind: 'token', text, quoted: false };
}

// A token written in double quotes as the reader gives it
function quoted(text: string): TreeToken {
  return { kind: 'token', text, quoted: true };
}

// A node as the reader gives it: its fields in the order written
function node(tag: string, fields: [string, NodeValue][] = []): TreeNode {
  return { kind: 'node', tag, fields: new Map(fields) };
}

// A list as the reader gives it
function list(items: NodeValue[]): TreeList {
  return { kind: 'list', items };
}

// A list of numbers as the reader gives it
function numbers(type: NumbersType, values: readonly number[]): TreeNumbers {
  return { kind: 'numbers', type, values };
}

// A datum as the reader gives it
function datum(length: number, bytes: number[]): TreeDatum {
  return { kind: 'datum', length, bytes };
}

// NULL as the reader gives it
const NULL: TreeNull = { kind: 'null' };

describe('parseNodeTree', () => {
  describe('a node', () => {
    test('reads its tag and its fields in the order written', () => {
      const text = '{FUNCEXPR :funcid 870 :funcretset false :args <> :location -1}';

      expect(parseNodeTree(text)).toEqual({
        tree: node('FUNCEXPR', [
          ['funcid', bare('870')],
          ['funcretset', bare('false')],
          ['args', NULL],
          ['location', bare('-1')]
        ])
      });
    });

    test('reads a node with no field', () => {
      expect(parseNodeTree('{CASETESTEXPR}')).toEqual({ tree: node('CASETESTEXPR') });
    });

    test('reads nodes inside a list inside a node', () => {
      const text = '{OPEXPR :args ({VAR :varno 1} {CONST :constisnull true})}';

      expect(parseNodeTree(text)).toEqual({
        tree: node('OPEXPR', [
          [
            'args',
            list([
              node('VAR', [['varno', bare('1')]]),
              node('CONST', [['constisnull', bare('true')]])
            ])
          ]
        ])
      });
    });

    test('reads a list of nodes at the top, as a partition key is stored', () => {
      expect(parseNodeTree('({VAR :varno 1} {VAR :varno 2})')).toEqual({
        tree: list([node('VAR', [['varno', bare('1')]]), node('VAR', [['varno', bare('2')]])])
      });
    });
  });

  describe('a list', () => {
    test('reads an empty list', () => {
      expect(parseNodeTree('()')).toEqual({ tree: list([]) });
    });

    test('reads NULL, which is also how an empty list is written', () => {
      expect(parseNodeTree('<>')).toEqual({ tree: NULL });
    });

    test.each([
      { letter: 'i', type: 'int' as const, text: '(i 1 -2 30)', values: [1, -2, 30] },
      { letter: 'o', type: 'oid' as const, text: '(o 23 4294967295)', values: [23, 4294967295] },
      { letter: 'x', type: 'xid' as const, text: '(x 700)', values: [700] },
      { letter: 'b', type: 'bitmap' as const, text: '(b 1 5)', values: [1, 5] }
    ])('reads a list of numbers written with the letter $letter', ({ type, text, values }) => {
      expect(parseNodeTree(text)).toEqual({ tree: numbers(type, values) });
    });

    test('reads an empty list of numbers', () => {
      expect(parseNodeTree('(b)')).toEqual({ tree: numbers('bitmap', []) });
    });

    test('reads strings in a list', () => {
      expect(parseNodeTree('("a" "b")')).toEqual({ tree: list([quoted('a'), quoted('b')]) });
    });
  });

  describe('a token', () => {
    test.each([
      { form: 'a number', text: '42', expected: bare('42') },
      { form: 'a negative number', text: '-1', expected: bare('-1') },
      { form: 'true', text: 'true', expected: bare('true') },
      { form: 'false', text: 'false', expected: bare('false') },
      { form: 'a letter', text: 'r', expected: bare('r') }
    ])('reads $form as a bare token', ({ text, expected }) => {
      expect(parseNodeTree(text)).toEqual({ tree: expected });
    });

    test('reads a string in double quotes and takes the quotes off', () => {
      expect(parseNodeTree('"text"')).toEqual({ tree: quoted('text') });
    });

    test('reads an empty string', () => {
      expect(parseNodeTree('""')).toEqual({ tree: quoted('') });
    });

    test('keeps the character after a backslash, a blank or a bracket included', () => {
      expect(parseNodeTree('"a\\ b\\(c\\)\\{d\\}"')).toEqual({ tree: quoted('a b(c){d}') });
    });

    test('reads a backslash written twice as one', () => {
      expect(parseNodeTree('"a\\\\b"')).toEqual({ tree: quoted('a\\b') });
    });

    test('reads a bare token whose first character is protected by a backslash as bare', () => {
      expect(parseNodeTree('\\"x')).toEqual({ tree: bare('"x') });
    });

    test('reads a protected number as a word', () => {
      expect(parseNodeTree('{NAMEDARGEXPR :name \\12}')).toEqual({
        tree: node('NAMEDARGEXPR', [['name', bare('12')]])
      });
    });

    test('reads a newline or a tab between words as a blank', () => {
      expect(parseNodeTree('{A\n:b\t1}')).toEqual({ tree: node('A', [['b', bare('1')]]) });
    });
  });

  describe('a datum', () => {
    test('reads its length and its bytes', () => {
      expect(parseNodeTree('{CONST :constvalue 3 [ 1 2 3 ]}')).toEqual({
        tree: node('CONST', [['constvalue', datum(3, [1, 2, 3])]])
      });
    });

    test('keeps the length the text states when a value passed by value holds a whole word', () => {
      expect(parseNodeTree('4 [ 1 0 0 0 0 0 0 0 ]')).toEqual({
        tree: datum(4, [1, 0, 0, 0, 0, 0, 0, 0])
      });
    });

    test('reads a byte written signed and unsigned as the same byte', () => {
      const signed = parseNodeTree('4 [ -1 -128 127 0 ]');
      const unsigned = parseNodeTree('4 [ 255 128 127 0 ]');

      expect(signed).toEqual({ tree: datum(4, [255, 128, 127, 0]) });
      expect(unsigned).toEqual(signed);
    });

    test('reads a datum with no byte', () => {
      expect(parseNodeTree('0 [ ]')).toEqual({ tree: datum(0, []) });
    });

    test('reads a null constant as NULL, and the length of a value as a number elsewhere', () => {
      expect(parseNodeTree('{CONST :constlen 4 :constvalue <>}')).toEqual({
        tree: node('CONST', [
          ['constlen', bare('4')],
          ['constvalue', NULL]
        ])
      });
    });
  });

  describe('a text that is no tree', () => {
    test.each([
      { what: 'empty', text: '', problem: 'the text is empty' },
      { what: 'only blanks', text: ' \n\t ', problem: 'the text is empty' },
      {
        what: 'a node never closed',
        text: '{VAR :varno 1',
        problem: "the text ends inside the node 'VAR'"
      },
      {
        what: 'a node with no tag',
        text: '{}',
        problem: 'a node has no tag'
      },
      {
        what: 'a node with a field that has no colon',
        text: '{VAR varno 1}',
        problem:
          "'varno' is no field of the node 'VAR' at character 6: a field is written with a colon before its name"
      },
      {
        what: 'a node with a field that has no name',
        text: '{VAR : 1}',
        problem:
          "':' is no field of the node 'VAR' at character 6: a field is written with a colon before its name"
      },
      {
        what: 'a node that writes a field twice',
        text: '{VAR :varno 1 :varno 2}',
        problem: "the node 'VAR' writes its field 'varno' twice"
      },
      {
        what: 'a field with no value',
        text: '{VAR :varno',
        problem: 'the text ends where a value was expected'
      },
      {
        what: 'a list never closed',
        text: '({VAR :varno 1}',
        problem: 'the text ends inside a list'
      },
      {
        what: 'a bracket that closes nothing',
        text: ')',
        problem: "unexpected ')' at character 1"
      },
      {
        what: 'a brace that closes nothing',
        text: '({VAR :varno 1} })',
        problem: "unexpected '}' at character 17"
      },
      {
        what: 'a list of numbers with a word in it',
        text: '(i 1 x)',
        problem: "'x' is no whole number at character 6, in a list of numbers"
      },
      {
        what: 'a list of numbers never closed',
        text: '(o 1 2',
        problem: 'the text ends inside a list of numbers'
      },
      {
        what: 'a number past what a program holds exactly',
        text: '(i 99999999999999999999)',
        problem: "'99999999999999999999' is no whole number at character 4, in a list of numbers"
      },
      {
        what: 'a datum with a byte past 255',
        text: '2 [ 1 256 ]',
        problem: "'256' is no byte at character 7, in a datum"
      },
      {
        what: 'a datum with a byte below -128',
        text: '1 [ -129 ]',
        problem: "'-129' is no byte at character 5, in a datum"
      },
      {
        what: 'a datum with a word for a byte',
        text: '1 [ a ]',
        problem: "'a' is no byte at character 5, in a datum"
      },
      {
        what: 'a datum never closed',
        text: '2 [ 1 2',
        problem: 'the text ends inside the datum at character 1'
      },
      {
        what: 'a string never closed',
        text: '"abc',
        problem: 'the string at character 1 is never closed'
      },
      {
        what: 'a quote alone',
        text: '"',
        problem: 'the string at character 1 is never closed'
      },
      {
        what: 'two trees',
        text: '{A} {B}',
        problem: "unexpected '{' after the tree at character 5"
      },
      {
        what: 'a tree and a word after it',
        text: '<> x',
        problem: "unexpected 'x' after the tree at character 4"
      }
    ])('is a problem, and no throw, for $what', ({ text, problem }) => {
      expect(parseNodeTree(text)).toEqual({ problem });
    });

    test('is a problem for a text of lists in lists past the reader’s limit', () => {
      const text = '('.repeat(MAX_LIST_DEPTH + 2) + ')'.repeat(MAX_LIST_DEPTH + 2);

      expect(parseNodeTree(text)).toEqual({
        problem: `the text nests lists deeper than ${MAX_LIST_DEPTH} at character ${MAX_LIST_DEPTH + 2}`
      });
    });

    test('reads lists in lists up to the reader’s limit', () => {
      const text = '('.repeat(MAX_LIST_DEPTH) + ')'.repeat(MAX_LIST_DEPTH);

      expect(parseNodeTree(text)).toEqual({ tree: expect.objectContaining({ kind: 'list' }) });
    });

    test('reads a chain of nodes as deep as the node limit, the lists between them not counted', () => {
      expect(parseNodeTree(nestedNodes(MAX_TREE_DEPTH + 1))).toEqual({
        tree: expect.objectContaining({ kind: 'node' })
      });
    });

    test('is a problem for a chain of nodes one past the node limit', () => {
      expect(parseNodeTree(nestedNodes(MAX_TREE_DEPTH + 2))).toEqual({
        problem: expect.stringContaining(`the text nests deeper than ${MAX_TREE_DEPTH} levels`)
      });
    });
  });
});
