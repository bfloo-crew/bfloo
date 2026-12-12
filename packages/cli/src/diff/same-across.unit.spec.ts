// `identityAcross`, `sameAcross`, `normalizeAcross` and `sameStoredAcross` on hand-built snapshots:
// what makes two stored trees one, what an id, a column number or a part held on one side only
// stands for, and every way a tree cannot be read ending in a problem, never a guess either way
// (as of 2026-12-10); what a whole comparison refuses is in compare-refusal.unit.spec.ts

import { describe, expect, test } from 'bun:test';

import type { StoredTree, TypeFacts } from '../snapshot/types.ts';
import {
  column,
  compositeFacts,
  constant,
  INTEGER_FACTS,
  named,
  NULL_INTEGER,
  nullConstant,
  parsed,
  type Parts,
  rowOf,
  snapshotOf,
  tableOf,
  variable
} from './hand-snapshots.fixtures.ts';
import { identityAcross, normalizeAcross, sameAcross, sameStoredAcross } from './same-across.ts';

// The two trees given, each in a snapshot of its own, compared by `sameAcross`
function compared(
  before: { tree: StoredTree } & Parts,
  after: { tree: StoredTree } & Parts
): ReturnType<typeof sameAcross> {
  const one = snapshotOf(before);
  const other = snapshotOf(after);
  return sameAcross(
    { snapshot: one, table: tableOf(one), tree: before.tree },
    { snapshot: other, table: tableOf(other), tree: after.tree }
  );
}

// The two trees of a part given, each as the snapshot of a table of its own holds it (`undefined`
// for no entry, `null` for none), compared by `sameStoredAcross`; the table is `public.t` on both
function storedAcross(before: StoredTree | null | undefined, after: StoredTree | null | undefined) {
  const one = snapshotOf({ types: [[23, 'integer']], facts: [[23, INTEGER_FACTS]] });
  const other = snapshotOf({ types: [[23, 'integer']], facts: [[23, INTEGER_FACTS]] });
  return sameStoredAcross(
    'default',
    'a',
    { before, after },
    {
      before: { snapshot: one, table: tableOf(one) },
      after: { snapshot: other, table: tableOf(other) }
    },
    () => SHAPE
  );
}

// The two things given as the earlier and the later side, the one that holds the part being the
// earlier when `side` is `before`
function onSide<T>(side: 'before' | 'after', holds: T, other: T): { before: T; after: T } {
  return side === 'before' ? { before: holds, after: other } : { before: other, after: holds };
}

// The whole definition of the part `sameStoredAcross` compares, on each side, which tells a part no
// leaf can be named for, and the part every item it names is under
const SHAPE = { part: 'default', kind: 'shape', before: '1', after: '2' } as const;

// What a part that differs and no leaf of it can be named for answers: its shape alone
const DIFFERS_BY_SHAPE = { same: false, differences: [SHAPE] };

// The sentence a walk of a constant of an id no name was read for ends with, for the type 41
const UNNAMED_41 =
  "the field 'consttype' of the node 'CONST' cannot be read: the type (id 41) was not named when the snapshot was read";

// What a constant of each kind of type that holds ids is refused with, on each side that may hold
// it: an `oid` (which a name replaces), an `xid` (which none does) and an `aclitem` (refused apart
// from the types of `ID_HOLDING_TYPES`), by the type's id as PostgreSQL gives it
const REFUSED_ON_A_SIDE = (
  [
    { id: 26, name: 'oid', refused: { type: 'oid', holds: 'object ids', byName: true } },
    { id: 28, name: 'xid', refused: { type: 'xid', holds: 'transaction ids', byName: false } },
    {
      id: 1033,
      name: 'aclitem',
      refused: { type: 'aclitem', holds: 'the ids of roles', byName: false }
    }
  ] as const
).flatMap((kind) => (['before', 'after'] as const).map((side) => ({ ...kind, side })));

describe('identityAcross', () => {
  test('gives the id 0 as no object in any catalog', () => {
    expect(identityAcross(snapshotOf(), 'collation', 0)).toEqual({ normalized: null });
  });

  test('gives the identity a snapshot read for an id, never the id', () => {
    expect(identityAcross(snapshotOf(), 'type', 25)).toEqual({
      normalized: named('type', 'text')
    });
  });

  test('gives a problem for an id no name was read for, never the id itself', () => {
    expect(identityAcross(snapshotOf(), 'type', 777)).toEqual({
      problem: 'the type (id 777) was not named when the snapshot was read'
    });
  });

  test('gives the problem a name was not read with', () => {
    const snapshot = snapshotOf({ problems: [[778, 'not read: it came to light late']] });

    expect(identityAcross(snapshot, 'type', 778)).toEqual({
      problem: 'not read: it came to light late'
    });
  });
});

describe('sameAcross', () => {
  test('tells two trees of the same names the same, whatever the ids and the locations', () => {
    // The same constant of the type `integer` in two databases that number it 23 and 41, with
    // another location in the text: what a location says is where the text was, not what it means
    const before = compared(
      { tree: parsed(constant(1, -1, 23)), types: [[23, 'integer']], facts: [[23, INTEGER_FACTS]] },
      { tree: parsed(constant(1, 12, 41)), types: [[41, 'integer']], facts: [[41, INTEGER_FACTS]] }
    );

    expect(before).toEqual({ same: true });
  });

  test('tells another value another tree', () => {
    const facts: [number, TypeFacts][] = [[23, INTEGER_FACTS]];
    const types: [number, string][] = [[23, 'integer']];

    // Not the same, and the two walked trees given back, for what differs to be named
    expect(
      compared(
        { tree: parsed(constant(1)), types, facts },
        { tree: parsed(constant(2)), types, facts }
      )
    ).toMatchObject({ same: false, before: { tag: 'CONST' }, after: { tag: 'CONST' } });
  });

  test('tells a type of another name another tree, though the ids are alike', () => {
    const facts: [number, TypeFacts][] = [[23, INTEGER_FACTS]];

    expect(
      compared(
        { tree: parsed(constant(1)), types: [[23, 'integer']], facts },
        { tree: parsed(constant(1)), types: [[23, 'mood']], facts }
      )
    ).toMatchObject({ same: false });
  });

  test('names a column by its name, whatever its number', () => {
    // The column `b` is number 2 in one table and number 1 in the other
    const first = { tree: parsed(variable(2)), columns: [column(1, 'a'), column(2, 'b')] };
    const second = { tree: parsed(variable(1)), columns: [column(1, 'b'), column(2, 'a')] };

    expect(
      compared({ ...first, types: [[23, 'integer']] }, { ...second, types: [[23, 'integer']] })
    ).toEqual({ same: true });
  });

  test('tells two columns of other names another tree, though they hold the same number', () => {
    const types: [number, string][] = [[23, 'integer']];
    const first = { tree: parsed(variable(1)), columns: [column(1, 'a')], types };
    const second = { tree: parsed(variable(1)), columns: [column(1, 'b')], types };

    expect(compared(first, second)).toMatchObject({ same: false });
  });

  test('says the earlier side first when both cannot be read', () => {
    const found = compared(
      { tree: { problem: 'the node is not known' } },
      { tree: { problem: 'another node is not known' } }
    );

    expect(found).toStrictEqual({ problem: 'the node is not known', side: 'before' });
  });

  test.each(REFUSED_ON_A_SIDE)(
    'says what the constant of $name on the $side side was refused for, beside the side',
    ({ id, name, refused, side }) => {
      // One side holds a constant of the type, which is refused on purpose; the other holds an
      // integer
      const types: [number, string][] = [
        [23, 'integer'],
        [id, name]
      ];
      const facts: [number, TypeFacts][] = [
        [23, INTEGER_FACTS],
        [id, INTEGER_FACTS]
      ];
      const holds = { tree: parsed(constant(1, -1, id)), types, facts };
      const integer = { tree: parsed(constant(1)), types, facts };

      const { before, after } = onSide(side, holds, integer);
      const found = compared(before, after);

      expect(found).toStrictEqual({
        problem: expect.any(String),
        side,
        refused: { ...refused, valueType: named('type', name) }
      });
    }
  );

  test('gives the later side’s problem when the earlier one can be read', () => {
    const found = compared(
      { tree: parsed(constant(1)), types: [[23, 'integer']], facts: [[23, INTEGER_FACTS]] },
      { tree: parsed(constant(1, -1, 41)) }
    );

    expect(found).toEqual({ problem: UNNAMED_41, side: 'after' });
  });
});

describe('normalizeAcross', () => {
  test('refuses a tree the snapshot could not read, with the snapshot’s words', () => {
    const snapshot = snapshotOf();

    expect(
      normalizeAcross({
        snapshot,
        table: tableOf(snapshot),
        tree: { problem: "the node 'AGGREF' is not known" }
      })
    ).toEqual({ problem: "the node 'AGGREF' is not known" });
  });

  test('refuses an id no name was read for', () => {
    const snapshot = snapshotOf();

    expect(
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(constant(1, -1, 23)) })
    ).toEqual({
      problem:
        "the field 'consttype' of the node 'CONST' cannot be read: the type (id 23) was not named when the snapshot was read"
    });
  });

  test('refuses a column number that names no column, a column dropped', () => {
    const snapshot = snapshotOf({ types: [[23, 'integer']] });

    expect(
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(variable(3)) })
    ).toEqual({
      problem:
        "the field 'varattno' of the node 'VAR' cannot be read: the column number 3 of public.t names no column (one that was dropped)"
    });
  });

  test('reads the whole row and a system column, which every database numbers alike', () => {
    const snapshot = snapshotOf({ types: [[23, 'integer']] });
    const walk = (attnum: number) =>
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(variable(attnum)) });

    expect([walk(0), walk(-1)].map((found) => 'problem' in found)).toEqual([false, false]);
  });

  test('refuses a constant of a type whose facts were not read', () => {
    const snapshot = snapshotOf({ types: [[23, 'integer']] });

    expect(
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(constant(1)) })
    ).toHaveProperty('problem');
  });

  test('refuses a server whose major has no table of nodes', () => {
    const snapshot = snapshotOf({ major: 12 });

    expect(
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(variable(1)) })
    ).toEqual({ problem: 'there is no table of nodes for PostgreSQL 12' });
  });
});

describe('a typed row across two databases', () => {
  // One side of a comparison of rows: a row of the type 50, `pair`, holding the arguments given,
  // in a snapshot whose `pair` has the attributes given (the dropped ones keep their place, each
  // of the type `integer` unless it names another) and the types, a function and a domain the
  // arguments name
  function side(
    attributes: readonly (readonly [string, boolean?, number?])[],
    args: readonly string[]
  ): { tree: StoredTree } & Parts {
    return {
      tree: parsed(rowOf(50, args)),
      types: [
        [23, 'integer'],
        [20, 'bigint'],
        [50, 'pair'],
        [60, 'dom'],
        [1043, 'varchar']
      ],
      objects: [['function', 669, 'varchar']],
      facts: [
        [23, INTEGER_FACTS],
        [50, compositeFacts(attributes)]
      ]
    };
  }

  // The type ids of the attributes the specs below give a type to: `text` is always named
  const TEXT = 25;
  const BIGINT = 20;
  const DOMAIN = 60;
  const VARCHAR = 1043;

  // A call of a cast function as PostgreSQL 16 stores it, of the format and result type given,
  // over the arguments given: a length coercion is one, its first argument the input
  function cast(format: number, resultType: number, args: readonly string[]): string {
    return (
      `{FUNCEXPR :funcid 669 :funcresulttype ${resultType} :funcretset false :funcvariadic false ` +
      `:funcformat ${format} :funccollid 0 :inputcollid 0 :args (${args.join(' ')}) :location -1}`
    );
  }

  // A domain's checks over an argument, as PostgreSQL 16 stores a NULL written for an attribute of
  // a domain
  function checked(input: string): string {
    return (
      `{COERCETODOMAIN :arg ${input} :resulttype ${DOMAIN} :resulttypmod -1 :resultcollid 0 ` +
      ':coercionformat 2 :location -1}'
    );
  }

  // The two arguments of the row `ROW(1, 2)` and of `ROW(1, 3)`
  const ONE = constant(1);
  const TWO = constant(2);
  const THREE = constant(3);

  test('leaves out the place of a dropped attribute, which the other side never had', () => {
    // `pair` was made with `zz`, `a` and `b`, and `zz` was dropped, so its row holds the NULL
    // placeholder; the replay made `pair` with `a` and `b` alone
    const found = compared(
      side([['zz', true], ['a'], ['b']], [NULL_INTEGER, ONE, TWO]),
      side([['a'], ['b']], [ONE, TWO])
    );

    expect(found).toEqual({ same: true });
  });

  test('leaves out the place of a dropped attribute whatever it holds, on either side', () => {
    // A row stored before the attribute was dropped keeps its real argument in the dropped place
    const stored = side([['zz', true], ['a'], ['b']], [constant(7), ONE, TWO]);
    const replayed = side([['a'], ['b']], [ONE, TWO]);

    expect([compared(stored, replayed), compared(replayed, stored)]).toEqual([
      { same: true },
      { same: true }
    ]);
  });

  test('tells a row of an attribute dropped and added again with the same name the same', () => {
    const found = compared(
      side([['a'], ['b', true], ['b']], [ONE, NULL_INTEGER, TWO]),
      side([['a'], ['b']], [ONE, TWO])
    );

    expect(found).toEqual({ same: true });
  });

  test('fills a live place the row was stored without with a NULL, equal to a NULL written', () => {
    // The row was stored before `c` was added; the replay writes the NULL for it
    const stored = side([['a'], ['b'], ['c']], [ONE, TWO]);
    const replayed = side([['a'], ['b'], ['c']], [ONE, TWO, NULL_INTEGER]);

    expect([compared(stored, replayed), compared(replayed, stored)]).toEqual([
      { same: true },
      { same: true }
    ]);
  });

  test('tells a NULL written for a place from a value', () => {
    const found = compared(
      side([['a'], ['b']], [ONE, NULL_INTEGER]),
      side([['a'], ['b']], [ONE, TWO])
    );

    expect(found).toMatchObject({ same: false });
  });

  test('tells a row that holds another argument another row', () => {
    const found = compared(
      side([['zz', true], ['a'], ['b']], [NULL_INTEGER, ONE, TWO]),
      side([['a'], ['b']], [ONE, THREE])
    );

    expect(found).toMatchObject({ same: false });
  });

  test('tells a row of a type with an attribute more another row', () => {
    // `c` was added on one side only, and the row there holds its NULL
    const found = compared(
      side([['a'], ['b']], [ONE, TWO]),
      side([['a'], ['b'], ['c']], [ONE, TWO, NULL_INTEGER])
    );

    expect(found).toMatchObject({ same: false });
  });

  test('tells a row of the arguments in another order another row', () => {
    const found = compared(side([['a'], ['b']], [ONE, TWO]), side([['b'], ['a']], [TWO, ONE]));

    expect(found).toMatchObject({ same: false });
  });

  test('refuses a row with more arguments than its type has attributes', () => {
    const snapshot = snapshotOf(side([['a'], ['b']], [ONE, TWO, THREE]));

    expect(
      normalizeAcross({
        snapshot,
        table: tableOf(snapshot),
        tree: parsed(rowOf(50, [ONE, TWO, THREE]))
      })
    ).toEqual({
      problem:
        "the field 'args' of the node 'ROWEXPR' cannot be read: the type (id 50) has 2 attributes, and the row holds 3 arguments"
    });
  });

  test('refuses a row of a type the snapshot holds no facts for', () => {
    const snapshot = snapshotOf({ types: [[50, 'pair']] });

    expect(
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(rowOf(50, [ONE])) })
    ).toEqual({
      problem:
        "the field 'args' of the node 'ROWEXPR' cannot be read: the type (id 50) has no attributes to name"
    });
  });

  test('refuses a row of a type that is no composite', () => {
    const snapshot = snapshotOf({
      types: [
        [23, 'integer'],
        [50, 'pair']
      ],
      facts: [
        [23, INTEGER_FACTS],
        [50, INTEGER_FACTS]
      ]
    });

    expect(
      normalizeAcross({ snapshot, table: tableOf(snapshot), tree: parsed(rowOf(50, [ONE])) })
    ).toEqual({
      problem:
        "the field 'args' of the node 'ROWEXPR' cannot be read: the type (id 50) has no attributes to name"
    });
  });

  test('keeps every argument of an anonymous row, a NULL constant too', () => {
    const snapshot = snapshotOf({
      types: [
        [23, 'integer'],
        [2249, 'record']
      ],
      facts: [[23, INTEGER_FACTS]]
    });

    const found = normalizeAcross({
      snapshot,
      table: tableOf(snapshot),
      tree: parsed(rowOf(2249, [NULL_INTEGER, ONE]))
    });

    expect(found).toMatchObject({
      normalized: { fields: { args: [{ tag: 'CONST' }, { tag: 'CONST' }] } }
    });
  });

  test('tells a row of a type with no attributes the same whether it ever had one', () => {
    // `pair` made with no attribute, or with one that was dropped, whose place holds the placeholder
    const found = compared(side([], []), side([['z1', true]], [NULL_INTEGER]));

    expect(found).toEqual({ same: true });
  });

  describe('a NULL of the attribute’s type', () => {
    // The row of `pair (a, b)` that is stored before `b` was added, or writes the NULL of it,
    // `b` being of the type given
    const stored = (type: number) => side([['a'], ['b', false, type]], [ONE]);
    const written = (type: number, argument: string) =>
      side([['a'], ['b', false, type]], [ONE, argument]);

    test('is the place a row lacks, whatever the type, when it is written as a NULL constant', () => {
      const found = [
        compared(stored(TEXT), written(TEXT, nullConstant(TEXT))),
        compared(written(TEXT, nullConstant(TEXT)), stored(TEXT))
      ];

      expect(found).toEqual([{ same: true }, { same: true }]);
    });

    test('is the place a row lacks when it is written inside a length coercion', () => {
      // `varchar(5)`: the call of the cast function over the NULL, the modifier and a flag
      const lengthened = cast(2, VARCHAR, [nullConstant(VARCHAR), constant(9), constant(1)]);

      const found = [
        compared(stored(VARCHAR), written(VARCHAR, lengthened)),
        compared(written(VARCHAR, lengthened), stored(VARCHAR))
      ];

      expect(found).toEqual([{ same: true }, { same: true }]);
    });

    test('is the place a row lacks when it is written inside a domain’s checks', () => {
      const found = compared(stored(DOMAIN), written(DOMAIN, checked(nullConstant(23))));

      expect(found).toEqual({ same: true });
    });

    test('is the place a row lacks when it is written inside a chain of coercions', () => {
      const chain = checked(cast(1, 23, [nullConstant(VARCHAR)]));

      expect(compared(stored(DOMAIN), written(DOMAIN, chain))).toEqual({ same: true });
    });

    test('is told from a value inside the same coercions', () => {
      const lengthened = cast(2, VARCHAR, [constant(1), constant(9), constant(1)]);

      const found = compared(stored(VARCHAR), written(VARCHAR, lengthened));

      expect(found).toMatchObject({ same: false });
    });

    test('is told from a call that is no cast, whatever it is given', () => {
      // A call written as a call (the format 0) may turn a NULL into a value
      const called = cast(0, VARCHAR, [nullConstant(VARCHAR), constant(9), constant(1)]);

      const found = compared(stored(VARCHAR), written(VARCHAR, called));

      expect(found).toMatchObject({ same: false });
    });

    test('is told from a cast that takes more than constants besides its input', () => {
      const lengthened = cast(2, VARCHAR, [nullConstant(VARCHAR), variable(1)]);

      const found = compared(stored(VARCHAR), written(VARCHAR, lengthened));

      expect(found).toMatchObject({ same: false });
    });

    test('is told from a NULL of another type, written or missing', () => {
      // `b` is an integer on one side and a bigint on the other
      const typed = (type: number, args: readonly string[]) =>
        side([['a'], ['b', false, type]], args);

      const found = [
        compared(typed(23, [ONE, NULL_INTEGER]), typed(BIGINT, [ONE, nullConstant(BIGINT)])),
        compared(typed(23, [ONE]), typed(BIGINT, [ONE])),
        compared(typed(23, [ONE]), typed(BIGINT, [ONE, nullConstant(BIGINT)]))
      ];

      expect(found).toMatchObject([{ same: false }, { same: false }, { same: false }]);
    });
  });
});

describe('sameStoredAcross', () => {
  test('tells two trees of one meaning the same', () => {
    expect(storedAcross(parsed(constant(1)), parsed(constant(1, 9)))).toEqual({ same: true });
  });

  test('tells two trees of two meanings apart', () => {
    // Two constants of a type that is no type of `pg_catalog`: no words for the value, so the
    // part is told by its shape
    expect(storedAcross(parsed(constant(1)), parsed(constant(2)))).toEqual(DIFFERS_BY_SHAPE);
  });

  test('says each leaf that differs under the part the rule compares', () => {
    // Two variables of the columns a and b, which both snapshots name alike
    expect(storedAcross(parsed(variable(1)), parsed(variable(2)))).toEqual({
      same: false,
      differences: [{ part: 'default', kind: 'column', before: 'a', after: 'b' }]
    });
  });

  test('tells a part that is none on both sides the same, with nothing read', () => {
    expect(storedAcross(null, null)).toEqual({ same: true });
  });

  test.each([
    ['the earlier', null, parsed(constant(1))],
    ['the later', parsed(constant(1)), null]
  ] as const)(
    'tells a part that is none on %s side only different, with nothing read',
    (_s, before, after) => {
      expect(storedAcross(before, after)).toEqual(DIFFERS_BY_SHAPE);
    }
  );

  test('does not read the tree of a part that is none on the other side', () => {
    expect(storedAcross({ problem: 'a node the table lacks' }, null)).toEqual(DIFFERS_BY_SHAPE);
  });

  test('is a problem of the earlier side when its snapshot holds no entry for the part', () => {
    expect(storedAcross(undefined, parsed(constant(1)))).toMatchObject({
      problem: {
        kind: 'unreadable',
        side: 'before',
        part: 'default',
        name: 'a',
        table: { namespace: 'public', name: 't' },
        cause: 'the snapshot holds no entry for it'
      }
    });
  });

  test('is a problem of the later side when only its snapshot holds no entry for the part', () => {
    expect(storedAcross(parsed(constant(1)), undefined)).toMatchObject({
      problem: { side: 'after', cause: 'the snapshot holds no entry for it' }
    });
  });

  test('names the side, the part, the holder and the cause of a tree that cannot be read', () => {
    expect(storedAcross(parsed(constant(1)), { problem: 'the text did not parse' })).toStrictEqual({
      problem: {
        kind: 'unreadable',
        side: 'after',
        part: 'default',
        name: 'a',
        table: { namespace: 'public', name: 't' },
        cause: 'the text did not parse'
      }
    });
  });

  test.each(REFUSED_ON_A_SIDE)(
    'names what the constant of $name was refused for, beside the cause, on the $side side',
    ({ id, name, refused, side }) => {
      // The default of one side holds a constant of the type, the other's an integer: the problem
      // is the side's that holds it, with the refusal the walk made
      const types: [number, string][] = [
        [23, 'integer'],
        [id, name]
      ];
      const facts: [number, TypeFacts][] = [
        [23, INTEGER_FACTS],
        [id, INTEGER_FACTS]
      ];
      const one = snapshotOf({ types, facts });
      const other = snapshotOf({ types, facts });
      const holds = parsed(constant(1, -1, id));
      const integer = parsed(constant(1));

      const told = sameStoredAcross(
        'default',
        'a',
        onSide(side, holds, integer),
        {
          before: { snapshot: one, table: tableOf(one) },
          after: { snapshot: other, table: tableOf(other) }
        },
        () => SHAPE
      );

      expect(told).toStrictEqual({
        problem: {
          kind: 'unreadable',
          side,
          part: 'default',
          name: 'a',
          table: { namespace: 'public', name: 't' },
          cause: expect.stringContaining(`the type ${name}`),
          refused: { ...refused, valueType: named('type', name) }
        }
      });
    }
  );
});
