// Walking a tree with a table of its nodes: what is refused, what is left out, what each key is
// asked and how its answer lands in the result, and when two values are the same

import { describe, expect, mock, test } from 'bun:test';

import { MAX_TREE_DEPTH } from './constants.ts';
import { nodeFieldsOf } from './fields.ts';
import { normalizeTree, sameNormalized } from './normalize.ts';
import { parseNodeTree } from './parse.ts';
import type {
  Catalog,
  DatumPart,
  KeyProblem,
  KeyRefusal,
  KeyResult,
  NodeFields,
  NodeSpec,
  NormalizeKeys,
  RowArgumentsResult
} from './types.ts';

// PostgreSQL 16's table, which most of the texts below are written for. It is there
// (`fields.unit.spec.ts` holds it), asserted once here so no test needs a fallback
const FIELDS_16: NodeFields = (() => {
  const table = nodeFieldsOf(16);
  if (table === undefined) {
    throw new Error('PostgreSQL 16 has no table of nodes');
  }
  return table;
})();

// PostgreSQL 16's node of a row, asserted like the table it comes from
const ROW_NODE: NodeSpec = (() => {
  const spec = FIELDS_16.get('ROWEXPR');
  if (spec === undefined) {
    throw new Error('PostgreSQL 16 has no node ROWEXPR');
  }
  return spec;
})();

// The table of PostgreSQL 16 whose row names its type in `row_format`, not in `row_typeid`
const ROW_TYPE_IN_FORMAT: NodeFields = new Map(FIELDS_16).set('ROWEXPR', {
  ...ROW_NODE,
  resultType: 'row_format'
});

// The table of PostgreSQL 16 whose row names no field for its type
const ROW_TYPE_UNNAMED: NodeFields = new Map(FIELDS_16).set('ROWEXPR', { fields: ROW_NODE.fields });

// A variable of the first column, as PostgreSQL 16 writes it
const VAR =
  '{VAR :varno 1 :varattno 3 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) ' +
  ':varlevelsup 0 :varnosyn 1 :varattnosyn 3 :location -1}';

// A constant 1 of type integer, as PostgreSQL 16 writes it on an x86 server
const CONST =
  '{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ' +
  ':constisnull false :location -1 :constvalue 4 [ 1 0 0 0 0 0 0 0 ]}';

// A NULL constant of type integer, as PostgreSQL 16 writes the placeholder of a dropped attribute
const NULL_CONST =
  '{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ' +
  ':constisnull true :location -1 :constvalue <>}';

// What the key of a row's arguments answers where every one is kept as written
const KEEP_ALL: RowArgumentsResult = { all: true };

// Keys that name each thing by its catalog or kind and its number, and record what they are asked;
// a row keeps every argument
function recordingKeys() {
  return {
    id: mock((catalog: Catalog, oid: number): KeyResult => ({ normalized: `${catalog}:${oid}` })),
    column: mock((attnum: number): KeyResult => ({ normalized: `column:${attnum}` })),
    datum: mock((part: DatumPart): KeyResult => ({ normalized: `datum:${part.type}` })),
    fieldNumber: mock((type: number, number: number): KeyResult => ({
      normalized: `field:${type}.${number}`
    })),
    rowArguments: mock((_type: number, _count: number): RowArgumentsResult => KEEP_ALL)
  };
}

// Keys that answer the arguments of a row as given, and record what they are asked
function rowKeys(answer: RowArgumentsResult) {
  return {
    ...recordingKeys(),
    rowArguments: mock((_type: number, _count: number): RowArgumentsResult => answer)
  };
}

// A typed row of the type 16388 holding the given arguments, as PostgreSQL 16 writes it
function row(args: readonly string[], colnames = '<>'): string {
  return (
    `{ROWEXPR :args ${args.length === 0 ? '<>' : `(${args.join(' ')})`} :row_typeid 16388 ` +
    `:row_format 1 :colnames ${colnames} :location -1}`
  );
}

// What `recordingKeys` makes of a constant of the given type, as one argument of a row
function normalizedConstant(type: number, isNull: boolean) {
  return {
    tag: 'CONST',
    fields: {
      consttype: `type:${type}`,
      consttypmod: '-1',
      constcollid: 'collation:0',
      constlen: '4',
      constvalue: `datum:${type}`,
      constisnull: String(isNull),
      constbyval: 'true'
    }
  };
}

// What a walk answers for a row whose fields include these, whatever its other fields are
function rowWith(fields: Record<string, unknown>) {
  return { normalized: expect.objectContaining({ fields: expect.objectContaining(fields) }) };
}

// Reads a text and walks it with a table and keys: the walk's answer, or the reader's problem
function walk(text: string, keys: NormalizeKeys, fields: NodeFields = FIELDS_16) {
  const read = parseNodeTree(text);
  return 'problem' in read ? read : normalizeTree(read.tree, fields, keys);
}

describe('normalizeTree', () => {
  describe('what the table refuses', () => {
    test('refuses a node the table does not list', () => {
      expect(walk('{AGGREF :aggfnoid 1}', recordingKeys())).toEqual({
        problem: "the node 'AGGREF' is not known"
      });
    });

    test('refuses a node that is not known deep inside a tree', () => {
      const text = `{BOOLEXPR :boolop 0 :args (${VAR} {SUBLINK :subLinkType 0}) :location -1}`;

      expect(walk(text, recordingKeys())).toEqual({ problem: "the node 'SUBLINK' is not known" });
    });

    test('refuses a field the table does not list, naming the node and the field', () => {
      const text = '{BOOLEXPR :boolop 0 :args <> :location -1 :extra 1}';

      expect(walk(text, recordingKeys())).toEqual({
        problem: "the node 'BOOLEXPR' has a field 'extra' that is not known"
      });
    });

    test('refuses a field the table lists and the node lacks, naming the node and the field', () => {
      const text = '{BOOLEXPR :boolop 0 :args <>}';

      expect(walk(text, recordingKeys())).toEqual({
        problem: "the node 'BOOLEXPR' lacks its field 'location'"
      });
    });

    test('refuses a field the table ignores and the node lacks', () => {
      const text = VAR.replace(' :location -1', '');

      expect(walk(text, recordingKeys())).toEqual({
        problem: "the node 'VAR' lacks its field 'location'"
      });
    });

    test('refuses a node of a later major by a field the table does not know', () => {
      const text = VAR.replace(':varlevelsup 0', ':varlevelsup 0 :varreturningtype 0');

      expect(walk(text, recordingKeys())).toEqual({
        problem: "the node 'VAR' has a field 'varreturningtype' that is not known"
      });
    });

    test('refuses a node where a plain value is held', () => {
      const text = `{BOOLEXPR :boolop ${VAR} :args <> :location -1}`;

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'boolop' of the node 'BOOLEXPR' holds the node 'VAR' where a plain value was expected"
      });
    });

    test('refuses a datum held outside a constant', () => {
      const text = '{BOOLEXPR :boolop 0 :args 4 [ 1 0 0 0 ] :location -1}';

      expect(walk(text, recordingKeys())).toEqual({
        problem: 'a datum is held outside the field of a constant'
      });
    });

    test('refuses a text that is no tree with the reader’s problem', () => {
      expect(walk('{VAR', recordingKeys())).toEqual({
        problem: "the text ends inside the node 'VAR'"
      });
    });
  });

  describe('what is left out', () => {
    test('drops a parse location, how a cast was written, and the functions an operator gives', () => {
      const text =
        '{OPEXPR :opno 96 :opfuncid 65 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ' +
        ':args <> :location 17}';

      expect(walk(text, recordingKeys())).toEqual({
        normalized: {
          tag: 'OPEXPR',
          fields: {
            opno: 'operator:96',
            opresulttype: 'type:16',
            opretset: 'false',
            opcollid: 'collation:0',
            inputcollid: 'collation:0',
            args: null
          }
        }
      });
    });

    test('gives equal values for two trees that differ only in a location', () => {
      const here = walk(VAR, recordingKeys());
      const there = walk(VAR.replace(':location -1', ':location 40'), recordingKeys());

      expect(there).toEqual(here);
    });

    test('gives equal values for two trees that differ only in how a cast was written', () => {
      const cast = (form: number) =>
        `{RELABELTYPE :arg ${VAR} :resulttype 25 :resulttypmod -1 :resultcollid 100 ` +
        `:relabelformat ${form} :location -1}`;

      const explicit = walk(cast(0), recordingKeys());
      const implicit = walk(cast(2), recordingKeys());

      expect(implicit).toEqual(explicit);
    });

    test('gives equal values for two trees that differ only in the names a variable was written with', () => {
      const other = VAR.replace(':varnosyn 1 :varattnosyn 3', ':varnosyn 2 :varattnosyn 9');

      expect(walk(other, recordingKeys())).toEqual(walk(VAR, recordingKeys()));
    });

    test('gives unequal values for trees that differ in a field that counts', () => {
      const other = VAR.replace(':varlevelsup 0', ':varlevelsup 1');

      expect(walk(other, recordingKeys())).not.toEqual(walk(VAR, recordingKeys()));
    });
  });

  describe('what the keys are asked', () => {
    test('asks for the id of each type, collation and function, with its catalog, in the table’s order', () => {
      const keys = recordingKeys();
      const text =
        '{FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false ' +
        ':funcformat 0 :funccollid 100 :inputcollid 101 :args <> :location -1}';

      walk(text, keys);

      expect(keys.id.mock.calls).toEqual([
        ['function', 870],
        ['type', 25],
        ['collation', 100],
        ['collation', 101]
      ]);
    });

    test('asks for a column by its number and uses what it answers', () => {
      const keys = recordingKeys();

      const result = walk(VAR, keys);

      expect(keys.column.mock.calls).toEqual([[3]]);
      expect(result).toEqual({
        normalized: {
          tag: 'VAR',
          fields: {
            varno: '1',
            varattno: 'column:3',
            vartype: 'type:23',
            vartypmod: '-1',
            varcollid: 'collation:0',
            varnullingrels: { type: 'bitmap', values: [] },
            varlevelsup: '0'
          }
        }
      });
    });

    test('asks for a constant’s datum with its type, length and bytes', () => {
      const keys = recordingKeys();

      walk(CONST, keys);

      expect(keys.datum.mock.calls).toEqual([
        [
          {
            type: 23,
            typeModifier: -1,
            length: 4,
            byValue: true,
            isNull: false,
            bytes: [1, 0, 0, 0, 0, 0, 0, 0]
          }
        ]
      ]);
    });

    test('asks for a null constant’s datum with no bytes', () => {
      const keys = recordingKeys();
      const text =
        '{CONST :consttype 25 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false ' +
        ':constisnull true :location -1 :constvalue <>}';

      walk(text, keys);

      expect(keys.datum.mock.calls).toEqual([
        [{ type: 25, typeModifier: -1, length: -1, byValue: false, isNull: true, bytes: [] }]
      ]);
    });

    test('asks for each id of a list of ids with the list’s catalog, and an empty list as none', () => {
      const keys = recordingKeys();
      const text =
        '{ROWCOMPAREEXPR :rctype 1 :opnos (o 97 521) :opfamilies (o 1976 1976) :inputcollids <> ' +
        ':largs <> :rargs <>}';

      const result = walk(text, keys);

      expect(keys.id.mock.calls).toEqual([
        ['operator', 97],
        ['operator', 521],
        ['operator-family', 1976],
        ['operator-family', 1976]
      ]);
      expect(result).toEqual({
        normalized: expect.objectContaining({
          fields: expect.objectContaining({
            opnos: ['operator:97', 'operator:521'],
            inputcollids: []
          })
        })
      });
    });

    test('asks for a field number with the type of its argument’s result', () => {
      const keys = recordingKeys();
      const text =
        `{FIELDSELECT :arg ${VAR.replace(':vartype 23', ':vartype 16388')} :fieldnum 2 ` +
        ':resulttype 23 :resulttypmod -1 :resultcollid 0}';

      const result = walk(text, keys);

      expect(keys.fieldNumber.mock.calls).toEqual([[16388, 2]]);
      expect(result).toEqual({
        normalized: expect.objectContaining({
          fields: expect.objectContaining({ fieldnum: 'field:16388.2' })
        })
      });
    });

    test('asks for a field number with the type a function says it returns', () => {
      const keys = recordingKeys();
      const call =
        '{FUNCEXPR :funcid 1 :funcresulttype 16400 :funcretset false :funcvariadic false ' +
        ':funcformat 0 :funccollid 0 :inputcollid 0 :args <> :location -1}';
      const text = `{FIELDSELECT :arg ${call} :fieldnum 1 :resulttype 23 :resulttypmod -1 :resultcollid 0}`;

      walk(text, keys);

      expect(keys.fieldNumber.mock.calls).toEqual([[16400, 1]]);
    });
  });

  describe('the arguments of a row', () => {
    // The same constant of the type 25, which `recordingKeys` tells from the integer by its type
    const TEXT_CONST = CONST.replace(':consttype 23', ':consttype 25');

    // A call written as a cast (the format 2) of the result type given over the arguments given,
    // as PostgreSQL 16 stores a length coercion
    const cast = (format: number, resultType: number, args: readonly string[]) =>
      `{FUNCEXPR :funcid 669 :funcresulttype ${resultType} :funcretset false :funcvariadic false ` +
      `:funcformat ${format} :funccollid 0 :inputcollid 0 :args (${args.join(' ')}) :location -1}`;

    // A domain's checks over an argument, whose result is the type 16390
    const checked = (input: string) =>
      `{COERCETODOMAIN :arg ${input} :resulttype 16390 :resulttypmod -1 :resultcollid 0 ` +
      ':coercionformat 2 :location -1}';

    // Whether the walks of two rows gave one value
    const alike = (one: ReturnType<typeof walk>, other: ReturnType<typeof walk>) =>
      'normalized' in one &&
      'normalized' in other &&
      sameNormalized(one.normalized, other.normalized);

    test('asks which places to keep with the row’s type and its number of arguments', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 25] });

      walk(row([CONST, TEXT_CONST], '("a" "b")'), keys);

      expect(keys.rowArguments.mock.calls).toEqual([[16388, 2]]);
    });

    test('reads the row’s type from the field its table names', () => {
      const keys = rowKeys(KEEP_ALL);

      walk(row([CONST]), keys, ROW_TYPE_IN_FORMAT);

      expect(keys.rowArguments.mock.calls).toEqual([[1, 1]]);
    });

    test('refuses a row whose table names no field for its type', () => {
      expect(walk(row([CONST]), recordingKeys(), ROW_TYPE_UNNAMED)).toEqual({
        problem: "the field 'args' of the node 'ROWEXPR' holds no type of its result"
      });
    });

    test('leaves out the place of a dropped attribute without walking it', () => {
      const keys = rowKeys({ keep: [false, true, true], live: [23, 25] });

      const result = walk(row(['{AGGREF :aggfnoid 1}', CONST, TEXT_CONST]), keys);

      expect(result).toEqual(
        rowWith({ args: [normalizedConstant(23, false), normalizedConstant(25, false)] })
      );
    });

    test('fills each live place the row lacks with a NULL of the attribute’s type', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 25, 23, 25] });

      const result = walk(row([CONST, TEXT_CONST]), keys);

      expect(result).toEqual(
        rowWith({
          args: [
            normalizedConstant(23, false),
            normalizedConstant(25, false),
            { nullOf: 'type:23' },
            { nullOf: 'type:25' }
          ]
        })
      );
    });

    test('takes a NULL constant at a kept place for the same record, of its own type', () => {
      const keys = rowKeys({ keep: [true, true, true], live: [23, 25, 23] });

      const written = walk(row([CONST, TEXT_CONST, NULL_CONST]), keys);
      const filled = walk(
        row([CONST, TEXT_CONST]),
        rowKeys({ keep: [true, true], live: [23, 25, 23] })
      );

      expect(written).toEqual(
        rowWith({
          args: [
            normalizedConstant(23, false),
            normalizedConstant(25, false),
            { nullOf: 'type:23' }
          ]
        })
      );
      expect(alike(written, filled)).toBe(true);
    });

    test('takes a NULL of another type for another record', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 25] });

      const integer = walk(row([CONST, NULL_CONST]), keys);
      const text = walk(row([CONST, NULL_CONST.replace(':consttype 23', ':consttype 25')]), keys);

      expect(alike(integer, text)).toBe(false);
    });

    test('takes a NULL inside casts for the record of the outermost type', () => {
      const chain = checked(cast(2, 25, [NULL_CONST]));
      const written = walk(row([CONST, chain]), rowKeys({ keep: [true, true], live: [23, 16390] }));
      const filled = walk(row([CONST]), rowKeys({ keep: [true], live: [23, 16390] }));

      expect(written).toEqual(
        rowWith({ args: [normalizedConstant(23, false), { nullOf: 'type:16390' }] })
      );
      expect(alike(written, filled)).toBe(true);
    });

    test('takes a NULL inside a relabel and a conversion through the text form as one', () => {
      const relabel = `{RELABELTYPE :arg ${NULL_CONST} :resulttype 25 :resulttypmod -1 :resultcollid 0 :relabelformat 2 :location -1}`;
      const conversion = `{COERCEVIAIO :arg ${NULL_CONST} :resulttype 20 :resultcollid 0 :coerceformat 2 :location -1}`;

      const written = walk(
        row([CONST, relabel, conversion]),
        rowKeys({ keep: [true, true, true], live: [23, 25, 20] })
      );
      const filled = walk(row([CONST]), rowKeys({ keep: [true], live: [23, 25, 20] }));

      expect(alike(written, filled)).toBe(true);
    });

    test('keeps a coercion of a value as the value, never as a NULL', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 25] });

      const result = walk(row([CONST, cast(2, 25, [CONST, CONST])]), keys);

      expect(result).toEqual(
        rowWith({
          args: [normalizedConstant(23, false), expect.objectContaining({ tag: 'FUNCEXPR' })]
        })
      );
    });

    test('keeps a call that is no cast of a NULL as a call, as it may give a value', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 25] });

      const result = walk(row([CONST, cast(0, 25, [NULL_CONST])]), keys);

      expect(result).toEqual(
        rowWith({
          args: [normalizedConstant(23, false), expect.objectContaining({ tag: 'FUNCEXPR' })]
        })
      );
    });

    test('keeps a cast that holds more than constants beside its input as a call', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 25] });

      const result = walk(row([CONST, cast(2, 25, [NULL_CONST, VAR])]), keys);

      expect(result).toEqual(
        rowWith({
          args: [normalizedConstant(23, false), expect.objectContaining({ tag: 'FUNCEXPR' })]
        })
      );
    });

    test('tells a NULL at one place from a value at the same place', () => {
      const keys = rowKeys({ keep: [true, true], live: [23, 23] });

      const withNull = walk(row([CONST, NULL_CONST]), keys);
      const withValue = walk(row([CONST, CONST]), keys);

      expect(alike(withNull, withValue)).toBe(false);
    });

    test('fills a row that holds no argument at all, which the type makes of live places', () => {
      const keys = rowKeys({ keep: [], live: [23, 25] });

      const result = walk(row([]), keys);

      expect(result).toEqual(rowWith({ args: [{ nullOf: 'type:23' }, { nullOf: 'type:25' }] }));
    });

    test('keeps every argument as written, a NULL constant too, where the key keeps all', () => {
      const result = walk(row([NULL_CONST, CONST]), rowKeys(KEEP_ALL));

      expect(result).toEqual(
        rowWith({ args: [normalizedConstant(23, true), normalizedConstant(23, false)] })
      );
    });

    test('keeps the column names of a row as written, whatever places are left out', () => {
      const keys = rowKeys({ keep: [false, true, true], live: [23, 25] });

      const result = walk(row([NULL_CONST, CONST, TEXT_CONST], '("zz" "a" "b")'), keys);

      expect(result).toEqual(
        rowWith({ colnames: [{ quoted: 'zz' }, { quoted: 'a' }, { quoted: 'b' }] })
      );
    });

    test('refuses what the key refuses, naming the field of the row', () => {
      const keys = rowKeys({ problem: 'the type (id 16388) has 2 attributes, and the row 3' });

      expect(walk(row([CONST, CONST, CONST]), keys)).toEqual({
        problem:
          "the field 'args' of the node 'ROWEXPR' cannot be read: the type (id 16388) has 2 attributes, and the row 3"
      });
    });

    test('refuses a key that kept places for another number of arguments', () => {
      const keys = rowKeys({ keep: [true], live: [23] });

      expect(walk(row([CONST, CONST]), keys)).toEqual({
        problem:
          "the field 'args' of the node 'ROWEXPR' cannot be read: the key kept 1 places for 2 arguments"
      });
    });

    test('refuses arguments that are no list', () => {
      const text = `{ROWEXPR :args ${CONST} :row_typeid 16388 :row_format 1 :colnames <> :location -1}`;

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'args' of the node 'ROWEXPR' holds the node 'CONST' where a list of arguments was expected"
      });
    });

    test('refuses a row whose type is no whole number', () => {
      const text = row([CONST]).replace(':row_typeid 16388', ':row_typeid x');

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'args' of the node 'ROWEXPR' needs a whole number in its 'row_typeid', and has none"
      });
    });
  });

  describe('how deep a tree may nest', () => {
    // A chain of `count` operator nodes, each holding the one before it as its left argument, as
    // a long sum is stored, with a column at the bottom
    function chain(count: number): string {
      const term = (left: string) =>
        `{OPEXPR :opno 551 :opfuncid 177 :opresulttype 23 :opretset false :opcollid 0 ` +
        `:inputcollid 0 :args (${left} ${CONST}) :location -1}`;
      let text = VAR;
      for (let level = 0; level < count; level += 1) {
        text = term(text);
      }
      return text;
    }

    test('reads and walks a chain of 1000 terms', () => {
      const result = walk(chain(1000), recordingKeys());

      expect(result).toEqual({ normalized: expect.objectContaining({ tag: 'OPEXPR' }) });
    });

    test('refuses a chain one past the limit as a problem, not a crash', () => {
      const result = walk(chain(MAX_TREE_DEPTH + 1), recordingKeys());

      expect(result).toEqual({
        problem: expect.stringContaining(`the text nests deeper than ${MAX_TREE_DEPTH} levels`)
      });
    });
  });

  describe('what is refused of a field’s value', () => {
    test('refuses a key’s problem, naming the node and the field it was asked for', () => {
      const keys = { ...recordingKeys(), id: () => ({ problem: 'oid 5 names nothing' }) };

      expect(walk(CONST, keys)).toStrictEqual({
        problem: "the field 'consttype' of the node 'CONST' cannot be read: oid 5 names nothing"
      });
    });

    // What a key refuses on purpose, as each kind of type of ids says it: the type that holds them,
    // what they are, whether a name replaces them and the type of the whole value
    test.each<KeyRefusal>([
      { type: 'oid', holds: 'object ids', byName: true, valueType: { kind: 'array' } },
      { type: 'xid', holds: 'transaction ids', byName: false },
      { type: 'aclitem', holds: 'the ids of roles', byName: false }
    ])('keeps what a key refused on purpose, whole, beside its words: $type', (refused) => {
      const keys = {
        ...recordingKeys(),
        id: () => ({ problem: `a value of the type ${refused.type} is not read`, refused })
      };

      const kept: KeyProblem = {
        problem: `the field 'consttype' of the node 'CONST' cannot be read: a value of the type ${refused.type} is not read`,
        refused
      };

      expect(walk(CONST, keys)).toStrictEqual(kept);
    });

    test('refuses a column that is no number', () => {
      const text = VAR.replace(':varattno 3', ':varattno x');

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'varattno' of the node 'VAR' holds 'x' where a whole number was expected"
      });
    });

    test('refuses a list where an id is held', () => {
      const text = VAR.replace(':vartype 23', ':vartype (o 23)');

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'vartype' of the node 'VAR' holds a list of numbers where a whole number was expected"
      });
    });

    test('refuses a list of anything but ids where a list of ids is held', () => {
      const text = `{ROWCOMPAREEXPR :rctype 1 :opnos (i 97) :opfamilies <> :inputcollids <> :largs <> :rargs <>}`;

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'opnos' of the node 'ROWCOMPAREEXPR' holds a list of numbers where a list of ids was expected"
      });
    });

    test('refuses a constant whose bytes and null flag disagree', () => {
      const text = CONST.replace(':constisnull false', ':constisnull true');

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'constvalue' of the node 'CONST' holds a datum in a constant that is NULL"
      });
    });

    test('refuses a constant that is not null and has no bytes', () => {
      const text = CONST.replace(':constvalue 4 [ 1 0 0 0 0 0 0 0 ]', ':constvalue <>');

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'constvalue' of the node 'CONST' holds NULL in a constant that is not NULL"
      });
    });

    test('refuses a field number whose argument is no node', () => {
      const text =
        '{FIELDSELECT :arg <> :fieldnum 2 :resulttype 23 :resulttypmod -1 :resultcollid 0}';

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'fieldnum' of the node 'FIELDSELECT' needs a node in its 'arg', and has none"
      });
    });

    test('refuses a field number whose argument’s node holds no type of its result', () => {
      const text =
        '{FIELDSELECT :arg {NULLTEST :arg <> :nulltesttype 0 :argisrow false :location -1} ' +
        ':fieldnum 2 :resulttype 23 :resulttypmod -1 :resultcollid 0}';

      expect(walk(text, recordingKeys())).toEqual({
        problem:
          "the field 'fieldnum' of the node 'FIELDSELECT' is an attribute of the type of the node 'NULLTEST', which holds no type of its result"
      });
    });
  });

  describe('what a plain value becomes', () => {
    test('keeps a word as its text, a string as its text marked quoted, and NULL as null', () => {
      const text =
        '{ROWEXPR :args <> :row_typeid 16388 :row_format 2 :colnames ("a" "b") :location -1}';

      expect(walk(text, recordingKeys())).toEqual({
        normalized: {
          tag: 'ROWEXPR',
          fields: {
            args: null,
            row_typeid: 'type:16388',
            colnames: [{ quoted: 'a' }, { quoted: 'b' }]
          }
        }
      });
    });
  });
});

describe('sameNormalized', () => {
  test('is true for the same text, number, boolean and null', () => {
    expect([
      sameNormalized('a', 'a'),
      sameNormalized(1, 1),
      sameNormalized(true, true),
      sameNormalized(null, null)
    ]).toEqual([true, true, true, true]);
  });

  test('is false for values of another kind that read alike', () => {
    expect([
      sameNormalized('1', 1),
      sameNormalized(0, false),
      sameNormalized(null, ''),
      sameNormalized([], null),
      sameNormalized({}, [])
    ]).toEqual([false, false, false, false, false]);
  });

  test('is true for lists with the same items in the same order, deep', () => {
    expect(sameNormalized([1, ['a', null], { k: 2 }], [1, ['a', null], { k: 2 }])).toBe(true);
  });

  test('is false for lists in another order or of another length', () => {
    expect([sameNormalized([1, 2], [2, 1]), sameNormalized([1], [1, 1])]).toEqual([false, false]);
  });

  test('is true for objects with the same keys and values whatever their order', () => {
    expect(sameNormalized({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true);
  });

  test('is false for objects with another key, another value or another number of keys', () => {
    expect([
      sameNormalized({ a: 1 }, { b: 1 }),
      sameNormalized({ a: 1 }, { a: 2 }),
      sameNormalized({ a: 1 }, { a: 1, b: 1 }),
      sameNormalized({ a: { b: 1 } }, { a: { b: 2 } })
    ]).toEqual([false, false, false, false]);
  });
});
