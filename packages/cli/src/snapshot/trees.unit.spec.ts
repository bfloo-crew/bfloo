// `readExpression`, `reviewFormOf` and `partitionTreesOf` on hand-written trees: the two forms a
// stored expression is read into, what makes two expressions the same in the form `bfloo review`
// compares (a position, how a cast was written) and what makes them differ (an id, a byte), the
// text kept when a tree cannot be read, and why the two forms never match by accident (as of
// 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { parseNodeTree } from '../lib/node-tree/parse.ts';
import type { NodeValue } from '../lib/node-tree/types.ts';
import type { TableRow } from './catalog.ts';
import { partitionTreesOf, readExpression, reviewFormOf, treeReaderOf } from './trees.ts';

// PostgreSQL 16's reader, which the texts below are written for
const READER = treeReaderOf(16);

// A constant of type integer holding the number given, with the position and type given, as
// PostgreSQL 16 writes it
function constant(value: number, location = -1, type = 23): string {
  return (
    `{CONST :consttype ${type} :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ` +
    `:constisnull false :location ${location} :constvalue 4 [ ${value} 0 0 0 0 0 0 0 ]}`
  );
}

// A call of the function 481 (`int8(int4)`) on the first column, written as the `CoercionForm`
// given says: 0 an explicit call `int8(a)`, 1 an explicit cast `a::bigint`, 2 an implicit cast
// (one PostgreSQL added itself) and 3 SQL syntax (`primnodes.h`)
function cast(format: number, location = -1): string {
  return (
    `{FUNCEXPR :funcid 481 :funcresulttype 20 :funcretset false :funcvariadic false ` +
    `:funcformat ${format} :funccollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 1 ` +
    `:vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 ` +
    `:varattnosyn 1 :location ${location}}) :location ${location}}`
  );
}

// The review form of a text, or the test fails because it was not read
function reviewOf(text: string): string {
  const read = readExpression(text, READER);
  if (read === null) {
    throw new Error('the expression is none');
  }
  return read.review;
}

// The parsed tree of a text, or an error that fails the test where the text is no tree
function parsedOf(text: string): NodeValue {
  const parsed = parseNodeTree(text);
  if ('problem' in parsed) {
    throw new Error(parsed.problem);
  }
  return parsed.tree;
}

// What `reviewFormOf` makes of the tree of a text, by PostgreSQL 16's table of nodes
function reviewFormOfText(text: string) {
  const fields = nodeFieldsOf(16);
  if (fields === undefined) {
    throw new Error('there is no table of nodes for PostgreSQL 16');
  }
  return reviewFormOf(parsedOf(text), fields);
}

describe('readExpression', () => {
  test('gives none for none', () => {
    expect(readExpression(null, READER)).toBeNull();
  });

  describe('a tree the table of nodes knows', () => {
    test('is kept as its parsed tree', () => {
      const read = readExpression(constant(5), READER);

      expect(read?.tree).toEqual({ tree: parsedOf(constant(5)) });
    });

    test('is compared as a string of its tag and fields, ids and bytes kept as they are', () => {
      expect(JSON.parse(reviewOf(constant(5)))).toEqual({
        tag: 'CONST',
        fields: {
          consttype: 23,
          consttypmod: '-1',
          constcollid: 0,
          constlen: '4',
          constvalue: [5, 0, 0, 0, 0, 0, 0, 0],
          constisnull: 'false',
          constbyval: 'true'
        }
      });
    });

    test('is compared alike when only the positions in the SQL differ', () => {
      expect(reviewOf(constant(5, 30))).toBe(reviewOf(constant(5, 7)));
    });

    test('is compared alike whichever way a cast is written: as a call, a cast, an implicit one or SQL syntax', () => {
      expect([1, 2, 3].map((format) => reviewOf(cast(format)))).toEqual([
        reviewOf(cast(0)),
        reviewOf(cast(0)),
        reviewOf(cast(0))
      ]);
    });

    test('is compared apart when a number differs', () => {
      expect(reviewOf(constant(5))).not.toBe(reviewOf(constant(6)));
    });

    test('is compared apart when a type’s id differs, as it names another type', () => {
      expect(reviewOf(constant(5, -1, 23))).not.toBe(reviewOf(constant(5, -1, 20)));
    });

    test('is compared apart when the function differs', () => {
      expect(reviewOf(cast(0))).not.toBe(reviewOf(cast(0).replace(':funcid 481', ':funcid 480')));
    });

    test('is compared apart when the column differs', () => {
      expect(reviewOf(cast(0))).not.toBe(reviewOf(cast(0).replace(':varattno 1', ':varattno 2')));
    });

    test('is compared with a byte read modulo 256, as a server of either platform writes it', () => {
      const unsigned = constant(0).replace('[ 0 0 0 0 0 0 0 0 ]', '[ 232 3 0 0 0 0 0 0 ]');
      const signed = constant(0).replace('[ 0 0 0 0 0 0 0 0 ]', '[ -24 3 0 0 0 0 0 0 ]');

      expect(reviewOf(signed)).toBe(reviewOf(unsigned));
    });

    test('is compared as a list when it is a list, as an index’s expressions are', () => {
      expect(reviewOf(`(${constant(5)} ${constant(6)})`).startsWith('[{"tag":"CONST"')).toBe(true);
    });
  });

  describe('a tree that cannot be read', () => {
    test('says the node the table does not know, and is compared as its text without positions', () => {
      const read = readExpression('{AGGREF :aggfnoid 1 :location 12}', READER);

      expect(read).toEqual({
        tree: { problem: "the node 'AGGREF' is not known" },
        review: '{AGGREF :aggfnoid 1 }'
      });
    });

    test('says the field a node lacks', () => {
      const text = constant(5).replace(' :location -1', '');

      expect(readExpression(text, READER)).toEqual({
        tree: { problem: "the node 'CONST' lacks its field 'location'" },
        review: text
      });
    });

    test('says that the text does not parse, and is compared as it is', () => {
      const read = readExpression('{CONST :consttype', READER);

      expect(read).toEqual({ tree: { problem: expect.any(String) }, review: '{CONST :consttype' });
    });

    test('says that the major has no table of nodes, and is compared as its text', () => {
      const read = readExpression(constant(5, 9), treeReaderOf(14));

      expect(read).toEqual({
        tree: { problem: 'there is no table of nodes for PostgreSQL 14' },
        review: constant(5, 9).replace(':location 9', '')
      });
    });

    test('is compared apart when its text differs in anything but its positions', () => {
      const first = readExpression('{AGGREF :aggfnoid 1 :location 12}', READER);
      const second = readExpression('{AGGREF :aggfnoid 2 :location 12}', READER);

      expect(first?.review).not.toBe(second?.review);
    });

    test('is compared alike when its text differs only in its positions', () => {
      const first = readExpression('{AGGREF :aggfnoid 1 :location 12}', READER);
      const second = readExpression('{AGGREF :aggfnoid 1 :location 99}', READER);

      expect(first?.review).toBe(second?.review);
    });
  });

  describe('the two forms of one expression', () => {
    test('are never the same string, so a tree read in one database and not in another is a change', () => {
      const text = constant(5, 9);

      const unread = readExpression(text, treeReaderOf(14));

      expect(reviewOf(text)).not.toBe(unread?.review);
    });

    test('start with a brace and a quote for a read tree, and with a brace and a tag or a bracket for the text', () => {
      const tree = reviewOf(constant(5));
      const list = reviewOf(`(${constant(5)})`);
      const text = reviewOf('{AGGREF :aggfnoid 1}');
      const textList = reviewOf('({AGGREF :aggfnoid 1})');

      expect([tree.slice(0, 2), list.slice(0, 3), text.slice(0, 2), textList.slice(0, 2)]).toEqual([
        '{"',
        '[{"',
        '{A',
        '({'
      ]);
    });
  });
});

// A constant of the type boolean (16), true as 1 and false as 0, at the position given, as
// PostgreSQL 16 writes it
function booleanConstant(value: number, location: number): string {
  return (
    `{CONST :consttype 16 :consttypmod -1 :constcollid 0 :constlen 1 :constbyval true ` +
    `:constisnull false :location ${location} :constvalue 1 [ ${value} 0 0 0 0 0 0 0 ]}`
  );
}

describe('reviewFormOf', () => {
  // The forms below are written by hand from the node tables of `fields.ts` (a node's fields in
  // its table's order, ids, attribute numbers and bytes kept, a plain number as the word it is
  // written with, a position, how a cast was written and a derived id left out), never taken from
  // a run
  test('gives the string of a tree the table knows, its fields in the table’s order', () => {
    expect(reviewFormOfText(constant(5))).toEqual({
      review:
        '{"tag":"CONST","fields":{"consttype":23,"consttypmod":"-1","constcollid":0,"constlen":"4",' +
        '"constvalue":[5,0,0,0,0,0,0,0],"constisnull":"false","constbyval":"true"}}'
    });
  });

  test('gives a function call without its form of writing or its position', () => {
    expect(reviewFormOfText(cast(1, 40))).toEqual({
      review:
        '{"tag":"FUNCEXPR","fields":{"funcid":481,"funcresulttype":20,"funcretset":"false",' +
        '"funcvariadic":"false","funccollid":0,"inputcollid":0,"args":[{"tag":"VAR","fields":' +
        '{"varno":"1","varattno":1,"vartype":23,"vartypmod":"-1","varcollid":0,"varlevelsup":"0",' +
        '"varnullingrels":{"type":"bitmap","values":[]}}}]}}'
    });
  });

  test('gives an operator on a variable and a constant with the operator’s derived function left out', () => {
    const text =
      '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ' +
      ':args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) ' +
      ':varlevelsup 0 :varnosyn 1 :varattnosyn 1 :location 3} {CONST :consttype 23 :consttypmod -1 ' +
      ':constcollid 0 :constlen 4 :constbyval true :constisnull false :location 7 :constvalue 4 ' +
      '[ 0 0 0 0 0 0 0 0 ]}) :location 5}';

    expect(reviewFormOfText(text)).toEqual({
      review:
        '{"tag":"OPEXPR","fields":{"opno":521,"opresulttype":16,"opretset":"false","opcollid":0,' +
        '"inputcollid":0,"args":[{"tag":"VAR","fields":{"varno":"1","varattno":1,"vartype":23,' +
        '"vartypmod":"-1","varcollid":0,"varlevelsup":"0","varnullingrels":{"type":"bitmap",' +
        '"values":[]}}},{"tag":"CONST","fields":{"consttype":23,"consttypmod":"-1","constcollid":0,' +
        '"constlen":"4","constvalue":[0,0,0,0,0,0,0,0],"constisnull":"false","constbyval":"true"}}]}}'
    });
  });

  test('gives a cast that only relabels without its form of writing', () => {
    const text =
      '{RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod 9 :varcollid 100 ' +
      ':varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 :location 20} :resulttype 25 ' +
      ':resulttypmod -1 :resultcollid 100 :relabelformat 2 :location -1}';

    expect(reviewFormOfText(text)).toEqual({
      review:
        '{"tag":"RELABELTYPE","fields":{"arg":{"tag":"VAR","fields":{"varno":"1","varattno":2,' +
        '"vartype":1043,"vartypmod":"9","varcollid":100,"varlevelsup":"0","varnullingrels":' +
        '{"type":"bitmap","values":[]}}},"resulttype":25,"resulttypmod":"-1","resultcollid":100}}'
    });
  });

  test('gives a cast through the text form without its form of writing', () => {
    const text =
      '{COERCEVIAIO :arg {VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 ' +
      ':varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 :location 20} :resulttype 25 ' +
      ':resultcollid 100 :coerceformat 1 :location -1}';

    expect(reviewFormOfText(text)).toEqual({
      review:
        '{"tag":"COERCEVIAIO","fields":{"arg":{"tag":"VAR","fields":{"varno":"1","varattno":1,' +
        '"vartype":23,"vartypmod":"-1","varcollid":0,"varlevelsup":"0","varnullingrels":' +
        '{"type":"bitmap","values":[]}}},"resulttype":25,"resultcollid":100}}'
    });
  });

  test('gives an IN list as its operator, its words and its array, the operator’s derived functions left out', () => {
    const text =
      '{SCALARARRAYOPEXPR :opno 96 :opfuncid 65 :hashfuncid 0 :negfuncid 0 :useOr true ' +
      ':inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 ' +
      ':constbyval true :constisnull false :location 3 :constvalue 4 [ 1 0 0 0 0 0 0 0 ]} ' +
      '{ARRAYEXPR :array_typeid 1007 :array_collid 0 :element_typeid 23 :elements ({CONST ' +
      ':consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false ' +
      ':location 10 :constvalue 4 [ 2 0 0 0 0 0 0 0 ]}) :multidims false :location 8}) :location 5}';

    expect(reviewFormOfText(text)).toEqual({
      review:
        '{"tag":"SCALARARRAYOPEXPR","fields":{"opno":96,"useOr":"true","inputcollid":0,"args":' +
        '[{"tag":"CONST","fields":{"consttype":23,"consttypmod":"-1","constcollid":0,"constlen":"4",' +
        '"constvalue":[1,0,0,0,0,0,0,0],"constisnull":"false","constbyval":"true"}},' +
        '{"tag":"ARRAYEXPR","fields":{"array_typeid":1007,"array_collid":0,"element_typeid":23,' +
        '"elements":[{"tag":"CONST","fields":{"consttype":23,"consttypmod":"-1","constcollid":0,' +
        '"constlen":"4","constvalue":[2,0,0,0,0,0,0,0],"constisnull":"false","constbyval":"true"}}],' +
        '"multidims":"false"}}]}}'
    });
  });

  test('gives an AND as its word and its operands in order', () => {
    expect(
      reviewFormOfText(
        `{BOOLEXPR :boolop and :args (${booleanConstant(1, 3)} ${booleanConstant(0, 12)}) :location 8}`
      )
    ).toEqual({
      review:
        '{"tag":"BOOLEXPR","fields":{"boolop":"and","args":[{"tag":"CONST","fields":{"consttype":16,' +
        '"consttypmod":"-1","constcollid":0,"constlen":"1","constvalue":[1,0,0,0,0,0,0,0],' +
        '"constisnull":"false","constbyval":"true"}},{"tag":"CONST","fields":{"consttype":16,' +
        '"consttypmod":"-1","constcollid":0,"constlen":"1","constvalue":[0,0,0,0,0,0,0,0],' +
        '"constisnull":"false","constbyval":"true"}}]}}'
    });
  });

  test('gives the problem of a tree the table does not know', () => {
    expect(reviewFormOfText('{AGGREF :aggfnoid 1}')).toEqual({
      problem: "the node 'AGGREF' is not known"
    });
  });
});

// A row of the tables query with the fields a test doesn't care about at their plain values: a
// table that is no partition and has no key
function row(rest: Partial<TableRow> = {}): TableRow {
  return {
    oid: 1,
    namespace: 'public',
    name: 't',
    relkind: 'r',
    extension: null,
    parent_oid: null,
    parent_namespace: null,
    parent_name: null,
    parent_bound: null,
    parent_bound_tree: null,
    partition_key: null,
    partition_strategy: null,
    partition_columns: null,
    partition_classes: null,
    partition_collations: null,
    partition_expressions: null,
    ...rest
  };
}

// The text of a bound, a node that holds no field a position or an id changes
const BOUND =
  '{PARTITIONBOUNDSPEC :strategy r :is_default false :modulus 0 :remainder 0 :listdatums <> :lowerdatums <> :upperdatums <> :location -1}';

describe('partitionTreesOf', () => {
  test('gives no bound and no key for a table that is neither a partition nor partitioned', () => {
    expect(partitionTreesOf(row(), READER)).toEqual({ bound: null, key: null });
  });

  test('gives the tree of a partition’s bound', () => {
    const trees = partitionTreesOf(row({ parent_bound_tree: BOUND }), READER);

    expect(trees.bound).toHaveProperty('tree');
    expect(trees.key).toBeNull();
  });

  test('gives the key of a partitioned table: strategy, columns, classes, collations and expressions', () => {
    const trees = partitionTreesOf(
      row({
        partition_strategy: 'l',
        partition_columns: [1, 0],
        partition_classes: [10_010, 10_020],
        partition_collations: [0, 100],
        partition_expressions: `(${constant(5)})`
      }),
      READER
    );

    expect(trees).toEqual({
      bound: null,
      key: {
        strategy: 'list',
        columns: [1, 0],
        operatorClasses: [10_010, 10_020],
        collations: [0, 100],
        expressions: { tree: parsedOf(`(${constant(5)})`) }
      }
    });
  });

  test.each([
    { letter: 'l', strategy: 'list' },
    { letter: 'r', strategy: 'range' },
    { letter: 'h', strategy: 'hash' }
  ])('turns the strategy letter $letter into $strategy', ({ letter, strategy }) => {
    const trees = partitionTreesOf(row({ partition_strategy: letter }), READER);

    expect(trees.key?.strategy).toBe(strategy);
  });

  test('gives no expression for a key over columns only, and no column for a key that has none', () => {
    const trees = partitionTreesOf(row({ partition_strategy: 'r' }), READER);

    expect(trees.key).toEqual({
      strategy: 'range',
      columns: [],
      operatorClasses: [],
      collations: [],
      expressions: null
    });
  });

  test('converts the numbers pg typed as strings', () => {
    const typedAsStrings = Object.assign(row({ partition_strategy: 'r' }), {
      partition_columns: ['1'],
      partition_classes: ['10010'],
      partition_collations: ['100']
    });

    const trees = partitionTreesOf(typedAsStrings, READER);

    expect([trees.key?.columns, trees.key?.operatorClasses, trees.key?.collations]).toEqual([
      [1],
      [10_010],
      [100]
    ]);
  });

  test('throws for a strategy letter PostgreSQL does not write', () => {
    expect(() => partitionTreesOf(row({ partition_strategy: 'z' }), READER)).toThrow(
      'unknown partition strategy: z'
    );
  });
});
