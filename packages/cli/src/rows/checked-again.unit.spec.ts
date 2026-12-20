// `checkedAgainOf`: what PostgreSQL tries again over the converted values of a column (as of
// 2026-12-20), read from the head's snapshot: a primary key, unique or exclusion constraint, a
// unique index, any index whose expression or condition reads the column, a validated and enforced
// check that reads it, a foreign key of the table or of another that points at it; never a plain
// index over the column alone, one only `INCLUDE`s it, a NOT VALID or NOT ENFORCED check or foreign
// key, nor what the same change adds or replaces; a tree that cannot be read is named; the
// partitions' own objects at any depth and a check they received named once; and, among them, the
// checks and indexes whose arithmetic with the column comes out in a narrower integer than the
// column had, for each operator and function that can overflow and each that cannot

import { describe, expect, test } from 'bun:test';

import type { Change, TableName } from '../diff/types.ts';
import { at, constraint as constraintOf, indexOf } from '../review/review.fixtures.ts';
import { columnOf, snapshotOf, tableOf } from '../review/sql.fixtures.ts';
import {
  NO_TREES,
  PLAIN_BACKING,
  storedTreeOf,
  treesOfConstraints,
  treesOfIndexes
} from '../snapshot/stored.fixtures.ts';
import type {
  ConstraintTrees,
  IdentityResult,
  IndexTrees,
  Snapshot,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotTable,
  StoredTree,
  TypeFacts
} from '../snapshot/types.ts';
import { checkedAgainOf } from './checked-again.ts';
import type { ObjectName } from './types.ts';

// The id of the operator `+` in the head's identities, which the trees below hold
const PLUS = 1;
// The id of the operator `-`
const MINUS = 2;
// The id of the operator `*`
const TIMES = 3;
// The id of the operator `/`
const DIVIDE = 4;
// The id of the operator `@`
const ABSOLUTE_OPERATOR = 5;
// The id of the operator `%`
const MODULO = 6;
// The id of the operator `>`
const GREATER = 7;
// The id of the operator `<<`
const SHIFT = 8;
// The id of the function `abs`
const ABS = 10;
// The id of the function `mod`
const MOD = 11;
// The id of the type `boolean`
const BOOL = 16;
// The id of the type `bigint`
const BIGINT = 20;
// The id of the type `smallint`
const SMALLINT = 21;
// The id of the type `integer`
const INTEGER = 23;
// The id of the type `numeric`
const NUMERIC = 1700;
// The id of the composite type of a row of the table, which a whole-row variable has
const ROW_TYPE = 90_010;
// An id the head's identities do not name
const UNNAMED = 90_011;

// The number of the column `id` of the table the specs ask about
const ID = 1;
// The number of the column `v`, the one converted
const V = 2;
// The number of the column `n`
const N = 3;

// A function or an operator of `pg_catalog`, as the head's identities name one
function builtIn(kind: 'function' | 'operator', name: string): IdentityResult {
  return {
    identity: { kind, owner: { schema: 'pg_catalog' }, name, arguments: null, accessMethod: null }
  };
}

// A base type of `pg_catalog`, as the head's identities name one
function builtInType(name: string): IdentityResult {
  return {
    identity: {
      kind: 'type',
      owner: { schema: 'pg_catalog' },
      name,
      typeKind: 'base',
      base: null
    }
  };
}

// What a constant of each type is, so a tree that holds one is read whole
function facts(length: number): TypeFacts {
  return {
    kind: 'base',
    length,
    byValue: true,
    alignment: length,
    element: null,
    baseType: null,
    subtype: null,
    rangeType: null,
    attributes: null
  };
}

// A head of the tables given, whose identities name the operators, functions and types of the trees
function headOf(tables: SnapshotTable[]): Snapshot {
  const snapshot = snapshotOf(tables);
  const { names } = snapshot.identities;
  return {
    ...snapshot,
    identities: {
      names: {
        ...names,
        operator: new Map([
          [PLUS, builtIn('operator', '+')],
          [MINUS, builtIn('operator', '-')],
          [TIMES, builtIn('operator', '*')],
          [DIVIDE, builtIn('operator', '/')],
          [ABSOLUTE_OPERATOR, builtIn('operator', '@')],
          [MODULO, builtIn('operator', '%')],
          [GREATER, builtIn('operator', '>')],
          [SHIFT, builtIn('operator', '<<')]
        ]),
        function: new Map([
          [ABS, builtIn('function', 'abs')],
          [MOD, builtIn('function', 'mod')]
        ]),
        type: new Map([
          [BOOL, builtInType('bool')],
          [BIGINT, builtInType('int8')],
          [SMALLINT, builtInType('int2')],
          [INTEGER, builtInType('int4')],
          [NUMERIC, builtInType('numeric')],
          [ROW_TYPE, builtInType('rates')]
        ])
      },
      types: new Map([
        [BOOL, facts(1)],
        [SMALLINT, facts(2)],
        [INTEGER, facts(4)],
        [BIGINT, facts(8)]
      ])
    }
  };
}

// A variable of the table: its column's number, of the type given
function variable(attno: number, type = INTEGER, level = 0): string {
  return (
    `{VAR :varno 1 :varattno ${attno} :vartype ${type} :vartypmod -1 :varcollid 0 ` +
    `:varnullingrels (b) :varlevelsup ${level} :varnosyn 1 :varattnosyn ${attno} :location -1}`
  );
}

// A constant of an integer type, which reads no column
function constant(type = INTEGER): string {
  const length = type === BIGINT ? 8 : 4;
  return (
    `{CONST :consttype ${type} :consttypmod -1 :constcollid 0 :constlen ${length} :constbyval true ` +
    `:constisnull false :location -1 :constvalue ${length} [ 5 0 0 0 0 0 0 0 ]}`
  );
}

// An operator expression of the operator and result type given, over the arguments
function operator(opno: number, type: number, ...args: string[]): string {
  return (
    `{OPEXPR :opno ${opno} :opfuncid 0 :opresulttype ${type} :opretset false :opcollid 0 ` +
    `:inputcollid 0 :args (${args.join(' ')}) :location -1}`
  );
}

// A call of the function given, over the arguments
function call(funcid: number, type: number, ...args: string[]): string {
  return (
    `{FUNCEXPR :funcid ${funcid} :funcresulttype ${type} :funcretset false :funcvariadic false ` +
    `:funcformat 0 :funccollid 0 :inputcollid 0 :args (${args.join(' ')}) :location -1}`
  );
}

// A cast of no work around a value, which makes the variable it holds one level deeper
function relabelled(inner: string): string {
  return (
    `{RELABELTYPE :arg ${inner} :resulttype ${INTEGER} :resulttypmod -1 :resultcollid 0 ` +
    `:relabelformat 0 :location -1}`
  );
}

// A comparison of the first argument with a constant, which is what a check or a condition says of
// the arithmetic it holds
function greaterThan(inner: string): string {
  return operator(GREATER, BOOL, inner, constant());
}

// A tree read from its text, or the test fails
function tree(text: string): StoredTree {
  return storedTreeOf(text);
}

// A key or a check held by the head's table, with the trees it keeps (a check's `check`, a key's
// `backing` from `PLAIN_BACKING` unless given)
interface HeldConstraint {
  constraint: SnapshotConstraint;
  trees?: Partial<ConstraintTrees>;
}

// An index held by the head's table, with the trees it keeps (`expressions`, `predicate`)
interface HeldIndex {
  index: SnapshotIndex;
  trees?: Partial<IndexTrees>;
}

// A table of `public` named `rates` (oid 10) with `id`, `v` and `n`, holding the constraints and
// indexes given, each with its trees, or what else the parts say
function rates(
  held: { constraints?: HeldConstraint[]; indexes?: HeldIndex[] } = {},
  parts: Partial<SnapshotTable> = {}
): SnapshotTable {
  const constraints = held.constraints ?? [];
  const indexes = held.indexes ?? [];
  return tableOf(10, 'rates', [columnOf('id'), columnOf('v'), columnOf('n', 'text')], {
    constraints: constraints.map(({ constraint }) => constraint),
    indexes: indexes.map(({ index }) => index),
    trees: {
      ...NO_TREES,
      constraints: treesOfConstraints(constraints.map(({ constraint }) => constraint)).map(
        (base, place) => ({ ...base, ...constraints[place]?.trees })
      ),
      indexes: treesOfIndexes(indexes.map(({ index }) => index)).map((base, place) => ({
        ...base,
        ...indexes[place]?.trees
      }))
    },
    ...parts
  });
}

// A unique key over the columns given, or what else the parts say
function key(
  name: string,
  columns: number[],
  parts: Partial<SnapshotConstraint> = {}
): HeldConstraint {
  return { constraint: constraintOf(name, `UNIQUE (…)`, { kind: 'unique', columns, ...parts }) };
}

// A check, validated and enforced unless the parts say otherwise, whose stored tree is the one given
function check(
  name: string,
  expression: string,
  parts: Partial<SnapshotConstraint> = {}
): HeldConstraint {
  return {
    constraint: constraintOf(name, `CHECK (…)`, {
      kind: 'check',
      columns: [V],
      checkStored: 'x',
      ...parts
    }),
    trees: { check: tree(expression) }
  };
}

// A foreign key over the columns given to the table of `oid` and the column of its number
function foreignKey(
  name: string,
  columns: number[],
  to: { oid: number; name: string; column: number },
  parts: Partial<SnapshotConstraint> = {}
): HeldConstraint {
  return {
    constraint: constraintOf(name, 'FOREIGN KEY (…)', {
      kind: 'foreign-key',
      columns,
      references: {
        tableOid: to.oid,
        namespace: 'public',
        name: to.name,
        columns: [to.column],
        columnNames: ['v'],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      },
      ...parts
    })
  };
}

// An index over the columns given, with the trees given of its expressions and condition
function indexOver(
  name: string,
  columns: number[],
  parts: Partial<SnapshotIndex> = {},
  trees: Partial<IndexTrees> = {}
): HeldIndex {
  return { index: indexOf(name, 'CREATE INDEX …', { columns, ...parts }), trees };
}

// What the table of the finding asks of the head with the column `v`, which was `bigint` before
function again(
  tables: SnapshotTable[],
  options: { before?: string; changes?: readonly Change[]; table?: TableName; column?: string } = {}
) {
  return checkedAgainOf({
    head: headOf(tables),
    changes: options.changes ?? [],
    table: options.table ?? at('rates'),
    column: options.column ?? 'v',
    before: options.before ?? 'bigint'
  });
}

// The names of what is tried again, each as a line writes it
function namesOf(objects: readonly ObjectName[]): string[] {
  return objects.map(({ name, table }) => (table === null ? name : `${table}.${name}`));
}

// The names of what is tried again for the table's own objects given
function tried(held: Parameters<typeof rates>[0], options: Parameters<typeof again>[1] = {}) {
  return namesOf(again([rates(held)], options).again);
}

describe('checkedAgainOf: what is tried again', () => {
  describe('keys', () => {
    test.each([
      ['a primary key', 'primary-key' as const],
      ['a unique constraint', 'unique' as const],
      ['an exclusion constraint', 'exclusion' as const]
    ])('names %s whose key holds the column', (_, kind) => {
      const held = { constraints: [key('rates_v_key', [V], { kind })] };

      expect(tried(held)).toEqual(['rates_v_key']);
    });

    test('names a key that holds the column among others, and none that holds another column', () => {
      const held = { constraints: [key('a_key', [ID, V]), key('b_key', [ID]), key('c_key', [N])] };

      expect(tried(held)).toEqual(['a_key']);
    });

    test('names a unique constraint whose index has an expression that reads the column', () => {
      const held = {
        constraints: [
          {
            ...key('a_key', [0]),
            trees: {
              backing: {
                ...PLAIN_BACKING,
                expressions: tree(`(${call(ABS, INTEGER, variable(V))})`)
              }
            }
          },
          {
            ...key('b_key', [0]),
            trees: {
              backing: {
                ...PLAIN_BACKING,
                expressions: tree(`(${call(ABS, INTEGER, variable(N))})`)
              }
            }
          }
        ]
      };

      expect(tried(held)).toEqual(['a_key']);
    });

    test('names an exclusion constraint whose condition reads the column', () => {
      const held = {
        constraints: [
          {
            ...key('a_excl', [ID], { kind: 'exclusion' }),
            trees: { backing: { ...PLAIN_BACKING, predicate: tree(greaterThan(variable(V))) } }
          }
        ]
      };

      expect(tried(held)).toEqual(['a_excl']);
    });

    test('names a key whose expression reads the whole row', () => {
      const whole = call(ABS, INTEGER, variable(0, ROW_TYPE));
      const held = {
        constraints: [
          {
            ...key('a_key', [0]),
            trees: { backing: { ...PLAIN_BACKING, expressions: tree(`(${whole})`) } }
          }
        ]
      };

      expect(tried(held)).toEqual(['a_key']);
    });

    test('names an exclusion constraint with an expression whose index could not be read', () => {
      const held = {
        constraints: [{ ...key('a_excl', [0], { kind: 'exclusion' }), trees: { backing: null } }]
      };

      expect(tried(held)).toEqual(['a_excl']);
    });
  });

  describe('indexes', () => {
    test('names a unique index whose key holds the column, and none over another column', () => {
      const held = {
        indexes: [
          indexOver('a_idx', [V], { unique: true }),
          indexOver('b_idx', [ID], { unique: true })
        ]
      };

      expect(tried(held)).toEqual(['a_idx']);
    });

    test('never names a plain index over the column alone, or one that only includes it', () => {
      const held = {
        indexes: [indexOver('a_idx', [V]), indexOver('b_idx', [ID], { includes: [V] })]
      };

      expect(tried(held)).toEqual([]);
    });

    test('names a plain index whose expression reads the column, and one whose condition does', () => {
      const held = {
        indexes: [
          indexOver(
            'a_idx',
            [0],
            { expressionsStored: 'x' },
            {
              expressions: tree(`(${operator(DIVIDE, INTEGER, constant(), variable(V))})`)
            }
          ),
          indexOver(
            'b_idx',
            [ID],
            { predicateStored: 'x' },
            {
              predicate: tree(greaterThan(variable(V)))
            }
          ),
          indexOver(
            'c_idx',
            [0],
            { expressionsStored: 'x' },
            {
              expressions: tree(`(${call(ABS, INTEGER, variable(N))})`)
            }
          )
        ]
      };

      expect(tried(held)).toEqual(['a_idx', 'b_idx']);
    });

    test('names a unique index whose condition reads the column and never one that reads another', () => {
      const held = {
        indexes: [
          indexOver(
            'a_idx',
            [ID],
            { unique: true, predicateStored: 'x' },
            {
              predicate: tree(greaterThan(variable(V)))
            }
          ),
          indexOver(
            'b_idx',
            [ID],
            { unique: true, predicateStored: 'x' },
            {
              predicate: tree(greaterThan(variable(N)))
            }
          )
        ]
      };

      expect(tried(held)).toEqual(['a_idx']);
    });
  });

  describe('checks', () => {
    test('names a check that reads the column, validated and enforced, and none that reads another', () => {
      const held = {
        constraints: [
          check('a_check', greaterThan(variable(V))),
          check('b_check', greaterThan(variable(ID)), { columns: [ID] })
        ]
      };

      expect(tried(held)).toEqual(['a_check']);
    });

    test('never names a check that is NOT VALID or NOT ENFORCED', () => {
      const held = {
        constraints: [
          check('a_check', greaterThan(variable(V)), { validated: false }),
          check('b_check', greaterThan(variable(V)), { validated: false, enforced: false }),
          check('c_check', greaterThan(variable(V)), { enforced: false })
        ]
      };

      expect(tried(held)).toEqual([]);
    });

    test('names a check that reads the whole row', () => {
      const held = {
        constraints: [check('a_check', greaterThan(call(ABS, INTEGER, variable(0, ROW_TYPE))))]
      };

      expect(tried(held)).toEqual(['a_check']);
    });

    test('never takes a variable of an outer level for the column', () => {
      const held = { constraints: [check('a_check', greaterThan(variable(V, INTEGER, 1)))] };

      expect(tried(held)).toEqual([]);
    });
  });

  describe('foreign keys', () => {
    test('names a foreign key of the table whose own columns hold the column, validated and enforced', () => {
      const held = {
        constraints: [
          foreignKey('a_fkey', [V], { oid: 20, name: 'other', column: 1 }),
          foreignKey('b_fkey', [ID], { oid: 20, name: 'other', column: 1 }),
          foreignKey('c_fkey', [V], { oid: 20, name: 'other', column: 1 }, { validated: false }),
          foreignKey('d_fkey', [V], { oid: 20, name: 'other', column: 1 }, { enforced: false })
        ]
      };

      expect(tried(held)).toEqual(['a_fkey']);
    });

    test('names a foreign key of another table that points at the column, with its table', () => {
      const invoices = tableOf(20, 'invoices', [columnOf('rate')], {
        constraints: [
          foreignKey('invoices_rate_fkey', [1], { oid: 10, name: 'rates', column: V }).constraint
        ],
        trees: { ...NO_TREES, constraints: treesOfConstraints([]) }
      });

      expect(namesOf(again([rates(), invoices]).again)).toEqual(['invoices.invoices_rate_fkey']);
    });

    test('names it with its schema when its table is outside `public`', () => {
      const invoices = tableOf(20, 'invoices', [columnOf('rate')], {
        namespace: 'billing',
        constraints: [
          foreignKey('invoices_rate_fkey', [1], { oid: 10, name: 'rates', column: V }).constraint
        ]
      });

      expect(namesOf(again([rates(), invoices]).again)).toEqual([
        'billing.invoices.invoices_rate_fkey'
      ]);
    });

    test('never names a foreign key that points at another column, is NOT VALID or NOT ENFORCED', () => {
      const invoices = tableOf(20, 'invoices', [columnOf('rate')], {
        constraints: [
          foreignKey('a_fkey', [1], { oid: 10, name: 'rates', column: ID }).constraint,
          foreignKey('b_fkey', [1], { oid: 10, name: 'rates', column: V }, { validated: false })
            .constraint,
          foreignKey('c_fkey', [1], { oid: 10, name: 'rates', column: V }, { enforced: false })
            .constraint,
          foreignKey('d_fkey', [1], { oid: 99, name: 'elsewhere', column: V }).constraint
        ]
      });

      expect(again([rates(), invoices]).again).toEqual([]);
    });

    test('names a foreign key of the table to itself once', () => {
      const held = {
        constraints: [foreignKey('rates_parent_fkey', [V], { oid: 10, name: 'rates', column: V })]
      };

      expect(tried(held)).toEqual(['rates_parent_fkey']);
    });
  });

  describe('trees that cannot be read', () => {
    test('names a check whose tree is a problem, and never among the overflows', () => {
      const held = {
        constraints: [{ ...check('a_check', constant()), trees: { check: { problem: 'x' } } }]
      };

      const found = again([rates(held)]);

      expect(namesOf(found.again)).toEqual(['a_check']);
      expect(found.overflows).toEqual([]);
    });

    test('names a check whose tree holds an id the head could not name', () => {
      const held = {
        constraints: [
          check('a_check', greaterThan(call(ABS, UNNAMED, variable(ID))), { columns: [ID] })
        ]
      };

      expect(tried(held)).toEqual(['a_check']);
    });

    test('names a check with no tree at all', () => {
      const held = { constraints: [{ ...check('a_check', constant()), trees: { check: null } }] };

      expect(tried(held)).toEqual(['a_check']);
    });

    test('names an index whose expression is a problem, and none whose trees hold nothing to read', () => {
      const held = {
        indexes: [
          indexOver('a_idx', [0], { expressionsStored: 'x' }, { expressions: { problem: 'x' } }),
          indexOver('b_idx', [0], { predicateStored: 'x' }, { predicate: null })
        ]
      };

      expect(tried(held)).toEqual(['a_idx']);
    });
  });
});

describe('checkedAgainOf: what is left out', () => {
  const heldKey = key('a_key', [V]);
  const heldCheck = check('a_check', greaterThan(variable(V)));
  const heldIndex = indexOver('a_idx', [V], { unique: true });
  const held = { constraints: [heldKey, heldCheck], indexes: [heldIndex] };
  const a_key = heldKey.constraint;
  const a_check = heldCheck.constraint;
  const a_idx = heldIndex.index;

  test('names nothing for a table or a column the head lacks', () => {
    expect(again([rates(held)], { table: at('gone') })).toEqual({ again: [], overflows: [] });
    expect(again([rates(held)], { column: 'gone' })).toEqual({ again: [], overflows: [] });
  });

  test('leaves out a constraint the same change adds or changes, and an index it adds or changes', () => {
    const table = at('rates');

    const cases: [string, Change][] = [
      ['a constraint added', { type: 'constraint-added', table, constraint: a_key }],
      [
        'a constraint changed',
        { type: 'constraint-changed', table, before: a_key, after: a_key, fields: ['columns'] }
      ],
      ['an index added', { type: 'index-added', table, index: a_idx }],
      [
        'an index changed',
        { type: 'index-changed', table, before: a_idx, after: a_idx, fields: ['unique'] }
      ]
    ];
    const left = cases.map(([, change]) =>
      namesOf(again([rates(held)], { changes: [change] }).again)
    );

    expect(left).toEqual([
      ['a_check', 'a_idx'],
      ['a_check', 'a_idx'],
      ['a_check', 'a_key'],
      ['a_check', 'a_key']
    ]);
  });

  test('leaves out a check the same change validates, which has a line of its own', () => {
    const table = at('rates');
    const change: Change = {
      type: 'constraint-changed',
      table,
      before: { ...a_check, validated: false },
      after: a_check,
      fields: ['validated']
    };

    expect(namesOf(again([rates(held)], { changes: [change] }).again)).toEqual(['a_idx', 'a_key']);
  });

  test('keeps a check the diff marks retyped, which PostgreSQL only re-wrote for the new type', () => {
    const change: Change = {
      type: 'constraint-changed',
      table: at('rates'),
      before: a_check,
      after: a_check,
      fields: ['check'],
      retyped: true
    };

    expect(namesOf(again([rates(held)], { changes: [change] }).again)).toEqual([
      'a_check',
      'a_idx',
      'a_key'
    ]);
  });

  test('keeps a key whose only difference is its printed form, as when a column is renamed', () => {
    const change: Change = {
      type: 'constraint-changed',
      table: at('rates'),
      before: a_key,
      after: a_key,
      fields: ['definition']
    };

    expect(namesOf(again([rates(held)], { changes: [change] }).again)).toEqual([
      'a_check',
      'a_idx',
      'a_key'
    ]);
  });

  test('keeps what the change makes again as the same rule: it is rebuilt, and so tried again', () => {
    const table = at('rates');
    const change: Change = {
      type: 'constraint-made-again',
      table,
      before: { ...a_key, oid: 99 },
      after: a_key
    };

    expect(namesOf(again([rates(held)], { changes: [change] }).again)).toEqual([
      'a_check',
      'a_idx',
      'a_key'
    ]);
  });

  test('leaves out what another table of the same name adds, and keeps the table’s own', () => {
    const other = at('rates', 'audit');
    const change: Change = { type: 'constraint-added', table: other, constraint: a_key };

    expect(namesOf(again([rates(held)], { changes: [change] }).again)).toEqual([
      'a_check',
      'a_idx',
      'a_key'
    ]);
  });

  test('looks for the column by the head’s names, whatever the change renames', () => {
    const renamed: Change = {
      type: 'column-renamed',
      table: at('rates'),
      attnum: V,
      before: 'old_v',
      after: 'v'
    };

    expect(namesOf(again([rates(held)], { changes: [renamed] }).again)).toEqual([
      'a_check',
      'a_idx',
      'a_key'
    ]);
  });

  test('names each object once, sorted by its table and then its name', () => {
    const invoices = tableOf(20, 'invoices', [columnOf('rate')], {
      constraints: [
        foreignKey('z_fkey', [1], { oid: 10, name: 'rates', column: V }).constraint,
        foreignKey('b_fkey', [1], { oid: 10, name: 'rates', column: V }).constraint
      ]
    });
    const own = {
      constraints: [key('z_key', [V]), key('m_key', [V])],
      indexes: [indexOver('a_idx', [V], { unique: true })]
    };

    expect(namesOf(again([invoices, rates(own)]).again)).toEqual([
      'invoices.b_fkey',
      'invoices.z_fkey',
      'a_idx',
      'm_key',
      'z_key'
    ]);
  });
});

// The parent of the partitions below: `rates`, partitioned
function parentOfPartitions(): SnapshotTable {
  return { ...rates(), kind: 'partitioned' };
}

// What a partition of `rates` (oid 10) is, as the snapshot says it
function partitionOfRates(of = 10, name = 'rates'): SnapshotTable['partitionOf'] {
  return { oid: of, namespace: 'public', name, bound: 'DEFAULT' };
}

describe('checkedAgainOf: the partitions', () => {
  test('names a unique index a partition declares for itself, alone, with the column found by name', () => {
    // The partition holds `v` first, where the parent holds it second
    const own = indexOver('own_idx', [1], { unique: true }).index;
    const wrong = indexOver('wrong_idx', [2], { unique: true }).index;
    const child = tableOf(11, 'rates_a', [columnOf('v'), columnOf('id'), columnOf('n', 'text')], {
      partitionOf: partitionOfRates(),
      indexes: [own, wrong],
      trees: { ...NO_TREES, indexes: treesOfIndexes([own, wrong]) }
    });

    expect(namesOf(again([parentOfPartitions(), child]).again)).toEqual(['own_idx']);
  });

  test('looks at a partition of a partition, at any depth', () => {
    const middle = rates(
      {},
      { oid: 11, name: 'rates_a', kind: 'partitioned', partitionOf: partitionOfRates() }
    );
    const deep = rates(
      { indexes: [indexOver('deep_idx', [V], { unique: true })] },
      { oid: 12, name: 'rates_a_1', partitionOf: partitionOfRates(11, 'rates_a') }
    );

    expect(namesOf(again([parentOfPartitions(), middle, deep]).again)).toEqual(['deep_idx']);
  });

  test('names a check a partition received from its parent once, and one it holds alone', () => {
    const inherited = check('rates_v_check', greaterThan(variable(V)));
    const parent = rates({ constraints: [inherited] }, { kind: 'partitioned' });
    const child = rates(
      { constraints: [inherited, check('own_check', greaterThan(variable(V)))] },
      { oid: 11, name: 'rates_a', partitionOf: partitionOfRates() }
    );

    const found = again([parent, child]);

    expect(namesOf(found.again)).toEqual(['rates_v_check', 'own_check']);
  });

  test('names a check of a partition that differs from its parent’s of the same name', () => {
    const parent = rates(
      { constraints: [check('same', greaterThan(variable(V)))] },
      { kind: 'partitioned' }
    );
    const other = check('same', greaterThan(variable(V)));
    const child = rates(
      {
        constraints: [{ ...other, constraint: { ...other.constraint, definition: 'CHECK (x)' } }]
      },
      { oid: 11, name: 'rates_a', partitionOf: partitionOfRates() }
    );

    expect(namesOf(again([parent, child]).again)).toEqual(['same', 'same']);
  });

  test('names a foreign key of another table that points at a partition’s column', () => {
    const child = rates({}, { oid: 11, name: 'rates_a', partitionOf: partitionOfRates() });
    const invoices = tableOf(20, 'invoices', [columnOf('rate')], {
      constraints: [foreignKey('fk', [1], { oid: 11, name: 'rates_a', column: V }).constraint]
    });

    expect(namesOf(again([parentOfPartitions(), child, invoices]).again)).toEqual(['invoices.fk']);
  });

  test('looks at no partition of another table', () => {
    const unrelated = rates(
      { indexes: [indexOver('other_idx', [V], { unique: true })] },
      { oid: 30, name: 'elsewhere' }
    );

    expect(again([rates(), unrelated]).again).toEqual([]);
  });
});

// The expressions of the table whose arithmetic is looked at: a check each, over the column `v`
function checksOver(expressions: Record<string, string>): HeldConstraint[] {
  return Object.entries(expressions).map(([name, expression]) =>
    check(name, greaterThan(expression))
  );
}

// The names the arithmetic of the checks overflows in, by the type, for a column that was `before`
function overflowsOf(expressions: Record<string, string>, before = 'bigint') {
  const found = again([rates({ constraints: checksOver(expressions) })], { before });
  return found.overflows.map(({ name, type }) => `${namesOf([name])[0]}: ${type}`);
}

describe('checkedAgainOf: what overflows', () => {
  const v = variable(V);

  test.each([
    ['v + 1', operator(PLUS, INTEGER, v, constant())],
    ['v - 1', operator(MINUS, INTEGER, v, constant())],
    ['v * 2', operator(TIMES, INTEGER, v, constant())],
    ['v * v', operator(TIMES, INTEGER, v, v)],
    ['- v', operator(MINUS, INTEGER, v)],
    ['@ v', operator(ABSOLUTE_OPERATOR, INTEGER, v)],
    ['abs(v)', call(ABS, INTEGER, v)],
    ['1 / v', operator(DIVIDE, INTEGER, constant(), v)],
    ['v / n', operator(DIVIDE, INTEGER, v, variable(N))]
  ])('finds %s, computed in integer, for a column that was bigint', (_, expression) => {
    expect(overflowsOf({ a_check: expression })).toEqual(['a_check: integer']);
  });

  test.each([
    ['v % 10', operator(MODULO, INTEGER, v, constant())],
    ['v << 2', operator(SHIFT, INTEGER, v, constant())],
    ['+ v', operator(PLUS, INTEGER, v)],
    ['v / 2', operator(DIVIDE, INTEGER, v, constant())],
    ['mod(v, 7)', call(MOD, INTEGER, v, constant())],
    ['v + 3000000000, in bigint', operator(PLUS, BIGINT, relabelled(v), constant(BIGINT))],
    ['v::numeric * 2', operator(TIMES, NUMERIC, relabelled(v), constant())],
    ['v > 0', operator(GREATER, BOOL, v, constant())],
    ['n * 2 > 5, which reads no `v`', operator(TIMES, INTEGER, variable(N), constant())],
    ['v of an outer level', operator(PLUS, INTEGER, variable(V, INTEGER, 1), constant())]
  ])('finds nothing in %s', (_, expression) => {
    expect(overflowsOf({ a_check: expression })).toEqual([]);
  });

  test('finds arithmetic whose argument reads the column at any depth', () => {
    const nested = operator(PLUS, INTEGER, relabelled(relabelled(v)), constant());

    expect(overflowsOf({ a_check: nested })).toEqual(['a_check: integer']);
  });

  test('finds the arithmetic among conditions that have none of it', () => {
    const both = operator(
      TIMES,
      INTEGER,
      operator(PLUS, INTEGER, variable(N), constant()),
      operator(MINUS, INTEGER, v, constant())
    );

    expect(overflowsOf({ a_check: both })).toEqual(['a_check: integer']);
  });

  test('finds arithmetic that comes out in smallint for an integer, and in both for a bigint', () => {
    const small = operator(PLUS, SMALLINT, v, v);
    const wide = operator(PLUS, INTEGER, v, constant());

    expect(overflowsOf({ a_check: small, b_check: wide }, 'integer')).toEqual([
      'a_check: smallint'
    ]);
    expect(overflowsOf({ a_check: small, b_check: wide }, 'bigint')).toEqual([
      'a_check: smallint',
      'b_check: integer'
    ]);
  });

  test('tells an object once, by the narrowest type any of its arithmetic comes out in', () => {
    const mixed = operator(
      TIMES,
      INTEGER,
      operator(PLUS, SMALLINT, v, v),
      operator(MINUS, INTEGER, v, constant())
    );

    expect(overflowsOf({ a_check: mixed })).toEqual(['a_check: smallint']);
  });

  test.each([['numeric(10,2)'], ['text'], ['character varying(5)'], ['smallint'], ['']])(
    'finds none for a column that was %p, whose arithmetic stays in its own type',
    (before) => {
      expect(overflowsOf({ a_check: operator(PLUS, INTEGER, v, constant()) }, before)).toEqual([]);
    }
  );

  test('finds no arithmetic in a check that is NOT VALID or NOT ENFORCED, which is not tried again', () => {
    const expression = operator(PLUS, INTEGER, v, constant());
    const held = {
      constraints: [
        check('a_check', greaterThan(expression), { validated: false }),
        check('b_check', greaterThan(expression), { enforced: false })
      ]
    };

    expect(again([rates(held)]).overflows).toEqual([]);
  });

  test('finds arithmetic in an index expression, an index condition and a key’s index', () => {
    const expression = operator(PLUS, INTEGER, v, constant());
    const held = {
      indexes: [
        indexOver(
          'a_idx',
          [0],
          { expressionsStored: 'x' },
          { expressions: tree(`(${expression})`) }
        ),
        indexOver(
          'b_idx',
          [ID],
          { predicateStored: 'x' },
          { predicate: tree(greaterThan(expression)) }
        )
      ],
      constraints: [
        {
          ...key('c_excl', [ID], { kind: 'exclusion' }),
          trees: { backing: { ...PLAIN_BACKING, expressions: tree(`(${expression})`) } }
        }
      ]
    };

    const found = again([rates(held)]);

    expect(found.overflows.map(({ name, type }) => `${name.name}: ${type}`)).toEqual([
      'a_idx: integer',
      'b_idx: integer',
      'c_excl: integer'
    ]);
  });

  test('finds nothing where the arithmetic reads another column and the column is read elsewhere', () => {
    // `length(n) * 2 > 5 AND v > 0`: the product reads no `v`, and the `v` read does no arithmetic
    const product = operator(
      TIMES,
      INTEGER,
      call(MOD, INTEGER, variable(N), constant()),
      constant()
    );
    const both = operator(
      GREATER,
      BOOL,
      operator(GREATER, BOOL, product, constant()),
      operator(GREATER, BOOL, v, constant())
    );
    const found = again([rates({ constraints: [check('a_check', both)] })]);

    expect(namesOf(found.again)).toEqual(['a_check']);
    expect(found.overflows).toEqual([]);
  });

  test.each([
    ['an expression in integer and a condition in smallint', INTEGER, SMALLINT, 'smallint'],
    ['an expression in smallint and a condition in integer', SMALLINT, INTEGER, 'smallint']
  ])(
    'tells an index by the narrowest of its two trees: %s',
    (_, expressionType, conditionType, type) => {
      const held = {
        indexes: [
          indexOver(
            'a_idx',
            [0],
            { expressionsStored: 'x', predicateStored: 'x' },
            {
              expressions: tree(`(${operator(PLUS, expressionType, v, constant())})`),
              predicate: tree(greaterThan(operator(PLUS, conditionType, v, constant())))
            }
          )
        ]
      };

      const found = again([rates(held)]);

      expect(found.overflows.map((one) => `${one.name.name}: ${one.type}`)).toEqual([
        `a_idx: ${type}`
      ]);
    }
  );

  test('names a foreign key never among the overflows, and a key of columns alone neither', () => {
    const held = {
      constraints: [
        key('a_key', [V]),
        foreignKey('a_fkey', [V], { oid: 20, name: 'other', column: 1 })
      ]
    };

    const found = again([rates(held)]);

    expect(namesOf(found.again)).toEqual(['a_fkey', 'a_key']);
    expect(found.overflows).toEqual([]);
  });

  test('names an overflow of another table’s object never: its check is of its own table', () => {
    const invoices = tableOf(20, 'invoices', [columnOf('rate')], {
      constraints: [foreignKey('fk', [1], { oid: 10, name: 'rates', column: V }).constraint]
    });

    expect(again([rates(), invoices]).overflows).toEqual([]);
  });

  test('gives the objects of the overflows the names the list of those tried again gives', () => {
    const invoices = tableOf(20, 'invoices', [columnOf('rate')]);
    const expression = operator(PLUS, INTEGER, v, constant());
    const held = { constraints: [check('a_check', greaterThan(expression))] };

    const found = again([rates(held), invoices]);

    expect(found.overflows.map(({ name }) => name)).toEqual(found.again);
  });
});
