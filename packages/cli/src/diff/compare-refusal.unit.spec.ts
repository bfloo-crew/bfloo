// What a comparison across two databases refuses, on hand-built snapshots: every part a side cannot
// read (a tree that did not parse, an id no name was read for, a column number of a dropped
// column, a constant the CLI refuses, a snapshot that holds no entry for it) of a column, a
// partition, a check, a constraint, an index or a partition key, and two servers that cannot be
// compared (two byte orders, one unknown, two majors) end in a problem, never a guess; and what it
// reads only where it compares (a column, a constraint or an index on one side only, the default
// of a column whose type differs, the check of a constraint of another kind, the expressions of a
// partition key whose strategy or columns differ, the bounds of the partitions of a table whose
// key differs) (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { PLAIN_BACKING, treesOfConstraints, treesOfIndexes } from '../snapshot/stored.fixtures.ts';
import type {
  ConstraintTrees,
  IndexTrees,
  Snapshot,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotTable,
  StoredTree
} from '../snapshot/types.ts';
import { diffSnapshots } from './compare.ts';
import {
  column,
  constant,
  INTEGER_FACTS,
  keyOver,
  named,
  parsed,
  type Parts,
  READS_A,
  snapshotOf,
  variable
} from './hand-snapshots.fixtures.ts';
import type { AcrossProblem, Change, Difference } from './types.ts';

// The problem of the first part a comparison across two databases could not read, or the spec fails
// with the changes it gave instead
function problemOf(before: ReturnType<typeof snapshotOf>, after: ReturnType<typeof snapshotOf>) {
  const found = diffSnapshots(before, after, { sameDatabase: false });
  if (!('problem' in found)) {
    throw new Error(`the comparison gave changes: ${JSON.stringify(found.changes)}`);
  }
  const problem: AcrossProblem = found.problem;
  return problem;
}

// The problem of the comparison of two snapshots given as the one that holds the part and the one
// that does not, the first being the earlier or the later as `side` says
function problemHolding(
  side: 'before' | 'after',
  holds: ReturnType<typeof snapshotOf>,
  other: ReturnType<typeof snapshotOf>
) {
  return side === 'before' ? problemOf(holds, other) : problemOf(other, holds);
}

// The changes of a comparison across two databases that made one, or the spec fails with the problem
function changesOf(before: ReturnType<typeof snapshotOf>, after: ReturnType<typeof snapshotOf>) {
  const found = diffSnapshots(before, after, { sameDatabase: false });
  if ('problem' in found) {
    throw new Error(`the comparison gave a problem: ${JSON.stringify(found.problem)}`);
  }
  return found.changes;
}

// The names of the fields each column change lists
function fieldNamesOf(changes: Change[]): string[] {
  return changes.flatMap((change) =>
    change.type === 'column-changed' ? Object.keys(change.fields) : []
  );
}

// The table `public.t` with one column `a` of text whose default tree is the one given (none for
// `null`), with the printed default given
function withDefault(tree: StoredTree | null, parts: Parts = {}, printed = 'x') {
  return snapshotOf({
    ...parts,
    columns: [column(1, 'a', { default: tree === null ? null : printed, defaultStored: printed })],
    trees: { columns: [{ name: 'a', default: tree, generated: null }] }
  });
}

// The names and the facts a constant of the type `integer` is read with, and the name of the
// operator class 10, which the keys a spec makes (`keyOver`) hold for each column
const INTEGER: Parts = {
  types: [[23, 'integer']],
  facts: [[23, INTEGER_FACTS]],
  objects: [['operator-class', 10, 'int4_ops']]
};

// The names and the facts a constant of a type that holds ids is read with (the type `oid` 26,
// `xid` 28, `aclitem` 1033), which it is refused for, whatever its bytes, with the refusal each is
// told by: what its ids are and whether a name replaces them (`valueType` is the type's own, as
// the hand-built snapshots name it, `public.<name>`)
function holding(id: number, name: string, holds: string, byName: boolean) {
  const parts: Parts = {
    types: [[id, name]],
    facts: [[id, INTEGER_FACTS]],
    objects: [['operator-class', 10, 'int4_ops']]
  };
  const valueType = named('type', name);
  return { id, name, parts, refused: { type: name, holds, byName, valueType } };
}

// The type `oid`, whose ids a name replaces, and two whose ids none does
const HOLDING = [
  holding(26, 'oid', 'object ids', true),
  holding(28, 'xid', 'transaction ids', false),
  holding(1033, 'aclitem', 'the ids of roles', false)
];

// The sentence a walk of a constant of an id no name was read for ends with
const UNNAMED_41 =
  "the field 'consttype' of the node 'CONST' cannot be read: the type (id 41) was not named when the snapshot was read";

describe('diffSnapshots across two databases, a part a side cannot read', () => {
  test('refuses a default whose tree did not parse, naming the side, the column and the table', () => {
    const before = withDefault({ problem: "the node 'AGGREF' is not known" });
    const after = withDefault(parsed(constant(1)), INTEGER);

    expect(problemOf(before, after)).toEqual({
      kind: 'unreadable',
      side: 'before',
      part: 'default',
      name: 'a',
      table: { namespace: 'public', name: 't' },
      cause: "the node 'AGGREF' is not known"
    });
  });

  test('refuses a default that holds an id no name was read for', () => {
    const before = withDefault(parsed(constant(1)), INTEGER);
    const after = withDefault(parsed(constant(1, -1, 41)), INTEGER);

    expect(problemOf(before, after)).toMatchObject({
      side: 'after',
      part: 'default',
      name: 'a',
      cause: UNNAMED_41
    });
  });

  test('refuses a generation expression that holds a column number of a dropped column', () => {
    const generated = (tree: StoredTree) =>
      snapshotOf({
        ...INTEGER,
        columns: [
          column(1, 'a'),
          column(2, 'b', { generated: '(a + 1)', generatedKind: 'stored', generatedStored: 'x' })
        ],
        trees: {
          columns: [
            { name: 'a', default: null, generated: null },
            { name: 'b', default: null, generated: tree }
          ]
        }
      });

    expect(problemOf(generated(parsed(variable(1))), generated(parsed(variable(5))))).toMatchObject(
      {
        side: 'after',
        part: 'generated expression',
        name: 'b',
        cause:
          "the field 'varattno' of the node 'VAR' cannot be read: the column number 5 of public.t names no column (one that was dropped)"
      }
    );
  });

  test('refuses a default that is a constant the CLI refuses', () => {
    // The type is named but its facts were not read, so its bytes cannot be told
    const named: Parts = { types: [[23, 'integer']] };
    const before = withDefault(parsed(constant(1)), named);
    const after = withDefault(parsed(constant(1)), named);

    expect(problemOf(before, after)).toMatchObject({ side: 'before', part: 'default' });
  });

  // Each type that holds ids, held by the earlier side's default and by the later side's: the
  // problem is the side's that holds it, with the refusal of the type beside the cause
  test.each(
    HOLDING.flatMap((kind) => (['before', 'after'] as const).map((side) => ({ ...kind, side })))
  )(
    'refuses a default that holds a value of the type $name on the $side side, saying what it holds beside the cause',
    ({ id, name, parts, refused, side }) => {
      const holds = withDefault(parsed(constant(1, -1, id)), parts);
      const integer = withDefault(parsed(constant(1)), INTEGER);

      expect(problemHolding(side, holds, integer)).toEqual({
        kind: 'unreadable',
        side,
        part: 'default',
        name: 'a',
        table: { namespace: 'public', name: 't' },
        cause: expect.stringContaining(`the type ${name}`),
        refused
      });
    }
  );

  test('says no refusal of a default it cannot read for another reason', () => {
    const before = withDefault({ problem: "the node 'AGGREF' is not known" });
    const after = withDefault(parsed(constant(1)), INTEGER);

    expect(problemOf(before, after)).not.toHaveProperty('refused');
  });

  test('refuses a column whose type no name was read for', () => {
    const before = snapshotOf({ columns: [column(1, 'a', { typeOid: 99 })] });
    const after = snapshotOf({ columns: [column(1, 'a')] });

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'type',
      name: 'a',
      cause: 'the type (id 99) was not named when the snapshot was read'
    });
  });

  test('refuses a column whose collation no name was read for', () => {
    // The column names a collation of its own, `COLLATE "C"`, which the snapshot has no name for
    const before = snapshotOf({
      columns: [column(1, 'a', { collationOid: 950, collation: '"C"' })]
    });
    const after = snapshotOf({ columns: [column(1, 'a')] });

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'collation',
      cause: 'the collation (id 950) was not named when the snapshot was read'
    });
  });

  test('refuses a column of one type whose own collation no name was read for', () => {
    // Neither column names a collation, so each follows its type's: the same type's two (a
    // domain over `text COLLATE "C"` against one over `text`) are compared by their names
    const before = snapshotOf({ columns: [column(1, 'a', { collationOid: 950 })] });
    const after = snapshotOf({ columns: [column(1, 'a')] });

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'collation',
      cause: 'the collation (id 950) was not named when the snapshot was read'
    });
  });

  test('reads no collation of columns of two types that name none of their own', () => {
    // The type's change says it all, so no name is read for the ids the columns follow it by
    const before = snapshotOf({
      columns: [column(1, 'a', { type: 'ltree', typeOid: 26, collationOid: 950 })],
      types: [[26, 'ltree']]
    });
    const after = snapshotOf({ columns: [column(1, 'a')] });

    expect(changesOf(before, after)).toMatchObject([
      { type: 'column-changed', fields: { type: { before: 'ltree', after: 'text' } } }
    ]);
  });

  test('refuses a column the table’s trees hold no entry for', () => {
    const before = snapshotOf({ trees: { columns: [] } });
    const after = snapshotOf();

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'default',
      name: 'a',
      cause: 'the snapshot holds no entry for it'
    });
  });

  test('refuses a partition whose snapshot holds no bound', () => {
    const parent = { oid: 9, namespace: 'public', name: 'p', bound: 'FOR VALUES IN (1)' };
    const before = snapshotOf({ partitionOf: parent });
    const after = snapshotOf({
      ...INTEGER,
      partitionOf: parent,
      trees: { partition: { bound: parsed(constant(1)), key: null } }
    });

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'bound',
      name: null,
      cause: 'the snapshot holds no entry for it'
    });
  });

  test('refuses a bound whose tree did not parse', () => {
    const parent = { oid: 9, namespace: 'public', name: 'p', bound: 'FOR VALUES IN (1)' };
    const before = snapshotOf({
      ...INTEGER,
      partitionOf: parent,
      trees: { partition: { bound: parsed(constant(1)), key: null } }
    });
    const after = snapshotOf({
      partitionOf: parent,
      trees: { partition: { bound: { problem: 'the text did not parse' }, key: null } }
    });

    expect(problemOf(before, after)).toMatchObject({
      side: 'after',
      part: 'bound',
      cause: 'the text did not parse'
    });
  });
});

// A constraint of the table `public.t` of the kind given, over the column `a`, with the stored text
// of a check the test gives (none for any other kind), unless `rest` sets other fields
function constraintOf(
  name: string,
  kind: SnapshotConstraint['kind'],
  rest: Partial<SnapshotConstraint> = {}
): SnapshotConstraint {
  return {
    oid: 7,
    name,
    kind,
    definition: `${kind} (a)`,
    columns: [1],
    columnNames: ['a'],
    deferrable: false,
    deferred: false,
    validated: true,
    enforced: true,
    references: null,
    checkStored: kind === 'check' ? 'x' : null,
    noInherit: false,
    backingIndexOid: null,
    backingStored: null,
    ...rest
  };
}

// A btree index of the table `public.t` over the column `a`, unless `rest` sets other fields
function indexOf(name: string, rest: Partial<SnapshotIndex> = {}): SnapshotIndex {
  return {
    oid: 8,
    name,
    definition: `CREATE INDEX ${name} ON public.t USING btree (a)`,
    method: 'btree',
    unique: false,
    columns: [1],
    keyNames: ['a'],
    includes: [],
    includeNames: [],
    expressionsStored: null,
    predicateStored: null,
    nullsNotDistinct: false,
    valid: true,
    options: null,
    ...rest
  };
}

// The table `public.t` holding the constraints given, whose trees are those a spec sets for each
// by name (the plain ones otherwise)
function withConstraints(
  constraints: SnapshotConstraint[],
  set: Record<string, Partial<ConstraintTrees>> = {},
  parts: Parts = {}
) {
  return snapshotOf({
    ...parts,
    constraints,
    trees: {
      constraints: treesOfConstraints(constraints).map((trees) => ({
        ...trees,
        ...set[trees.name]
      }))
    }
  });
}

// The table `public.t` holding the indexes given, whose trees are those a spec sets for each by
// name (the plain ones otherwise)
function withIndexes(
  indexes: SnapshotIndex[],
  set: Record<string, Partial<IndexTrees>> = {},
  parts: Parts = {}
) {
  return snapshotOf({
    ...parts,
    indexes,
    trees: {
      indexes: treesOfIndexes(indexes).map((trees) => ({ ...trees, ...set[trees.name] }))
    }
  });
}

// The table, as the problems of a constraint or an index name it
const TABLE_T = { namespace: 'public', name: 't' };

describe('diffSnapshots across two databases, a check, a constraint or an index a side cannot read', () => {
  test('refuses a check whose tree did not parse, naming the side, the check and the table', () => {
    const check = constraintOf('ck', 'check');
    const before = withConstraints([check], {
      ck: { check: { problem: "the node 'AGGREF' is not known" } }
    });
    const after = withConstraints([check], { ck: { check: parsed(constant(1)) } }, INTEGER);

    expect(problemOf(before, after)).toEqual({
      kind: 'unreadable',
      side: 'before',
      part: 'check',
      name: 'ck',
      table: TABLE_T,
      cause: "the node 'AGGREF' is not known"
    });
  });

  test('refuses a check that holds an id no name was read for, of the later side', () => {
    const check = constraintOf('ck', 'check');
    const before = withConstraints([check], { ck: { check: parsed(constant(1)) } }, INTEGER);
    const after = withConstraints([check], { ck: { check: parsed(constant(1, -1, 41)) } }, INTEGER);

    expect(problemOf(before, after)).toMatchObject({
      side: 'after',
      part: 'check',
      name: 'ck',
      cause: UNNAMED_41
    });
  });

  test.each(HOLDING)(
    'refuses a check that holds a value of the type $name, saying what it holds beside the cause',
    ({ id, parts, refused }) => {
      const check = constraintOf('ck', 'check');
      const tree = { ck: { check: parsed(constant(1, -1, id)) } };

      expect(
        problemOf(withConstraints([check], tree, parts), withConstraints([check], tree, parts))
      ).toMatchObject({ side: 'before', part: 'check', name: 'ck', refused });
    }
  );

  test('says the earlier side’s problem before the later side’s', () => {
    const check = constraintOf('ck', 'check');
    const unreadable = { ck: { check: { problem: 'a tree the CLI cannot read' } } };

    expect(
      problemOf(withConstraints([check], unreadable), withConstraints([check], unreadable))
    ).toMatchObject({ side: 'before' });
  });

  test('refuses a check the snapshot holds no trees for', () => {
    const check = constraintOf('ck', 'check');
    const before = snapshotOf({ constraints: [check], trees: { constraints: [] } });
    const after = withConstraints([check]);

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'check',
      name: 'ck',
      cause: 'the snapshot holds no entry for it'
    });
  });

  test('refuses a key whose backing index holds an id no name was read for', () => {
    const key = constraintOf('pk', 'primary-key');
    const conditioned = (type: number) => ({
      pk: { backing: { ...PLAIN_BACKING, predicate: parsed(constant(1, -1, type)) } }
    });
    const before = withConstraints([key], conditioned(23), INTEGER);
    const after = withConstraints([key], conditioned(41), INTEGER);

    expect(problemOf(before, after)).toMatchObject({
      side: 'after',
      part: 'constraint',
      name: 'pk',
      table: TABLE_T
    });
  });

  test('refuses an exclusion constraint whose operator no name was read for', () => {
    const exclusion = constraintOf('ex', 'exclusion');
    const before = withConstraints([exclusion], { ex: { exclusion: [99] } });
    const after = withConstraints([exclusion], { ex: { exclusion: [99] } });

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'constraint',
      name: 'ex',
      cause: expect.stringContaining('(id 99)')
    });
  });

  test('refuses an index whose expression tree did not parse', () => {
    const index = indexOf('i', { expressionsStored: 'x' });
    const before = withIndexes([index], {
      i: { expressions: { problem: 'a node the table lacks' } }
    });
    const after = withIndexes([index], { i: { expressions: parsed(constant(1)) } }, INTEGER);

    expect(problemOf(before, after)).toEqual({
      kind: 'unreadable',
      side: 'before',
      part: 'index',
      name: 'i',
      table: TABLE_T,
      cause: 'a node the table lacks'
    });
  });

  test.each(HOLDING)(
    'refuses an index that holds a value of the type $name, saying what it holds beside the cause',
    ({ id, parts, refused }) => {
      const index = indexOf('i', { expressionsStored: 'x' });
      const tree = { i: { expressions: parsed(constant(1, -1, id)) } };

      expect(
        problemOf(withIndexes([index], tree, parts), withIndexes([index], tree, parts))
      ).toMatchObject({ side: 'before', part: 'index', name: 'i', refused });
    }
  );

  test('refuses an index whose operator class no name was read for', () => {
    const index = indexOf('i');
    const before = withIndexes([index], { i: { operatorClasses: [55] } });
    const after = withIndexes([index], { i: { operatorClasses: [55] } });

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'index',
      name: 'i',
      cause: expect.stringContaining('(id 55)')
    });
  });

  test('refuses an index the snapshot holds no trees for', () => {
    const index = indexOf('i');
    const before = snapshotOf({ indexes: [index], trees: { indexes: [] } });
    const after = withIndexes([index]);

    expect(problemOf(before, after)).toMatchObject({
      side: 'before',
      part: 'index',
      name: 'i',
      cause: 'the snapshot holds no entry for it'
    });
  });
});

describe('diffSnapshots across two databases, what it does not read of a constraint or an index', () => {
  // The type of each change a comparison gave
  const typesOf = (changes: Change[]) => changes.map((change) => change.type);

  // A check whose tree no one can read
  const unreadableCheck = { ck: { check: { problem: 'a node the table lacks' } } };

  // An index whose expression no one can read
  const unreadableExpression = { i: { expressions: { problem: 'a node the table lacks' } } };

  test('does not read the check of a constraint of another kind, so its drift is no refusal', () => {
    const before = withConstraints([constraintOf('ck', 'check')], unreadableCheck);
    const after = withConstraints([constraintOf('ck', 'unique')]);

    expect(typesOf(changesOf(before, after))).toEqual(['constraint-changed']);
  });

  test('does not read the check of a constraint over other columns', () => {
    const before = withConstraints([constraintOf('ck', 'check')], unreadableCheck);
    const after = withConstraints([constraintOf('ck', 'check', { columns: [2] })]);

    expect(typesOf(changesOf(before, after))).toEqual(['constraint-changed']);
  });

  test('does not read a constraint only one side has', () => {
    const before = withConstraints([constraintOf('ck', 'check')], unreadableCheck);

    expect(typesOf(changesOf(before, snapshotOf()))).toEqual(['constraint-removed']);
  });

  test('does not read the trees of a key whose backing index differs in its method', () => {
    const key = constraintOf('pk', 'primary-key');
    const unreadable = { ...PLAIN_BACKING, predicate: { problem: 'a node the table lacks' } };
    const before = withConstraints([key], { pk: { backing: unreadable } });
    const after = withConstraints([key], { pk: { backing: { ...PLAIN_BACKING, method: 'gist' } } });

    expect(typesOf(changesOf(before, after))).toEqual(['constraint-changed']);
  });

  test('does not read the expression of an index whose method differs', () => {
    const before = withIndexes([indexOf('i', { expressionsStored: 'x' })], unreadableExpression);
    const after = withIndexes([indexOf('i', { method: 'hash' })]);

    expect(typesOf(changesOf(before, after))).toEqual(['index-changed']);
  });

  test('does not read an index only one side has', () => {
    const before = withIndexes([indexOf('i', { expressionsStored: 'x' })], unreadableExpression);

    expect(typesOf(changesOf(before, snapshotOf()))).toEqual(['index-removed']);
  });

  test('does not read the operator class of an index that is unique on one side only', () => {
    const before = withIndexes([indexOf('i')], { i: { operatorClasses: [55] } });
    const after = withIndexes([indexOf('i', { unique: true })]);

    expect(typesOf(changesOf(before, after))).toEqual(['index-changed']);
  });
});

describe('diffSnapshots across two databases, what it does not read', () => {
  test('does not refuse for a column only one side has, whatever its default holds', () => {
    // `b` has a default no name can be read for, but only in the earlier snapshot, so it is
    // removed: nothing of it is compared
    const before = snapshotOf({
      columns: [column(1, 'a'), column(2, 'b', { defaultStored: 'x' })],
      trees: {
        columns: [
          { name: 'a', default: null, generated: null },
          { name: 'b', default: { problem: 'a node the table lacks' }, generated: null }
        ]
      }
    });
    const after = snapshotOf({ columns: [column(1, 'a')] });

    expect(changesOf(before, after).map((change) => change.type)).toEqual(['column-removed']);
  });

  test('does not read a default that is one side’s alone, whatever it holds', () => {
    const before = withDefault({ problem: 'a node the table lacks' });
    const after = withDefault(null);

    expect(changesOf(before, after).map((change) => change.type)).toEqual(['column-changed']);
  });

  describe('the default of a column whose type differs', () => {
    // The column `a` of text before, and of integer after, each with a default printed as given
    const retyped = (before: StoredTree, printedBefore: string, printedAfter: string) => ({
      before: withDefault(before, {}, printedBefore),
      after: snapshotOf({
        ...INTEGER,
        columns: [
          column(1, 'a', {
            type: 'integer',
            typeOid: 23,
            default: printedAfter,
            defaultStored: printedAfter
          })
        ],
        trees: { columns: [{ name: 'a', default: parsed(constant(0)), generated: null }] }
      })
    });

    test('is told by its printed text, so one printed alike is no change of its own', () => {
      const { before, after } = retyped(parsed(constant(0)), '0', '0');

      expect(fieldNamesOf(changesOf(before, after))).toEqual(['type']);
    });

    test('is told by its printed text, so one printed otherwise is a change', () => {
      const { before, after } = retyped(parsed(constant(0)), '0', '1');

      const [change] = changesOf(before, after);

      expect(change).toMatchObject({ fields: { default: { before: '0', after: '1' } } });
    });

    test('is never read, so one that cannot be read is the type’s drift and no refusal', () => {
      const { before, after } = retyped({ problem: 'a node the table lacks' }, '0', '0');

      expect(changesOf(before, after).map((change) => change.type)).toEqual(['column-changed']);
    });
  });
});

// A key over `a` and an expression, whose expressions are the tree given
function keyWith(
  printed: string,
  expressions: StoredTree,
  rest: Parameters<typeof keyOver>[2] = {}
) {
  return keyOver(printed, [1, 0], { expressions, ...rest });
}

// The expressions of a key that cannot be read
const NOT_READ: StoredTree = { problem: 'a node the table lacks' };

// The table `public.t` as `public.t` is named in a problem of its key
const PARTITIONED = { namespace: 'public', name: 't' };

describe('diffSnapshots across two databases, a partition key a side cannot read', () => {
  test('refuses a key expression whose tree did not parse, naming the side and the table', () => {
    const before = snapshotOf({
      ...INTEGER,
      partitionKey: keyWith('RANGE (a, (a))', READS_A)
    });
    const after = snapshotOf({
      ...INTEGER,
      partitionKey: keyWith('RANGE (a, (a))', { problem: 'the text did not parse' })
    });

    expect(problemOf(before, after)).toEqual({
      kind: 'unreadable',
      side: 'after',
      part: 'partition key',
      name: null,
      table: PARTITIONED,
      cause: 'the text did not parse'
    });
  });

  test('refuses a key expression that holds an id no name was read for', () => {
    // A key whose expression is a constant of the type of the id given
    const key = (typeOid: number) =>
      keyWith('RANGE (a, (a))', parsed(`(${constant(1, -1, typeOid)})`));
    const before = snapshotOf({ ...INTEGER, partitionKey: key(23) });
    const after = snapshotOf({ ...INTEGER, partitionKey: key(41) });

    expect(problemOf(before, after)).toMatchObject({
      side: 'after',
      part: 'partition key',
      cause: UNNAMED_41
    });
  });

  test('refuses a key whose operator class no name was read for', () => {
    const key = keyOver('RANGE (a)', [1], { operatorClasses: [99] });

    expect(problemOf(snapshotOf({ partitionKey: key }), snapshotOf({ partitionKey: key }))).toEqual(
      {
        kind: 'unreadable',
        side: 'before',
        part: 'partition key',
        name: null,
        table: PARTITIONED,
        cause: 'the operator-class (id 99) was not named when the snapshot was read'
      }
    );
  });

  test('refuses a partitioned table whose snapshot holds no key for it', () => {
    const none = snapshotOf({
      partitionKey: keyOver('RANGE (a)', [1]),
      trees: { partition: { bound: null, key: null } }
    });
    // The same table with its key stored
    const held = snapshotOf({ partitionKey: keyOver('RANGE (a)', [1]) });

    expect(problemOf(held, none)).toMatchObject({
      side: 'after',
      part: 'partition key',
      cause: 'the snapshot holds no entry for it'
    });
  });
});

describe('diffSnapshots across two databases, what it does not read of a partition key', () => {
  // The change of the key of `public.t`, with the keys as they are printed, and what differs as
  // told: the keys' whole printed texts (a `shape`) unless the items are given
  const keyChanged = (
    before: string,
    after: string,
    differences: Difference[] = [{ part: 'key', kind: 'shape', before, after }]
  ): Change => ({
    type: 'partition-key-changed',
    table: PARTITIONED,
    partitionKey: { before, after },
    differences
  });

  test('does not read the expressions of a key whose strategy differs: its drift is no refusal', () => {
    const before = snapshotOf({
      partitionKey: keyWith('RANGE (a, (a))', NOT_READ)
    });
    const after = snapshotOf({
      partitionKey: keyWith('LIST (a, (a))', NOT_READ, { strategy: 'list' })
    });

    expect(changesOf(before, after)).toEqual([keyChanged('RANGE (a, (a))', 'LIST (a, (a))')]);
  });

  test('does not read the expressions of a key whose columns differ by name', () => {
    const before = snapshotOf({ partitionKey: keyWith('RANGE (a, (a))', NOT_READ) });
    const after = snapshotOf({
      partitionKey: keyOver('RANGE (b, (a))', [2, 0], { expressions: NOT_READ })
    });

    expect(changesOf(before, after)).toEqual([keyChanged('RANGE (a, (a))', 'RANGE (b, (a))')]);
  });

  test('does not read the key of a table plain on one side, whatever it holds', () => {
    const plain = snapshotOf();
    const split = snapshotOf({ partitionKey: keyWith('RANGE (a, (a))', NOT_READ) });

    expect(changesOf(plain, split).map((change) => change.type)).toEqual(['table-kind-changed']);
    expect(changesOf(split, plain).map((change) => change.type)).toEqual(['table-kind-changed']);
  });

  test('tells keys printed alike over operator classes of other names as one change, both printed', () => {
    const key = keyOver('RANGE (a)', [1], { operatorClasses: [10] });
    const before = snapshotOf({ ...INTEGER, partitionKey: key });
    const after = snapshotOf({
      ...INTEGER,
      objects: [['operator-class', 10, 'int8_ops']],
      partitionKey: key
    });

    expect(changesOf(before, after)).toEqual([
      keyChanged('RANGE (a)', 'RANGE (a)', [
        { part: 'key', kind: 'operator_class', before: 'int4_ops', after: 'int8_ops' }
      ])
    ]);
  });

  test('tells the same key whose expressions are read as no change', () => {
    // A snapshot of the table split by a key whose expression reads `a`
    const held = () => snapshotOf({ ...INTEGER, partitionKey: keyWith('RANGE (a, (a))', READS_A) });

    expect(changesOf(held(), held())).toEqual([]);
  });

  describe('the bounds of its partitions', () => {
    // The parent the partition `t` is a partition of: the table `p` that `parentKey` adds
    const under = (bound: string) => ({ oid: 9, namespace: 'public', name: 'p', bound });
    // The partition `t` of `p` with the bound given as printed and as a tree (a problem for none)
    const partition = (bound: string, tree: StoredTree, parentKey: Parts['parentKey']): Parts => ({
      ...INTEGER,
      partitionOf: under(bound),
      parentKey,
      trees: { partition: { bound: tree, key: null } }
    });
    // The snapshot given with its tables in the other order, so the partition is compared before
    // its parent
    const partitionFirst = (snapshot: Snapshot): Snapshot => ({
      ...snapshot,
      tables: snapshot.tables.toReversed()
    });
    // A key of the table `p` of the strategy given, over `a`
    const split = (strategy: 'range' | 'list') =>
      keyOver(`${strategy.toUpperCase()} (a)`, [1], { strategy });

    test('are not told when the key differs, so a bound that cannot be read is no refusal', () => {
      const before = snapshotOf(partition('FOR VALUES IN (1)', NOT_READ, split('range')));
      const after = snapshotOf(partition('FOR VALUES IN (1)', NOT_READ, split('list')));

      expect(changesOf(before, after).map((change) => change.type)).toEqual([
        'partition-key-changed'
      ]);
    });

    // The snapshot given with two more partitions of `p`, `u` and `v`, bound by the two numbers
    // after the first's (`first` + 1 and + 2), their trees as the printed text says
    const threePartitions = (snapshot: Snapshot, first: number): Snapshot => {
      const one = snapshot.tables.find((table) => table.name === 't');
      const parentOf = one?.partitionOf ?? null;
      if (one === undefined || parentOf === null) throw new Error('no partition of p');
      const sibling = (oid: number, name: string, value: number): SnapshotTable => ({
        ...one,
        oid,
        name,
        partitionOf: { ...parentOf, bound: `FOR VALUES IN (${value})` },
        trees: { ...one.trees, partition: { bound: parsed(constant(value)), key: null } }
      });
      return {
        ...snapshot,
        tables: [...snapshot.tables, sibling(2, 'u', first + 1), sibling(3, 'v', first + 2)]
      };
    };

    test('are not told when the key differs, so none of three partitions has a change of its own', () => {
      const before = threePartitions(
        snapshotOf(partition('FOR VALUES IN (1)', parsed(constant(1)), split('range'))),
        1
      );
      const after = threePartitions(
        snapshotOf(partition('FOR VALUES IN (4)', parsed(constant(4)), split('list'))),
        4
      );

      expect(changesOf(before, after)).toEqual([
        {
          type: 'partition-key-changed',
          table: { namespace: 'public', name: 'p' },
          partitionKey: { before: 'RANGE (a)', after: 'LIST (a)' },
          differences: [{ part: 'key', kind: 'shape', before: 'RANGE (a)', after: 'LIST (a)' }]
        }
      ]);
    });

    test('are read when the key is the same, so a bound that cannot be read is a refusal', () => {
      const before = snapshotOf(partition('FOR VALUES IN (1)', NOT_READ, split('range')));
      const after = snapshotOf(partition('FOR VALUES IN (1)', NOT_READ, split('range')));

      expect(problemOf(before, after)).toMatchObject({ side: 'before', part: 'bound' });
    });

    test('say the key’s problem when the key cannot be read, whichever table is compared first', () => {
      const unreadable = keyWith('RANGE (a, (a))', NOT_READ);
      const before = snapshotOf(partition('FOR VALUES IN (1)', NOT_READ, unreadable));
      const after = snapshotOf(partition('FOR VALUES IN (1)', NOT_READ, unreadable));

      expect(problemOf(before, after)).toMatchObject({ part: 'partition key' });
      expect(problemOf(partitionFirst(before), partitionFirst(after))).toMatchObject({
        part: 'partition key',
        table: { namespace: 'public', name: 'p' }
      });
    });

    test('say the key’s problem, and not the partition’s own, when the partition comes first', () => {
      const unreadableKey = keyWith('RANGE (a, (a))', NOT_READ);
      // A partition whose bound can be read but whose column holds a default that cannot, so its
      // own comparison would end in a problem of its own if the key's did not stop it first
      const held = () => {
        const parts = partition('FOR VALUES IN (1)', parsed(constant(1)), unreadableKey);
        return snapshotOf({
          ...parts,
          columns: [column(1, 'a', { default: 'x', defaultStored: 'x' })],
          trees: {
            ...parts.trees,
            columns: [{ name: 'a', default: NOT_READ, generated: null }]
          }
        });
      };

      expect(problemOf(partitionFirst(held()), partitionFirst(held()))).toMatchObject({
        part: 'partition key',
        table: { namespace: 'public', name: 'p' }
      });
    });
  });
});

describe('diffSnapshots across two databases, two servers that cannot be compared', () => {
  test('refuses two servers whose byte orders differ', () => {
    expect(
      problemOf(snapshotOf({ byteOrder: 'little' }), snapshotOf({ byteOrder: 'big' }))
    ).toEqual({ kind: 'byte-order', before: 'little', after: 'big' });
  });

  test.each([
    ['the earlier', 'unknown', 'little'],
    ['the later', 'little', 'unknown'],
    ['both', 'unknown', 'unknown']
  ] as const)('refuses when the byte order of %s is not known', (_which, before, after) => {
    expect(problemOf(snapshotOf({ byteOrder: before }), snapshotOf({ byteOrder: after }))).toEqual({
      kind: 'byte-order',
      before,
      after
    });
  });

  test('refuses two servers of two majors', () => {
    expect(problemOf(snapshotOf({ major: 16 }), snapshotOf({ major: 17 }))).toEqual({
      kind: 'major',
      before: 16,
      after: 17
    });
  });

  test('says the majors before the byte orders', () => {
    const before = snapshotOf({ major: 16, byteOrder: 'little' });
    const after = snapshotOf({ major: 17, byteOrder: 'big' });

    expect(problemOf(before, after)).toMatchObject({ kind: 'major' });
  });

  test('compares two servers of one major that write numbers alike', () => {
    expect(changesOf(snapshotOf({ byteOrder: 'big' }), snapshotOf({ byteOrder: 'big' }))).toEqual(
      []
    );
  });
});
