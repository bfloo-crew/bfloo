// `differencesOf` on normalized trees built by hand: one item for each leaf that differs, of the
// kind its field is (a function called, an operator, a type, a collation, a column, a constant), a
// list of ids by position, and `undefined`, the whole definition to be told, for every tree that
// cannot be told leaf by leaf (as of 2026-12-11)

import { describe, expect, test } from 'bun:test';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import type { NodeFields, Normalized } from '../lib/node-tree/types.ts';
import { differencesOf } from './differences-of.ts';

// The table of nodes of PostgreSQL 16, which every tree here is walked with
const FIELDS: NodeFields = (() => {
  const fields = nodeFieldsOf(16);
  if (fields === undefined) throw new Error('no table of nodes for PostgreSQL 16');
  return fields;
})();

// A type of the schema `pg_catalog`, as a normalized tree holds its identity
function builtinOf(name: string): Normalized {
  return { kind: 'type', owner: { schema: 'pg_catalog' }, name, typeKind: 'base', base: null };
}

// `integer`, the type of the constants of the specs
const INTEGER = builtinOf('int4');

// `text`, the type of the arguments of the functions of the specs
const TEXT = builtinOf('text');

// A type of a schema, or of an extension when the owner is an extension
function typeOf(owner: { schema: string } | { extension: string }, name: string): Normalized {
  return { kind: 'type', owner, name, typeKind: 'base', base: null };
}

// A function (or an operator) of an owner, over the argument types given
function functionOf(
  owner: { schema: string } | { extension: string },
  name: string,
  args: Normalized[] = [TEXT]
): Normalized {
  return { kind: 'function', owner, name, arguments: args, accessMethod: null };
}

// An operator of an owner, over a left and a right type
function operatorOf(owner: { schema: string }, name: string): Normalized {
  return { kind: 'operator', owner, name, arguments: [TEXT, TEXT], accessMethod: null };
}

// A collation of a schema
function collationOf(name: string): Normalized {
  return {
    kind: 'collation',
    owner: { schema: 'public' },
    name,
    arguments: null,
    accessMethod: null
  };
}

// A value for a field of the kind given, which two nodes hold alike unless a spec says otherwise
function defaultOf(kind: unknown): Normalized {
  if (kind === 'child') return null;
  if (kind === 'column') return { column: 'a' };
  if (kind === 'datum') return { type: INTEGER, value: { bytes: [1, 0, 0, 0] } };
  if (typeof kind === 'object' && kind !== null && 'ids' in kind) return [];
  if (typeof kind === 'object' && kind !== null && 'id' in kind) return null;
  return 'plain';
}

// A normalized node of the tag given, every field it holds as the default says, but for those given
function nodeOf(tag: string, given: { [name: string]: Normalized } = {}): Normalized {
  const spec = FIELDS.get(tag);
  if (spec === undefined) throw new Error(`a spec names the node ${tag}, which the table lacks`);
  const fields: { [name: string]: Normalized } = {};
  for (const [name, kind] of spec.fields) {
    if (kind !== 'ignored') fields[name] = given[name] ?? defaultOf(kind);
  }
  return { tag, fields };
}

// A call of the function given, over the arguments given
function callOf(funcid: Normalized, args: Normalized = null): Normalized {
  return nodeOf('FUNCEXPR', { funcid, args });
}

// A constant of the type `integer` holding the number given
function integerConstant(value: number): Normalized {
  return nodeOf('CONST', {
    consttype: INTEGER,
    constvalue: { type: INTEGER, value: { bytes: [value, 0, 0, 0] } }
  });
}

// What two trees differ in, walked on the table of PostgreSQL 16 with little-endian servers
function differs(before: Normalized, after: Normalized) {
  return differencesOf(before, after, FIELDS, { littleEndian: true, text: 'utf8' });
}

describe('differencesOf', () => {
  describe('a function', () => {
    test('says a function in another schema as calls, each side with its schema and argument types', () => {
      const before = callOf(functionOf({ schema: 'public' }, 'norm'));
      const after = callOf(functionOf({ schema: 'extensions' }, 'norm'));

      expect(differs(before, after)).toEqual([
        { kind: 'calls', before: 'public.norm(text)', after: 'extensions.norm(text)' }
      ]);
    });

    test('says a function of pg_catalog as PostgreSQL’s, and an extension’s of the same name with the extension', () => {
      const before = callOf(functionOf({ schema: 'pg_catalog' }, 'lower'));
      const after = callOf(functionOf({ extension: 'citext' }, 'lower'));

      expect(differs(before, after)).toEqual([
        { kind: 'uses', before: 'lower(text) of PostgreSQL', after: 'lower(text) of citext' }
      ]);
    });

    test('says a function that prints alike under two owners as uses, the owners alone told apart', () => {
      const before = callOf(functionOf({ extension: 'pg_trgm' }, 'similarity', [TEXT, TEXT]));
      const after = callOf(functionOf({ schema: 'public' }, 'similarity', [TEXT, TEXT]));

      expect(differs(before, after)).toEqual([
        {
          kind: 'uses',
          before: 'similarity(text, text) of pg_trgm',
          after: 'similarity(text, text) of your own (public)'
        }
      ]);
    });

    test('says a function of an extension of another name with the extension, never with a schema', () => {
      const before = callOf(functionOf({ schema: 'public' }, 'norm', [TEXT]));
      const after = callOf(functionOf({ extension: 'citext' }, 'lower', [TEXT]));

      expect(differs(before, after)).toEqual([
        { kind: 'calls', before: 'public.norm(text)', after: 'lower(text) of citext' }
      ]);
    });

    test('says two functions of one name over other argument types as calls', () => {
      const before = callOf(functionOf({ schema: 'public' }, 'norm', [TEXT]));
      const after = callOf(functionOf({ schema: 'public' }, 'norm', [INTEGER]));

      expect(differs(before, after)).toEqual([
        { kind: 'calls', before: 'public.norm(text)', after: 'public.norm(integer)' }
      ]);
    });

    test('quotes a name as SQL would, a reserved word and a capital letter', () => {
      const before = callOf(functionOf({ schema: 'public' }, 'Norm'));
      const after = callOf(functionOf({ schema: 'public' }, 'user'));

      expect(differs(before, after)).toEqual([
        { kind: 'calls', before: 'public."Norm"(text)', after: 'public."user"(text)' }
      ]);
    });
  });

  describe('an operator, a type and a collation', () => {
    test('says an operator as operator, with the types of its sides', () => {
      const before = nodeOf('OPEXPR', { opno: operatorOf({ schema: 'public' }, '=') });
      const after = nodeOf('OPEXPR', { opno: operatorOf({ schema: 'pg_catalog' }, '=') });

      expect(differs(before, after)).toEqual([
        { kind: 'operator', before: 'public.=(text, text)', after: '=(text, text)' }
      ]);
    });

    test('says a type that differs as type, SQL’s name for a type of pg_catalog', () => {
      const before = nodeOf('RELABELTYPE', { resulttype: INTEGER });
      const after = nodeOf('RELABELTYPE', { resulttype: typeOf({ schema: 'public' }, 'mood') });

      expect(differs(before, after)).toEqual([
        { kind: 'type', before: 'integer', after: 'public.mood' }
      ]);
    });

    test('says a collation that differs as collation, and none for no collation', () => {
      const before = nodeOf('FUNCEXPR', { funccollid: collationOf('C') });
      const after = nodeOf('FUNCEXPR', { funccollid: null });

      expect(differs(before, after)).toEqual([
        { kind: 'collation', before: 'public."C"', after: 'none' }
      ]);
    });
  });

  describe('a column', () => {
    test('says a column of another name as column, each side by its name', () => {
      const before = nodeOf('VAR', { varattno: { column: 'a' } });
      const after = nodeOf('VAR', { varattno: { column: 'b' } });

      expect(differs(before, after)).toEqual([{ kind: 'column', before: 'a', after: 'b' }]);
    });

    test('has no words for a whole row or a system column', () => {
      const before = nodeOf('VAR', { varattno: { column: 'a' } });
      const after = nodeOf('VAR', { varattno: { wholeRow: true } });

      expect(differs(before, after)).toBeUndefined();
    });
  });

  describe('a constant', () => {
    test('says a number that differs as constant, each side as PostgreSQL prints it', () => {
      expect(differs(integerConstant(1), integerConstant(2))).toEqual([
        { kind: 'constant', before: '1', after: '2' }
      ]);
    });

    test('has no words for a constant of a type that has none, so the tree is told by its shape', () => {
      const unknown = typeOf({ schema: 'public' }, 'shape');
      const of = (byte: number) =>
        nodeOf('CONST', {
          consttype: unknown,
          constvalue: { type: unknown, value: { bytes: [byte] } }
        });

      expect(differs(of(1), of(2))).toBeUndefined();
    });

    test('says nothing of the value of two constants that read alike, though the type differs', () => {
      // The same number under two types: only the type's own field has something to say
      const wide = builtinOf('int8');
      const before = nodeOf('CONST', { consttype: INTEGER });
      const after = nodeOf('CONST', {
        consttype: wide,
        constvalue: { type: wide, value: { bytes: [1, 0, 0, 0, 0, 0, 0, 0] } }
      });

      expect(differs(before, after)).toEqual([
        { kind: 'type', before: 'integer', after: 'bigint' }
      ]);
    });
  });

  describe('a tree walked as a whole', () => {
    test('names each leaf that differs, in the order of the table of nodes', () => {
      const before = nodeOf('FUNCEXPR', {
        funcid: functionOf({ schema: 'public' }, 'norm'),
        args: [integerConstant(1)]
      });
      const after = nodeOf('FUNCEXPR', {
        funcid: functionOf({ schema: 'extensions' }, 'norm'),
        args: [integerConstant(2)]
      });

      expect(differs(before, after)).toEqual([
        { kind: 'calls', before: 'public.norm(text)', after: 'extensions.norm(text)' },
        { kind: 'constant', before: '1', after: '2' }
      ]);
    });

    test('gives one item for each position of a list of ids that differs', () => {
      const compare = (operators: Normalized[]) => nodeOf('ROWCOMPAREEXPR', { opnos: operators });
      const eq = (schema: string) => operatorOf({ schema }, '<');

      expect(
        differs(
          compare([eq('public'), eq('public'), eq('pg_catalog')]),
          compare([eq('public'), eq('other'), eq('pg_catalog')])
        )
      ).toEqual([
        { kind: 'operator', before: 'public.<(text, text)', after: 'other.<(text, text)' }
      ]);
    });

    test('gives each position of a list of ids that differs, when two do', () => {
      const compare = (operators: Normalized[]) => nodeOf('ROWCOMPAREEXPR', { opnos: operators });
      const op = (schema: string, name: string) => operatorOf({ schema }, name);

      expect(
        differs(
          compare([op('public', '<'), op('public', '>'), op('pg_catalog', '=')]),
          compare([op('other', '<'), op('public', '>'), op('other', '=')])
        )
      ).toEqual([
        { kind: 'operator', before: 'public.<(text, text)', after: 'other.<(text, text)' },
        { kind: 'operator', before: '=(text, text)', after: 'other.=(text, text)' }
      ]);
    });

    test('gives each item of a list of nodes that differs, when two do', () => {
      const bool = (args: Normalized[]) => nodeOf('BOOLEXPR', { args });

      expect(
        differs(
          bool([integerConstant(1), integerConstant(2)]),
          bool([integerConstant(3), integerConstant(4)])
        )
      ).toEqual([
        { kind: 'constant', before: '1', after: '3' },
        { kind: 'constant', before: '2', after: '4' }
      ]);
    });

    test('gives each argument of a row that differs, the places a row keeps lining up', () => {
      const row = (args: Normalized[]) => nodeOf('ROWEXPR', { args });

      expect(
        differs(
          row([integerConstant(1), { nullOf: INTEGER }, integerConstant(2)]),
          row([integerConstant(3), { nullOf: INTEGER }, integerConstant(4)])
        )
      ).toEqual([
        { kind: 'constant', before: '1', after: '3' },
        { kind: 'constant', before: '2', after: '4' }
      ]);
    });

    test('is undefined for a row whose argument is a NULL on one side and a value on the other, as a NULL constant against a value is', () => {
      const row = (arg: Normalized) => nodeOf('ROWEXPR', { args: [integerConstant(1), arg] });

      expect(differs(row({ nullOf: INTEGER }), row(integerConstant(2)))).toBeUndefined();
    });

    test('is undefined for a NULL constant against a value, whose flag of NULL is a plain field', () => {
      const missing = nodeOf('CONST', {
        consttype: INTEGER,
        constvalue: { type: INTEGER, value: null },
        constisnull: 'true'
      });

      expect(differs(missing, integerConstant(2))).toBeUndefined();
    });

    test('says what two leaves say once, as two collations that become one pair', () => {
      const call = (collation: string) =>
        nodeOf('FUNCEXPR', { funccollid: collationOf(collation) });
      const bool = (args: Normalized[]) => nodeOf('BOOLEXPR', { args });

      expect(differs(bool([call('C'), call('C')]), bool([call('POSIX'), call('POSIX')]))).toEqual([
        { kind: 'collation', before: 'public."C"', after: 'public."POSIX"' }
      ]);
    });

    test('is undefined for a first leaf named beside a plain field that differs', () => {
      // The function called differs and is told; `funcretset` differs too and has no leaf to name
      const before = nodeOf('FUNCEXPR', {
        funcid: functionOf({ schema: 'public' }, 'norm'),
        funcretset: 'plain'
      });
      const after = nodeOf('FUNCEXPR', {
        funcid: functionOf({ schema: 'extensions' }, 'norm'),
        funcretset: 'other'
      });

      expect(differs(before, after)).toBeUndefined();
    });

    test('is undefined for ids of a catalog nothing is said of, the operator families', () => {
      const family = (name: string): Normalized => ({
        kind: 'operator-family',
        owner: { schema: 'pg_catalog' },
        name,
        arguments: null,
        accessMethod: 'btree'
      });
      const compare = (families: Normalized[]) =>
        nodeOf('ROWCOMPAREEXPR', { opfamilies: families });

      expect(
        differs(compare([family('integer_ops')]), compare([family('text_ops')]))
      ).toBeUndefined();
    });

    test('is undefined for a list of ids against a value that is no list', () => {
      const compare = (operators: Normalized) => nodeOf('ROWCOMPAREEXPR', { opnos: operators });

      expect(
        differs(compare([operatorOf({ schema: 'public' }, '<')]), compare(null))
      ).toBeUndefined();
    });

    test('is undefined when the two sides of an id cannot be said', () => {
      // An identity of a kind that has no words (a schema, standing where a function should be)
      const nameless: Normalized = { kind: 'schema', name: 'public' };

      expect(
        differs(
          nodeOf('FUNCEXPR', { funcid: nameless }),
          nodeOf('FUNCEXPR', { funcid: functionOf({ schema: 'public' }, 'norm') })
        )
      ).toBeUndefined();
    });

    test('is undefined for lists of ids of two lengths', () => {
      const compare = (operators: Normalized[]) => nodeOf('ROWCOMPAREEXPR', { opnos: operators });
      const eq = operatorOf({ schema: 'public' }, '<');

      expect(differs(compare([eq]), compare([eq, eq]))).toBeUndefined();
    });

    test('is undefined for two nodes of two kinds', () => {
      expect(differs(integerConstant(1), nodeOf('VAR'))).toBeUndefined();
    });

    test('is undefined for a plain field that differs, which has no leaf to name', () => {
      const and = nodeOf('BOOLEXPR', { boolop: 'and' });
      const or = nodeOf('BOOLEXPR', { boolop: 'or' });

      expect(differs(and, or)).toBeUndefined();
    });

    test('is undefined for two lists of two lengths', () => {
      const bool = (args: Normalized[]) => nodeOf('BOOLEXPR', { args });

      expect(
        differs(bool([integerConstant(1)]), bool([integerConstant(1), integerConstant(2)]))
      ).toBeUndefined();
    });

    test('is undefined for a tag the table lacks, and for trees that are equal', () => {
      const unknown: Normalized = { tag: 'NOTANODE', fields: { a: 1 } };
      const other: Normalized = { tag: 'NOTANODE', fields: { a: 2 } };

      expect(differs(unknown, other)).toBeUndefined();
      expect(differs(integerConstant(1), integerConstant(1))).toBeUndefined();
    });

    test('names nothing when one leaf cannot be named, never part of the differences', () => {
      // A call differs as `calls` and a constant of a type with no words differs beside it
      const unknown = typeOf({ schema: 'public' }, 'shape');
      const args = (byte: number): Normalized[] => [
        nodeOf('CONST', {
          consttype: unknown,
          constvalue: { type: unknown, value: { bytes: [byte] } }
        })
      ];
      const before = nodeOf('FUNCEXPR', {
        funcid: functionOf({ schema: 'public' }, 'norm'),
        args: args(1)
      });
      const after = nodeOf('FUNCEXPR', {
        funcid: functionOf({ schema: 'extensions' }, 'norm'),
        args: args(2)
      });

      expect(differs(before, after)).toBeUndefined();
    });
  });
});
