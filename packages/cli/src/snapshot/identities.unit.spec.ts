// `buildIdentities`, `missingIds` and the pure parts around them, on hand-made catalog rows and
// hand-made trees: how each catalog's row becomes an identity (an extension's member by the
// extension, an array by its element, a function by its argument types), which ids a snapshot
// still has to ask about, every id some trees hold (`idsOfTrees`, as of 2026-12-11), what an id no
// row has is, and the reads `readIdentities` makes of a client that answers from rows made by hand:
// the first always, a second for what the first brings to light, none past the cap (as of
// 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { tableOf } from '../review/sql.fixtures.ts';
import type { IdentityRow } from './catalog.ts';
import { recordOf, unsigned } from './datums.fixtures.ts';
import {
  buildIdentities,
  emptyIdentities,
  emptyIdSets,
  idsOfTrees,
  missingIds,
  readIdentities,
  sourceOf
} from './identities.ts';
import { listedIds, NO_TREES, REGCLASS_PG_CLASS, storedTreeOf } from './stored.fixtures.ts';
import { readExpression, treeReaderOf } from './trees.ts';
import type {
  Identity,
  IdentityCatalog,
  SnapshotConstraint,
  SnapshotTable,
  StoredTrees,
  TypeKind
} from './types.ts';

// A row of the answer with the fields a test doesn't care about at their plain values: a built-in
// object of `pg_catalog` that no extension owns, with no argument types and nothing of a type
function row(
  catalog: string,
  oid: number,
  name: string,
  rest: Partial<IdentityRow> = {}
): IdentityRow {
  return {
    catalog,
    oid,
    extension: null,
    namespace: 'pg_catalog',
    name,
    access_method: null,
    argument_types: null,
    type_kind: null,
    type_length: null,
    type_by_value: null,
    type_alignment: null,
    type_element: null,
    type_base: null,
    type_base_modifier: null,
    type_subtype: null,
    type_range: null,
    type_attributes: null,
    ...rest
  };
}

// A row of a base type of variable length, 4-byte aligned, with the facts a test sets
function typeRow(oid: number, name: string, rest: Partial<IdentityRow> = {}): IdentityRow {
  return row('type', oid, name, {
    type_kind: 'b',
    type_length: -1,
    type_by_value: false,
    type_alignment: 'i',
    ...rest
  });
}

// The identity of a built-in type, as `buildIdentities` names it
function builtIn(name: string, typeKind: TypeKind = 'base'): Identity {
  return {
    kind: 'type',
    owner: { schema: 'pg_catalog' },
    name,
    typeKind,
    base: null
  };
}

// What `buildIdentities` made of the id of one catalog: its identity or its problem, and nothing
// for an id no row has and nothing asked about
function nameOf(rows: IdentityRow[], catalog: IdentityCatalog, id: number, asked = emptyIdSets()) {
  return buildIdentities(rows, asked).names[catalog].get(id);
}

// The identity `buildIdentities` made of an id, or what it made of it when that is no identity
function identityOf(rows: IdentityRow[], catalog: IdentityCatalog, id: number) {
  const named = nameOf(rows, catalog, id);
  return named !== undefined && 'identity' in named ? named.identity : named;
}

// The row of `text`, which the rows of functions and operators name
const TEXT = typeRow(25, 'text');

// The row of `int4`, a type of four bytes passed by value
const INT4 = typeRow(23, 'int4', { type_length: 4, type_by_value: true });

describe('buildIdentities', () => {
  describe('a type', () => {
    test('is named by the schema it is in and its name, a built-in one in pg_catalog', () => {
      expect(nameOf([TEXT], 'type', 25)).toEqual({ identity: builtIn('text') });
    });

    test('says what kind of type it is, so an enum type and a domain of one name are two', () => {
      const asEnum = typeRow(9001, 'status', { type_kind: 'e', namespace: 'public' });
      const asDomain = typeRow(9002, 'status', {
        type_kind: 'd',
        namespace: 'public',
        type_base: 23,
        type_base_modifier: -1
      });

      const kinds = [asEnum, asDomain].map((one) => identityOf([one, INT4], 'type', one.oid));

      expect(kinds).toMatchObject([{ typeKind: 'enum' }, { typeKind: 'domain' }]);
      expect(kinds[0]).not.toEqual(kinds[1]);
    });

    test('of a domain says the type it restricts and the modifier it gives it', () => {
      const text5 = typeRow(9003, 'code', {
        type_kind: 'd',
        namespace: 'public',
        type_base: 1043,
        type_base_modifier: 9
      });
      const varchar = typeRow(1043, 'varchar');

      expect(nameOf([text5, varchar], 'type', 9003)).toEqual({
        identity: {
          kind: 'type',
          owner: { schema: 'public' },
          name: 'code',
          typeKind: 'domain',
          base: { type: builtIn('varchar'), modifier: 9 }
        }
      });
    });

    test('of a domain over another is told by both bases, and over int4 against int8 by the base', () => {
      const over = (oid: number, base: IdentityRow) => [
        typeRow(oid, 'd', {
          type_kind: 'd',
          namespace: 'public',
          type_base: base.oid,
          type_base_modifier: -1
        }),
        base
      ];
      const int8 = typeRow(20, 'int8', { type_length: 8, type_by_value: true });

      expect(nameOf(over(9004, INT4), 'type', 9004)).not.toEqual(
        nameOf(over(9004, int8), 'type', 9004)
      );
    });

    test('of a domain whose base has no row is a problem, never a guess', () => {
      const domain = typeRow(9005, 'd', {
        type_kind: 'd',
        namespace: 'public',
        type_base: 777,
        type_base_modifier: -1
      });

      expect(nameOf([domain], 'type', 9005)).toEqual({ problem: 'no type has the id 777' });
    });

    test('is named by its extension and not its schema when an extension made it', () => {
      const citext = typeRow(16_468, 'citext', { extension: 'citext', namespace: 'extensions' });

      expect(nameOf([citext], 'type', 16_468)).toEqual({
        identity: {
          kind: 'type',
          owner: { extension: 'citext' },
          name: 'citext',
          typeKind: 'base',
          base: null
        }
      });
    });

    test('is named alike by two databases that put the extension in two schemas', () => {
      const inPublic = typeRow(1, 'citext', { extension: 'citext', namespace: 'public' });
      const inExtensions = typeRow(2, 'citext', { extension: 'citext', namespace: 'extensions' });

      expect(nameOf([inExtensions], 'type', 2)).toEqual(nameOf([inPublic], 'type', 1));
    });

    test('is named through its element when it is an array, whoever the array’s row says owns it', () => {
      // PostgreSQL 15 and 16 record an extension's array type as a member of the extension, 17
      // and 18 do not
      const citext = typeRow(100, 'citext', { extension: 'citext', namespace: 'public' });
      const asMember = typeRow(101, '_citext', {
        extension: 'citext',
        namespace: 'public',
        type_element: 100
      });
      const asNoMember = typeRow(101, '_citext', { namespace: 'public', type_element: 100 });

      expect([
        nameOf([citext, asMember], 'type', 101),
        nameOf([citext, asNoMember], 'type', 101)
      ]).toEqual(
        [asMember, asNoMember].map(() => ({
          identity: {
            kind: 'array',
            of: {
              kind: 'type',
              owner: { extension: 'citext' },
              name: 'citext',
              typeKind: 'base',
              base: null
            }
          }
        }))
      );
    });

    test('is named through its range when it is a multirange', () => {
      const range = typeRow(3904, 'int4range', { type_kind: 'r', type_subtype: 23 });
      const multirange = typeRow(4451, 'int4multirange', { type_kind: 'm', type_range: 3904 });

      expect(nameOf([range, multirange], 'type', 4451)).toEqual({
        identity: { kind: 'multirange', of: builtIn('int4range', 'range') }
      });
    });

    test('is a problem when its element has no row', () => {
      const array = typeRow(101, '_thing', { type_element: 100 });

      expect(nameOf([array], 'type', 101)).toEqual({ problem: 'no type has the id 100' });
    });

    test('is a problem when it is made of itself', () => {
      const loop = typeRow(7, '_loop', { type_element: 7 });

      expect(nameOf([loop], 'type', 7)).toEqual({ problem: 'the type 7 is made of itself' });
    });

    test('is a problem, never its own row’s name, when it says it is an array but its facts cannot be built', () => {
      const odd = typeRow(101, '_odd', { type_kind: 'x', type_element: 23 });

      expect(nameOf([INT4, odd], 'type', 101)).toEqual({
        problem: 'the row of the type 101 is not one PostgreSQL writes'
      });
    });

    test('is a problem, never its own row’s name, when it is a multirange whose facts cannot be built', () => {
      const odd = typeRow(4451, 'int4multirange', {
        type_kind: 'm',
        type_alignment: 'x',
        type_range: 3904
      });

      expect(nameOf([odd], 'type', 4451)).toEqual({
        problem: 'the row of the type 4451 is not one PostgreSQL writes'
      });
    });

    test('is a problem when its facts cannot be built, as its kind is then not known', () => {
      const odd = typeRow(23, 'int4', { type_alignment: 'x' });

      expect(nameOf([odd], 'type', 23)).toEqual({
        problem: 'the row of the type 23 is not one PostgreSQL writes'
      });
    });

    test('is a problem when its row has no schema and no extension', () => {
      const homeless = typeRow(7, 'lost', { namespace: null });

      expect(nameOf([homeless], 'type', 7)).toEqual({ problem: 'the type 7 has no schema' });
    });
  });

  describe('the facts of a type', () => {
    test('keeps its length, by-value flag, alignment and kind, each letter as its word', () => {
      const types = buildIdentities([INT4, TEXT], emptyIdSets()).types;

      expect([types.get(23), types.get(25)]).toEqual([
        {
          kind: 'base',
          length: 4,
          byValue: true,
          alignment: 4,
          element: null,
          baseType: null,
          subtype: null,
          rangeType: null,
          attributes: null
        },
        {
          kind: 'base',
          length: -1,
          byValue: false,
          alignment: 4,
          element: null,
          baseType: null,
          subtype: null,
          rangeType: null,
          attributes: null
        }
      ]);
    });

    test('keeps the attributes of a composite type, a dropped one too, with their alignments', () => {
      const pair = typeRow(9100, 'pair', {
        type_kind: 'c',
        type_attributes: [
          { number: 1, name: 'a', type: 23, dropped: false, length: 4, alignment: 'i' },
          {
            number: 2,
            name: '........pg.dropped.2........',
            type: 0,
            dropped: true,
            length: 8,
            alignment: 'd'
          }
        ]
      });

      const facts = buildIdentities([pair], emptyIdSets()).types.get(9100);

      expect(facts?.attributes).toEqual([
        { number: 1, name: 'a', type: 23, dropped: false, length: 4, alignment: 4 },
        {
          number: 2,
          name: '........pg.dropped.2........',
          type: 0,
          dropped: true,
          length: 8,
          alignment: 8
        }
      ]);
    });

    test('keeps an empty list of attributes for a composite type that has none', () => {
      const empty = typeRow(9101, 'empty', { type_kind: 'c', type_attributes: [] });

      expect(buildIdentities([empty], emptyIdSets()).types.get(9101)?.attributes).toEqual([]);
    });

    test('keeps the base type of a domain, the subtype of a range and the range of a multirange', () => {
      const rows = [
        typeRow(1, 'positive', { type_kind: 'd', type_base: 23 }),
        typeRow(2, 'r', { type_kind: 'r', type_subtype: 23 }),
        typeRow(3, 'm', { type_kind: 'm', type_range: 2 })
      ];

      const types = buildIdentities(rows, emptyIdSets()).types;

      expect([types.get(1)?.baseType, types.get(2)?.subtype, types.get(3)?.rangeType]).toEqual([
        23, 23, 2
      ]);
    });

    test('keeps no facts of a row that is no type PostgreSQL writes', () => {
      const odd = typeRow(5, 'odd', { type_kind: 'z' });

      expect(buildIdentities([odd], emptyIdSets()).types.has(5)).toBe(false);
    });

    test('keeps no facts of a type whose attributes are not what the query writes', () => {
      const odd = typeRow(5, 'odd', { type_kind: 'c', type_attributes: [{ number: 'one' }] });

      expect(buildIdentities([odd], emptyIdSets()).types.has(5)).toBe(false);
    });
  });

  describe('a function and an operator', () => {
    test('are named with the identities of their argument types, in order', () => {
      const similarity = row('function', 900, 'similarity', {
        extension: 'pg_trgm',
        namespace: 'public',
        argument_types: [25, 23]
      });

      expect(nameOf([TEXT, INT4, similarity], 'function', 900)).toEqual({
        identity: {
          kind: 'function',
          owner: { extension: 'pg_trgm' },
          name: 'similarity',
          arguments: [builtIn('text'), builtIn('int4')],
          accessMethod: null
        }
      });
    });

    test('tell a function of an extension from a person’s function of the same name', () => {
      const own = row('function', 901, 'similarity', { namespace: 'other', argument_types: [25] });
      const theirs = row('function', 902, 'similarity', {
        extension: 'pg_trgm',
        namespace: 'public',
        argument_types: [25]
      });

      const names = buildIdentities([TEXT, own, theirs], emptyIdSets()).names.function;

      expect(names.get(901)).not.toEqual(names.get(902));
    });

    test('tell two functions of one name apart by their argument types', () => {
      const first = row('function', 1, 'f', { namespace: 'public', argument_types: [25] });
      const second = row('function', 2, 'f', { namespace: 'public', argument_types: [23] });

      const names = buildIdentities([TEXT, INT4, first, second], emptyIdSets()).names.function;

      expect(names.get(1)).not.toEqual(names.get(2));
    });

    test('name an operator with the side a prefix operator lacks as null', () => {
      const negate = row('operator', 500, '-', { argument_types: [0, 23] });

      expect(nameOf([INT4, negate], 'operator', 500)).toEqual({
        identity: {
          kind: 'operator',
          owner: { schema: 'pg_catalog' },
          name: '-',
          arguments: [null, builtIn('int4')],
          accessMethod: null
        }
      });
    });

    test('are a problem when an argument type has no row', () => {
      const lonely = row('function', 7, 'f', { argument_types: [99] });

      expect(nameOf([lonely], 'function', 7)).toEqual({ problem: 'no type has the id 99' });
    });
  });

  describe('the other catalogs', () => {
    test('an operator class is named with its access method', () => {
      const gin = row('operator-class', 10, 'gin_trgm_ops', {
        extension: 'pg_trgm',
        namespace: 'public',
        access_method: 'gin'
      });
      const gist = row('operator-class', 11, 'gin_trgm_ops', {
        extension: 'pg_trgm',
        namespace: 'public',
        access_method: 'gist'
      });

      const names = buildIdentities([gin, gist], emptyIdSets()).names['operator-class'];

      expect([names.get(10), names.get(10) === names.get(11)]).toEqual([
        {
          identity: {
            kind: 'operator-class',
            owner: { extension: 'pg_trgm' },
            name: 'gin_trgm_ops',
            arguments: null,
            accessMethod: 'gin'
          }
        },
        false
      ]);
    });

    test('an enum label is named by its enum type and its text', () => {
      const mood = typeRow(9001, 'mood', { type_kind: 'e', namespace: 'public' });
      const sad = row('enum-label', 9101, 'sad', { namespace: null, argument_types: [9001] });

      expect(nameOf([mood, sad], 'enum-label', 9101)).toEqual({
        identity: {
          kind: 'enum-label',
          type: {
            kind: 'type',
            owner: { schema: 'public' },
            name: 'mood',
            typeKind: 'enum',
            base: null
          },
          label: 'sad'
        }
      });
    });

    test('a schema and a role are named by their names alone', () => {
      const rows = [
        row('schema', 2200, 'public', { namespace: null }),
        row('role', 10, 'postgres', { namespace: null })
      ];

      const names = buildIdentities(rows, emptyIdSets()).names;

      expect([names.schema.get(2200), names.role.get(10)]).toEqual([
        { identity: { kind: 'schema', name: 'public' } },
        { identity: { kind: 'role', name: 'postgres' } }
      ]);
    });

    test('a relation, a collation and a text search configuration are named by owner and name', () => {
      const rows = [
        row('relation', 1259, 'pg_class'),
        row('collation', 100, 'default'),
        row('text-search-configuration', 3748, 'simple')
      ];

      const names = buildIdentities(rows, emptyIdSets()).names;

      expect([
        names.relation.get(1259),
        names.collation.get(100),
        names['text-search-configuration'].get(3748)
      ]).toEqual([
        {
          identity: {
            kind: 'relation',
            owner: { schema: 'pg_catalog' },
            name: 'pg_class',
            arguments: null,
            accessMethod: null
          }
        },
        {
          identity: {
            kind: 'collation',
            owner: { schema: 'pg_catalog' },
            name: 'default',
            arguments: null,
            accessMethod: null
          }
        },
        {
          identity: {
            kind: 'text-search-configuration',
            owner: { schema: 'pg_catalog' },
            name: 'simple',
            arguments: null,
            accessMethod: null
          }
        }
      ]);
    });
  });

  describe('an id no row has', () => {
    test('is a problem, never a guess, when it was asked about', () => {
      const asked = emptyIdSets();
      asked.operator.add(99);

      expect(nameOf([], 'operator', 99, asked)).toEqual({
        problem: 'no operator has the id 99'
      });
    });

    test('is not there when nothing asked about it', () => {
      expect(nameOf([], 'operator', 99)).toBeUndefined();
    });

    test('is a problem in its own catalog, whatever another catalog holds under that number', () => {
      const asked = emptyIdSets();
      asked.type.add(5);

      const names = buildIdentities([row('operator', 5, '=', { argument_types: [0, 0] })], asked);

      expect(names.names.type.get(5)).toEqual({ problem: 'no type has the id 5' });
    });
  });

  test('ignores a row of a catalog that is none', () => {
    const names = buildIdentities([row('nonsense', 1, 'x')], emptyIdSets()).names;

    expect([...names.type.keys(), ...names.operator.keys()]).toEqual([]);
  });
});

describe('emptyIdentities', () => {
  test('names nothing in any catalog, and knows no type', () => {
    const identities = emptyIdentities();

    expect([
      Object.values(identities.names).every((names) => names.size === 0),
      identities.types.size
    ]).toEqual([true, 0]);
  });

  test('gives each call maps of its own', () => {
    expect(emptyIdentities().names.type).not.toBe(emptyIdentities().names.type);
  });
});

describe('sourceOf', () => {
  test('answers a constant’s reading from what the identities hold, and with nothing for the rest', () => {
    const identities = buildIdentities([INT4], emptyIdSets());

    const source = sourceOf('little', identities);

    expect([
      source.byteOrder,
      source.type(23)?.length,
      source.type(24),
      source.identity('type', 23),
      source.identity('type', 24)
    ]).toEqual(['little', 4, undefined, { identity: builtIn('int4') }, undefined]);
  });
});

// The trees of a table holding one expression as `readExpression` reads it on PostgreSQL 16
function treesOf(text: string, where: 'default' | 'check' | 'predicate' | 'bound'): StoredTrees {
  const read = readExpression(text, treeReaderOf(16));
  const tree = read?.tree ?? null;
  return {
    columns: [{ name: 'a', default: where === 'default' ? tree : null, generated: null }],
    constraints:
      where === 'check'
        ? [
            {
              name: 'ck',
              period: false,
              check: tree,
              referencedColumns: [],
              backing: null,
              primaryForeignEquality: [],
              primaryEquality: [],
              foreignEquality: [],
              exclusion: [],
              printed: { check: null, equality: [], references: [] }
            }
          ]
        : [],
    indexes:
      where === 'predicate'
        ? [
            {
              name: 'i',
              expressions: null,
              predicate: tree,
              operatorClasses: [],
              collations: [],
              keyOptions: [],
              classOptions: [],
              printed: { keys: [], predicate: null, references: [] }
            }
          ]
        : [],
    partition: { bound: where === 'bound' ? tree : null, key: null }
  };
}

// The constant 5 of type integer as PostgreSQL 16 writes it
const CONST_5 =
  '{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false :location -1 :constvalue 4 [ 5 0 0 0 0 0 0 0 ]}';

// The check `a > 5` over the first column
const A_GREATER_THAN_5 =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 :location -1} ' +
  `${CONST_5}) :location -1}`;

describe('missingIds', () => {
  // The table of nodes of PostgreSQL 16, which the texts above are written for
  const fields = nodeFieldsOf(16);

  test('lists the ids a tree holds, by catalog: operators, types and the constant’s type', () => {
    const table = tableOf(1, 't', [], { trees: treesOf(A_GREATER_THAN_5, 'check') });

    expect(listedIds(missingIds([table], fields, 'little', emptyIdentities()))).toEqual({
      operator: [521],
      type: [16, 23]
    });
  });

  test('looks in every place a table stores an expression', () => {
    const places = (['default', 'check', 'predicate', 'bound'] as const).map((where) =>
      listedIds(
        missingIds(
          [tableOf(1, 't', [], { trees: treesOf(CONST_5, where) })],
          fields,
          'little',
          emptyIdentities()
        )
      )
    );

    expect(places).toEqual([{ type: [23] }, { type: [23] }, { type: [23] }, { type: [23] }]);
  });

  test('does not list an id the identities name already', () => {
    const table = tableOf(1, 't', [], { trees: treesOf(A_GREATER_THAN_5, 'check') });
    const known = buildIdentities(
      [INT4, row('operator', 521, '>', { argument_types: [23, 23] })],
      emptyIdSets()
    );

    expect(listedIds(missingIds([table], fields, 'little', known))).toEqual({ type: [16] });
  });

  test('lists the id a regclass constant holds, read from its bytes before its type is known', () => {
    const table = tableOf(1, 't', [], { trees: treesOf(REGCLASS_PG_CLASS, 'default') });

    expect(listedIds(missingIds([table], fields, 'little', emptyIdentities()))).toEqual({
      relation: [1259],
      type: [2205]
    });
  });

  test('reads the id of a regclass constant from the other end of the word on a big-endian server', () => {
    const big = REGCLASS_PG_CLASS.replace('[ -21 4 0 0 0 0 0 0 ]', '[ 0 0 0 0 0 0 4 -21 ]');
    const table = tableOf(1, 't', [], { trees: treesOf(big, 'default') });

    expect(listedIds(missingIds([table], fields, 'big', emptyIdentities()))).toEqual({
      relation: [1259],
      type: [2205]
    });
  });

  test('lists no relation for a regclass constant of an unknown byte order', () => {
    const table = tableOf(1, 't', [], { trees: treesOf(REGCLASS_PG_CLASS, 'default') });

    expect(listedIds(missingIds([table], fields, 'unknown', emptyIdentities()))).toEqual({
      type: [2205]
    });
  });

  test('never lists the id 0, which names nothing', () => {
    const none = REGCLASS_PG_CLASS.replace('[ -21 4 0 0 0 0 0 0 ]', '[ 0 0 0 0 0 0 0 0 ]');
    const table = tableOf(1, 't', [], { trees: treesOf(none, 'default') });

    expect(listedIds(missingIds([table], fields, 'little', emptyIdentities()))).toEqual({
      type: [2205]
    });
  });

  test('lists the operator classes and collations of an index’s keys and a partition key’s', () => {
    const trees: StoredTrees = {
      ...NO_TREES,
      indexes: [
        {
          name: 'i',
          expressions: null,
          predicate: null,
          operatorClasses: [10_010, 10_020],
          collations: [0, 100],
          keyOptions: [0, 0],
          classOptions: [[], []],
          printed: { keys: [null, null], predicate: null, references: [] }
        }
      ],
      partition: {
        bound: null,
        key: {
          strategy: 'range',
          columns: [1],
          operatorClasses: [10_030],
          collations: [0],
          expressions: null
        }
      }
    };

    expect(
      listedIds(missingIds([tableOf(1, 't', [], { trees })], fields, 'little', emptyIdentities()))
    ).toEqual({
      collation: [100],
      'operator-class': [10_010, 10_020, 10_030]
    });
  });

  test('lists the operators of a constraint and the table a foreign key points at', () => {
    const foreignKey: SnapshotConstraint = {
      oid: 7,
      name: 'fk',
      kind: 'foreign-key',
      definition: 'FOREIGN KEY (a) REFERENCES public.parent(id)',
      columns: [1],
      columnNames: ['a'],
      deferrable: false,
      deferred: false,
      validated: true,
      enforced: true,
      references: {
        tableOid: 50,
        namespace: 'public',
        name: 'parent',
        columns: [1],
        columnNames: ['id'],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      },
      checkStored: null,
      noInherit: false,
      backingIndexOid: null,
      backingStored: null
    };
    const trees: StoredTrees = {
      ...NO_TREES,
      constraints: [
        {
          name: 'fk',
          period: false,
          check: null,
          referencedColumns: [],
          backing: null,
          primaryForeignEquality: [96],
          primaryEquality: [97],
          foreignEquality: [98],
          exclusion: [1752],
          printed: { check: null, equality: [], references: [] }
        }
      ]
    };
    const table: SnapshotTable = tableOf(1, 't', [], { constraints: [foreignKey], trees });

    expect(listedIds(missingIds([table], fields, 'little', emptyIdentities()))).toEqual({
      operator: [96, 97, 98, 1752],
      relation: [50]
    });
  });

  test('skips a tree that could not be read, and every tree when the major has no table', () => {
    const unread: StoredTrees = {
      ...NO_TREES,
      columns: [{ name: 'a', default: { problem: 'unread' }, generated: null }]
    };
    const table = tableOf(1, 't', [], { trees: treesOf(A_GREATER_THAN_5, 'check') });

    expect([
      listedIds(
        missingIds([tableOf(1, 't', [], { trees: unread })], fields, 'little', emptyIdentities())
      ),
      listedIds(missingIds([table], undefined, 'little', emptyIdentities()))
    ]).toEqual([{}, {}]);
  });

  test('lists nothing for a snapshot that holds no id', () => {
    expect(listedIds(missingIds([tableOf(1, 't')], fields, 'little', emptyIdentities()))).toEqual(
      {}
    );
  });

  test('does not list a type the identities name already, even when its facts could not be built', () => {
    // The row of `int4` names the type, but is no row PostgreSQL writes, so no facts are made of it:
    // asking about the id again would answer the same row
    const table = tableOf(1, 't', [], { trees: treesOf(CONST_5, 'default') });
    const unreadable = typeRow(23, 'int4', {
      type_length: 4,
      type_by_value: true,
      type_alignment: 'x'
    });
    const known = buildIdentities([unreadable], emptyIdSets());

    expect(listedIds(missingIds([table], fields, 'little', known))).toEqual({});
  });
});

// The row of a composite type with one attribute, `a`, of the type `next`: a composite, of variable
// length and aligned to eight bytes, unless `next` is the integer 23, of four bytes
function compositeRow(id: number, next: number): IdentityRow {
  const integer = next === 23;
  const attribute = {
    number: 1,
    name: 'a',
    type: next,
    dropped: false,
    length: integer ? 4 : -1,
    alignment: integer ? 'i' : 'd'
  };
  return typeRow(id, `c${id}`, {
    namespace: 'public',
    type_kind: 'c',
    type_alignment: 'd',
    type_attributes: [attribute]
  });
}

// The default of a column that is a constant of the first of `chain`, each type holding the next
// as its one attribute and the last holding the integer 1, as a little-endian server writes it
function defaultHolding(chain: readonly number[]): StoredTrees {
  const last = chain.at(-1) ?? 0;
  const innermost = recordOf(last, [{ bytes: unsigned(1, 4, 'little'), alignment: 4 }], 'little');
  const bytes = chain
    .slice(0, -1)
    .toReversed()
    .reduce<number[]>(
      (inside, type) => recordOf(type, [{ bytes: inside, alignment: 8 }], 'little'),
      innermost
    );
  const constant =
    `{CONST :consttype ${chain[0]} :consttypmod -1 :constcollid 0 :constlen -1 :constbyval false ` +
    `:constisnull false :location -1 :constvalue ${bytes.length} [ ${bytes.join(' ')} ]}`;
  return treesOf(constant, 'default');
}

// A client that answers each statement with the rows it holds for the ids the statement asks
// about, and keeps what each statement asked
function clientHolding(rows: IdentityRow[]) {
  const asked: number[][][] = [];
  return {
    asked,
    query: (_statement: string, parameters: number[][]) => {
      asked.push(parameters);
      const ids = new Set(parameters.flat());
      return Promise.resolve({ rows: rows.filter((one) => ids.has(Number(one.oid))) });
    }
  };
}

describe('idsOfTrees', () => {
  // The table of nodes of PostgreSQL 16, which the texts above are written for
  const fields = nodeFieldsOf(16);

  test('lists every id the trees hold, by catalog, those the identities name too', () => {
    const known = buildIdentities(
      [INT4, row('operator', 521, '>', { argument_types: [23, 23] })],
      emptyIdSets()
    );

    const found = idsOfTrees(
      [storedTreeOf(A_GREATER_THAN_5), storedTreeOf(CONST_5)],
      fields,
      'little',
      known
    );

    expect(listedIds(found)).toEqual({ operator: [521], type: [16, 23] });
  });

  test('lists the id a registered constant holds, never the id 0', () => {
    const none = REGCLASS_PG_CLASS.replace('[ -21 4 0 0 0 0 0 0 ]', '[ 0 0 0 0 0 0 0 0 ]');

    expect([
      listedIds(idsOfTrees([storedTreeOf(REGCLASS_PG_CLASS)], fields, 'little', emptyIdentities())),
      listedIds(idsOfTrees([storedTreeOf(none)], fields, 'little', emptyIdentities()))
    ]).toEqual([{ relation: [1259], type: [2205] }, { type: [2205] }]);
  });

  test('finds nothing in no tree, in a tree that could not be read, and with no table of nodes', () => {
    expect([
      listedIds(idsOfTrees([null, { problem: 'unread' }], fields, 'little', emptyIdentities())),
      listedIds(idsOfTrees([storedTreeOf(CONST_5)], undefined, 'little', emptyIdentities()))
    ]).toEqual([{}, {}]);
  });
});

describe('readIdentities', () => {
  // The table of nodes of PostgreSQL 16, which the texts above are written for
  const fields = nodeFieldsOf(16);

  test('sends its first statement for a snapshot that holds no id, with an empty list for each catalog', async () => {
    const client = clientHolding([]);

    await readIdentities(client, [tableOf(1, 't')], fields, 'little');

    expect(client.asked).toEqual([Array.from({ length: 12 }, () => [])]);
  });

  test('sends one statement when its answer names every id there is', async () => {
    const client = clientHolding([INT4]);
    const table = tableOf(1, 't', [], { trees: treesOf(CONST_5, 'default') });

    const identities = await readIdentities(client, [table], fields, 'little');

    expect([client.asked.length, identities.names.type.get(23)]).toEqual([
      1,
      { identity: builtIn('int4') }
    ]);
  });

  test('asks again for the ids its answer brought to light, and stops when nothing is left', async () => {
    // The first read names the composite and the second the integer it holds
    const client = clientHolding([compositeRow(9001, 23), INT4]);
    const table = tableOf(1, 't', [], { trees: defaultHolding([9001]) });

    await readIdentities(client, [table], fields, 'little');

    expect(client.asked.map((parameters) => parameters[0])).toEqual([[9001], [23]]);
  });

  test('stops after the third statement, and leaves each id still unnamed a problem', async () => {
    // Each answer names one more composite of the chain and brings the next to light: the fourth
    // comes to light after the last read
    const chain = [9001, 9002, 9003, 9004];
    const rows = [
      compositeRow(9001, 9002),
      compositeRow(9002, 9003),
      compositeRow(9003, 9004),
      compositeRow(9004, 23),
      INT4
    ];
    const table = tableOf(1, 't', [], { trees: defaultHolding(chain) });
    const client = clientHolding(rows);

    const identities = await readIdentities(client, [table], fields, 'little');

    expect([
      client.asked.map((parameters) => parameters[0]),
      identities.names.type.get(9004)
    ]).toEqual([
      [[9001], [9002], [9003]],
      { problem: 'not read: it came to light after the last of the 3 reads a snapshot makes' }
    ]);
  });
});
