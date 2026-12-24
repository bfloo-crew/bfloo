// `diffSnapshots` on hand-built snapshots: every kind of change, both ways of matching (by ids in
// one database, by names across two), the order of the changes, and what is not a change; and the
// parts it shares for an enum type made again under its name (`pairMadeAgain`, `diffEnums`,
// `diffColumns`)

import { describe, expect, test } from 'bun:test';

import {
  NO_TREES,
  nothingRead,
  PLAIN_BACKING,
  treeOfText,
  treesOfColumns,
  treesOfConstraints,
  treesOfIndexes
} from '../snapshot/stored.fixtures.ts';
import type {
  BackingIndexTrees,
  ConstraintReference,
  ConstraintTrees,
  GeneratedKind,
  PrintedConstraint,
  PrintedKeys,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotEnum,
  SnapshotEnumLabel,
  SnapshotIndex,
  SnapshotTable,
  StoredPartitionKey
} from '../snapshot/types.ts';
import { changesAcross } from './across.fixtures.ts';
import { diffColumns } from './columns.ts';
import { diffSnapshots as diffSnapshotsOf } from './compare.ts';
import { diffEnums, pairMadeAgain } from './enums.ts';
import { storedReading } from './hand-snapshots.fixtures.ts';
import type { Change, ConstraintField, IndexField } from './types.ts';

// The changes between two snapshots, by ids in one database or by names across two (`sameDatabase`
// says which); a problem across two databases fails the test, as the refusals have their own
// specs (`same-across.unit.spec.ts`)
function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  options: { sameDatabase: boolean }
): Change[] {
  return options.sameDatabase
    ? diffSnapshotsOf(before, after, { sameDatabase: true })
    : changesAcross(before, after);
}

// An index's key printed with its function in `pg_catalog`, and what it refers to
const PRINTED_LOWER: PrintedKeys = {
  keys: ['lower(email)'],
  predicate: null,
  references: [
    {
      catalog: 'function',
      schema: 'pg_catalog',
      name: 'lower',
      signature: 'pg_catalog.lower(text)',
      candidates: ['pg_catalog.lower(text)']
    }
  ]
};

// The same key printed otherwise, with a condition and another reference: what a path, or a
// function of another schema, would print
const PRINTED_OTHERWISE: PrintedKeys = {
  keys: ['ext.lower(email)'],
  predicate: 'email IS NOT NULL',
  references: [
    {
      catalog: 'function',
      schema: 'ext',
      name: 'lower',
      signature: 'ext.lower(text)',
      candidates: ['ext.lower(integer)', 'ext.lower(text)']
    }
  ]
};

// The oids a test column's printed types stand for; any other type gets an oid of its own, in the
// order a test names it (`typeOidOf`)
const TYPE_OIDS = new Map([
  ['integer', 23],
  ['bigint', 20],
  ['text', 25]
]);

// The oid a printed type stands for in every snapshot of a test: a built-in type's own, or one
// from 9000 up for each other type, the same wherever the type is printed
function typeOidOf(type: string): number {
  const known = TYPE_OIDS.get(type);
  if (known !== undefined) return known;
  const oid = 9000 + TYPE_OIDS.size;
  TYPE_OIDS.set(type, oid);
  return oid;
}

// A column with the fields a test doesn't care about at their plain values. Its stored fields
// follow its printed ones (one type, one oid; one default text, one stored form), unless the
// test sets them
function column(attnum: number, name: string, rest: Partial<SnapshotColumn> = {}): SnapshotColumn {
  const printed = { type: 'integer', default: null, generated: null, collation: null, ...rest };
  return {
    attnum,
    name,
    type: 'integer',
    notNull: false,
    notNullValidated: true,
    default: null,
    identity: null,
    generated: null,
    generatedKind: printed.generated === null ? null : 'stored',
    collation: null,
    typeOver: null,
    typeOid: typeOidOf(printed.type),
    typeModifier: -1,
    collationOid: printed.collation === null ? 0 : printed.collation === '"C"' ? 950 : 951,
    defaultStored: printed.default,
    generatedStored: printed.generated,
    ...rest
  };
}

// A table in `public` with the given columns, no parent and no constraints, indexes or clones,
// unless the test says otherwise; each column's trees follow its stored text, and the trees of the
// constraints and indexes the test gives follow theirs (`treesOfConstraints`, `treesOfIndexes`)
function table(
  oid: number,
  name: string,
  columns: SnapshotColumn[],
  rest: Partial<SnapshotTable> = {}
): SnapshotTable {
  const plain = {
    oid,
    namespace: 'public',
    name,
    kind: 'table',
    partitionOf: null,
    partitionKey: null
  } as const;
  return {
    ...plain,
    columns,
    constraints: [],
    indexes: [],
    clonedConstraints: [],
    clonedIndexes: [],
    trees: {
      ...treesOfColumns(columns),
      constraints: treesOfConstraints(rest.constraints ?? []),
      indexes: treesOfIndexes(rest.indexes ?? [])
    },
    ...rest
  };
}

// A unique constraint on the columns given, printed as PostgreSQL prints it, unless the test sets
// other fields; a rename of a column it uses changes the printed text and nothing else
function constraint(
  oid: number,
  name: string,
  columns: number[],
  rest: Partial<SnapshotConstraint> = {}
): SnapshotConstraint {
  return {
    oid,
    name,
    kind: 'unique',
    definition: `UNIQUE (${columns.join(', ')})`,
    columns,
    columnNames: columns.map((attnum) => `c${attnum}`),
    deferrable: false,
    deferred: false,
    validated: true,
    enforced: true,
    references: null,
    checkStored: null,
    noInherit: false,
    backingIndexOid: null,
    backingStored: null,
    ...rest
  };
}

// A foreign key from the columns given to the table `oid` 50, with PostgreSQL's default actions,
// unless the test sets other fields of its reference
function foreignKey(
  oid: number,
  name: string,
  columns: number[],
  reference: Partial<ConstraintReference> = {}
): SnapshotConstraint {
  return constraint(oid, name, columns, {
    kind: 'foreign-key',
    definition: `FOREIGN KEY (${columns.join(', ')}) REFERENCES other.parent(id)`,
    references: {
      tableOid: 50,
      namespace: 'other',
      name: 'parent',
      columns: [1],
      columnNames: ['id'],
      onUpdate: 'no action',
      onDelete: 'no action',
      onDeleteColumns: [],
      onDeleteColumnNames: [],
      match: 'simple',
      ...reference
    }
  });
}

// A check on the first column, with a stored form of the test's choosing
function check(oid: number, name: string, stored: string, rest: Partial<SnapshotConstraint> = {}) {
  return constraint(oid, name, [1], {
    kind: 'check',
    definition: 'CHECK ((a > 0))',
    checkStored: stored,
    ...rest
  });
}

// The fields each constraint change of a diff names, in the diff's order
function fieldsOf(changes: Change[]) {
  return changes.map((change) => (change.type === 'constraint-changed' ? change.fields : []));
}

// The type of each change of a diff and the name of the constraint it adds, removes or changes;
// a rename or any other change gives its type alone
function constraintNames(changes: Change[]) {
  return changes.map((change) => {
    if (change.type === 'constraint-added' || change.type === 'constraint-removed') {
      return [change.type, change.constraint.name];
    }
    if (change.type === 'constraint-changed' || change.type === 'constraint-made-again') {
      return [change.type, change.after.name];
    }
    return [change.type];
  });
}

// The change that tells `from` made again as `to`, under one name or two, in `public.users`
function madeAgainAs(from: SnapshotConstraint, to: SnapshotConstraint): Change {
  return { type: 'constraint-made-again', table: users, before: from, after: to };
}

// A btree index on the columns given, printed as PostgreSQL prints it, unless the test sets other
// fields; a rename of a column it uses changes the printed text and nothing else
function index(
  oid: number,
  name: string,
  columns: number[],
  rest: Partial<SnapshotIndex> = {}
): SnapshotIndex {
  return {
    oid,
    name,
    definition: `CREATE INDEX ${name} ON public.users USING btree (${columns.join(', ')})`,
    method: 'btree',
    unique: false,
    columns,
    keyNames: columns.map((attnum) => `c${attnum}`),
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

// The fields each index change of a diff names, in the diff's order
function indexFields(changes: Change[]) {
  return changes.map((change) => (change.type === 'index-changed' ? change.fields : []));
}

// The name of each index a diff tells as removed, in the diff's order
function removedIndexNames(changes: Change[]) {
  return changes.flatMap((change) => (change.type === 'index-removed' ? [change.index.name] : []));
}

// A snapshot of a table `users` with one column and the indexes given
function withIndexes(...indexes: SnapshotIndex[]): Snapshot {
  return snapshot(table(1, 'users', [column(1, 'id')], { indexes }));
}

// An enum label with its oid
function label(oid: number, text: string): SnapshotEnumLabel {
  return { oid, label: text };
}

// An enum type in `public` with the labels given, in their order, and an array type 1000 above its
// oid, unless the test sets other fields
function enumType(
  oid: number,
  name: string,
  labels: SnapshotEnumLabel[],
  rest: Partial<SnapshotEnum> = {}
): SnapshotEnum {
  return { oid, arrayOid: oid + 1000, namespace: 'public', name, labels, ...rest };
}

// The type, schema and name of each enum type a diff adds or removes; a change of any other kind
// gives its type alone, so the test shows it
function enumMoves(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'enum-added' || change.type === 'enum-removed'
      ? [change.type, change.enumType.namespace, change.enumType.name]
      : [change.type]
  );
}

// A snapshot of the enum types given, with no table
function withEnums(...enums: SnapshotEnum[]): Snapshot {
  return { tables: [], enums, leftOut: [], schemas: [], references: [], ...nothingRead() };
}

// The name an enum change of the `public.mood` type carries
const mood = { namespace: 'public', name: 'mood' };

// A snapshot of a table `users` with one column and the constraints given
function withConstraints(...constraints: SnapshotConstraint[]): Snapshot {
  return snapshot(table(1, 'users', [column(1, 'id')], { constraints }));
}

// A snapshot of tables, as given, with no enum types and nothing left out; each type and collation
// its columns hold is named by its printed text (`nothingRead`)
function snapshot(...tables: SnapshotTable[]): Snapshot {
  return { tables, enums: [], leftOut: [], schemas: [], references: [], ...nothingRead(tables) };
}

// The names a change of the `public.users` table carries
const users = { namespace: 'public', name: 'users' };

// The pairs of enum types made again between two lists of types in one database, as the entries
// of the map `pairMadeAgain` gives
function pairsOf(before: SnapshotEnum[], after: SnapshotEnum[]) {
  return [...pairMadeAgain(before, after, true)];
}

describe('pairMadeAgain', () => {
  test('pairs a gone type with a new one of the same schema and name, array types too', () => {
    const before = [enumType(1, 'mood', [label(10, 'sad')])];
    const after = [enumType(2, 'mood', [label(20, 'sad')])];

    expect(pairsOf(before, after)).toEqual([
      [1, 2],
      [1001, 1002]
    ]);
  });

  test('pairs nothing of another schema', () => {
    const before = [enumType(1, 'mood', [])];
    const after = [enumType(2, 'mood', [], { namespace: 'other' })];

    expect(pairsOf(before, after)).toEqual([]);
  });

  test('pairs nothing of another name', () => {
    const before = [enumType(1, 'mood', [])];
    const after = [enumType(2, 'feeling', [])];

    expect(pairsOf(before, after)).toEqual([]);
  });

  test('never pairs a type whose oid is kept, as one renamed away while a new one takes its name', () => {
    const before = [enumType(1, 'mood', [])];
    const after = [enumType(1, 'feeling', []), enumType(2, 'mood', [])];

    expect(pairsOf(before, after)).toEqual([]);
  });

  test('pairs nothing across two databases', () => {
    const before = [enumType(1, 'mood', [])];
    const after = [enumType(2, 'mood', [])];

    expect([...pairMadeAgain(before, after, false)]).toEqual([]);
  });
});

describe('diffEnums on a type made again', () => {
  // The changes between the lists in one database, the pairs worked out as the diff works them
  function changesOf(before: SnapshotEnum[], after: SnapshotEnum[]) {
    return diffEnums(before, after, true, pairMadeAgain(before, after, true));
  }

  test('tells nothing for the same labels', () => {
    const before = [enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')])];
    const after = [enumType(2, 'mood', [label(20, 'sad'), label(21, 'ok')])];

    expect(changesOf(before, after)).toEqual([]);
  });

  test('tells a label gone as removed, by its text', () => {
    const before = [enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')])];
    const after = [enumType(2, 'mood', [label(20, 'sad')])];

    expect(changesOf(before, after)).toEqual([
      { type: 'enum-label-removed', enumType: mood, label: 'ok', index: 1 }
    ]);
  });

  test('tells a new label as added, with its place', () => {
    const before = [enumType(1, 'mood', [label(10, 'sad')])];
    const after = [enumType(2, 'mood', [label(20, 'sad'), label(21, 'ok')])];

    expect(changesOf(before, after)).toEqual([
      { type: 'enum-label-added', enumType: mood, label: 'ok', index: 1, precededBy: 'sad' }
    ]);
  });

  test('tells a label renamed in a type made again as one removed and one added', () => {
    const before = [enumType(1, 'mood', [label(10, 'sad')])];
    const after = [enumType(2, 'mood', [label(20, 'glad')])];

    expect(changesOf(before, after)).toEqual([
      { type: 'enum-label-added', enumType: mood, label: 'glad', index: 0, precededBy: null },
      { type: 'enum-label-removed', enumType: mood, label: 'sad', index: 0 }
    ]);
  });

  test('matches a kept type’s labels by oid and a type made again’s by text, side by side', () => {
    const tone = { namespace: 'public', name: 'tone' };
    const before = [
      enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')]),
      enumType(3, 'tone', [label(30, 'low')])
    ];
    const after = [
      enumType(2, 'mood', [label(20, 'sad'), label(21, 'ok')]),
      enumType(3, 'tone', [label(30, 'lo')])
    ];

    expect(changesOf(before, after)).toEqual([
      { type: 'enum-label-renamed', enumType: tone, oid: 30, before: 'low', after: 'lo' }
    ]);
  });

  test('tells the labels in another order as a reorder', () => {
    const before = [enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')])];
    const after = [enumType(2, 'mood', [label(20, 'ok'), label(21, 'sad')])];

    expect(changesOf(before, after)).toEqual([
      {
        type: 'enum-labels-reordered',
        enumType: mood,
        labels: { before: ['sad', 'ok'], after: ['ok', 'sad'] }
      }
    ]);
  });
});

describe('diffColumns on a column moved to a type made again', () => {
  // The changes of one column `c` of `public.users` in one database, the types made again as given
  function changesOf(
    before: Partial<SnapshotColumn>,
    after: Partial<SnapshotColumn>,
    madeAgain: Array<[number, number]>
  ) {
    const found = diffColumns(
      users,
      [column(1, 'c', { type: 'public.mood', ...before })],
      [column(1, 'c', { type: 'public.mood', ...after })],
      new Map(madeAgain),
      null
    );
    if ('problem' in found) throw new Error('a comparison within one database gave a problem');
    return found.changes;
  }

  test('tells no type change for a column moved to the later type', () => {
    expect(changesOf({ typeOid: 100 }, { typeOid: 200 }, [[100, 200]])).toEqual([]);
  });

  test('tells no type change for an array column moved to the later array type', () => {
    expect(changesOf({ typeOid: 1100 }, { typeOid: 1200 }, [[1100, 1200]])).toEqual([]);
  });

  test('still tells a change of the type modifier of such a column', () => {
    const changes = changesOf(
      { typeOid: 100, typeModifier: -1 },
      { typeOid: 200, typeModifier: 8 },
      [[100, 200]]
    );

    expect(changes).toEqual([
      {
        type: 'column-changed',
        table: users,
        column: { name: 'c' },
        fields: { type: { before: 'public.mood', after: 'public.mood' } },
        notNull: false
      }
    ]);
  });

  test('tells a type change that is no pair, though both print the same type', () => {
    const changes = changesOf({ typeOid: 100 }, { typeOid: 300 }, [[100, 200]]);

    expect(changes.map((change) => change.type)).toEqual(['column-changed']);
  });

  test('tells a type change when nothing is paired', () => {
    const changes = changesOf({ typeOid: 100 }, { typeOid: 200 }, []);

    expect(changes.map((change) => change.type)).toEqual(['column-changed']);
  });

  test('tells a column moved from the type to its array type as changed', () => {
    const changes = changesOf(
      { typeOid: 100, type: 'public.mood' },
      { typeOid: 1200, type: 'public.mood[]' },
      [
        [100, 200],
        [1100, 1200]
      ]
    );

    expect(changes).toEqual([
      {
        type: 'column-changed',
        table: users,
        column: { name: 'c' },
        fields: { type: { before: 'public.mood', after: 'public.mood[]' } },
        notNull: false
      }
    ]);
  });

  test('tells a column moved from the array type to the type as changed', () => {
    const changes = changesOf(
      { typeOid: 1100, type: 'public.mood[]' },
      { typeOid: 200, type: 'public.mood' },
      [
        [100, 200],
        [1100, 1200]
      ]
    );

    expect(changes).toEqual([
      {
        type: 'column-changed',
        table: users,
        column: { name: 'c' },
        fields: { type: { before: 'public.mood[]', after: 'public.mood' } },
        notNull: false
      }
    ]);
  });
});

// The bounds a partition has unless a test gives others
const BOUND = 'FOR VALUES FROM (1) TO (10)';

// A partitioned table as a partition names it, in `public`, with the partition's bounds
function parent(oid: number, name: string, bound = BOUND) {
  return { oid, namespace: 'public', name, bound };
}

// A table `part` of the oid 5 with the parent given (or none) and the clones given; its bound's
// tree follows the printed bound, as a column's trees follow its text (`treeOfText`)
function part(partitionOf: ReturnType<typeof parent> | null, rest = {}): SnapshotTable {
  const trees = {
    ...NO_TREES,
    columns: [{ name: 'id', default: null, generated: null }],
    partition: { bound: treeOfText(partitionOf?.bound ?? null), key: null }
  };
  return table(5, 'part', [column(1, 'id')], { partitionOf, trees, ...rest });
}

// The table `public.events` the tests of a partition key split by a key
const EVENTS = { namespace: 'public', name: 'events' };

// The columns the tests of a partition key give `public.events`: `created_at` and `region`
const EVENTS_COLUMNS = [column(1, 'created_at'), column(2, 'region')];

// A key over the columns given (0 for an expression), of the strategy given, whose operator classes
// and collations name nothing (the id 0), so only what a test sets is told apart
function keyOf(strategy: StoredPartitionKey['strategy'], columns: number[]): StoredPartitionKey {
  return {
    strategy,
    columns,
    operatorClasses: columns.map(() => 0),
    collations: columns.map(() => 0),
    expressions: null
  };
}

// A snapshot of `public.events` of the oid given, partitioned as printed by the key given, over the
// columns given (`created_at` and `region` unless a test gives others)
function eventsBy(
  printed: string,
  key: StoredPartitionKey,
  columns: SnapshotColumn[] = EVENTS_COLUMNS,
  oid = 1
): Snapshot {
  return snapshot(
    table(oid, 'events', columns, {
      kind: 'partitioned',
      partitionKey: printed,
      trees: { ...treesOfColumns(columns), partition: { bound: null, key } }
    })
  );
}

describe('diffSnapshots on partitions', () => {
  // The names a change of the tables public.p, public.q and public.part carries
  const P = { namespace: 'public', name: 'p' };
  const Q = { namespace: 'public', name: 'q' };
  const PART = { namespace: 'public', name: 'part' };

  describe('a partition added or removed', () => {
    test('names the parent a partition added belongs to, as the later snapshot names it', () => {
      const changes = diffSnapshots(snapshot(), snapshot(part(parent(1, 'p'))), {
        sameDatabase: true
      });

      expect(changes).toEqual([
        { type: 'table-added', table: PART, tableKind: 'table', parent: P }
      ]);
    });

    test('names the parent a partition removed belonged to, as the earlier snapshot names it', () => {
      const changes = diffSnapshots(snapshot(part(parent(1, 'p'))), snapshot(), {
        sameDatabase: true
      });

      expect(changes).toEqual([
        { type: 'table-removed', table: PART, tableKind: 'table', parent: P }
      ]);
    });

    test('names the parent when the snapshots come from two databases, matched by name', () => {
      const added = diffSnapshots(snapshot(), snapshot(part(parent(9, 'q'))), {
        sameDatabase: false
      });

      expect(added).toEqual([{ type: 'table-added', table: PART, tableKind: 'table', parent: Q }]);
    });

    test('names the parent of a partition that is a partitioned table itself, its kind kept', () => {
      const changes = diffSnapshots(
        snapshot(),
        snapshot(part(parent(1, 'p'), { kind: 'partitioned' })),
        {
          sameDatabase: true
        }
      );

      expect(changes).toEqual([
        { type: 'table-added', table: PART, tableKind: 'partitioned', parent: P }
      ]);
    });

    test('has no parent field for a table that is no partition', () => {
      const added = diffSnapshots(snapshot(), snapshot(part(null)), { sameDatabase: true });
      const removed = diffSnapshots(snapshot(part(null)), snapshot(), { sameDatabase: true });

      expect(added).toEqual([{ type: 'table-added', table: PART, tableKind: 'table' }]);
      expect(removed).toEqual([{ type: 'table-removed', table: PART, tableKind: 'table' }]);
      expect(added[0]).not.toHaveProperty('parent');
    });
  });

  describe('in one database', () => {
    const same = { sameDatabase: true };

    test('does not compare the key of a table kept: PostgreSQL cannot change it in place', () => {
      const before = eventsBy('RANGE (created_at)', keyOf('range', [1]));
      const after = eventsBy('LIST (region)', keyOf('list', [2]));

      expect(diffSnapshots(before, after, same)).toEqual([]);
    });

    test('tells a table that gained a parent as attached', () => {
      const changes = diffSnapshots(snapshot(part(null)), snapshot(part(parent(1, 'p'))), same);

      expect(changes).toEqual([
        { type: 'partition-attached', table: PART, parent: P, bound: BOUND }
      ]);
    });

    test('tells a table that lost its parent as detached, naming the parent it had', () => {
      const changes = diffSnapshots(snapshot(part(parent(1, 'p'))), snapshot(part(null)), same);

      expect(changes).toEqual([{ type: 'partition-detached', table: PART, parent: P }]);
    });

    test('tells a move between two parents as detached, then attached', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p'))),
        snapshot(part(parent(2, 'q'))),
        same
      );

      expect(changes).toEqual([
        { type: 'partition-detached', table: PART, parent: P },
        { type: 'partition-attached', table: PART, parent: Q, bound: BOUND }
      ]);
    });

    test('tells the bounds a partition moved to another parent is attached with', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p', 'FOR VALUES FROM (1) TO (10)'))),
        snapshot(part(parent(2, 'q', 'DEFAULT'))),
        same
      );

      expect(changes).toEqual([
        { type: 'partition-detached', table: PART, parent: P },
        { type: 'partition-attached', table: PART, parent: Q, bound: 'DEFAULT' }
      ]);
    });

    test('tells other bounds on the same parent as one change, not a detach and an attach', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p', 'FOR VALUES FROM (1) TO (10)'))),
        snapshot(part(parent(1, 'p', 'FOR VALUES FROM (1) TO (20)'))),
        same
      );

      expect(changes).toEqual([
        {
          type: 'partition-bound-changed',
          table: PART,
          parent: P,
          bound: { before: 'FOR VALUES FROM (1) TO (10)', after: 'FOR VALUES FROM (1) TO (20)' }
        }
      ]);
    });

    test('tells other bounds on a parent only renamed, naming the parent by its later name', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p', 'FOR VALUES IN (1)'))),
        snapshot(part(parent(1, 'q', 'DEFAULT'))),
        same
      );

      expect(changes).toEqual([
        {
          type: 'partition-bound-changed',
          table: PART,
          parent: Q,
          bound: { before: 'FOR VALUES IN (1)', after: 'DEFAULT' }
        }
      ]);
    });

    test('tells nothing when the parent and the bounds are the same, the parent renamed or not', () => {
      const kept = diffSnapshots(
        snapshot(part(parent(1, 'p'))),
        snapshot(part(parent(1, 'p'))),
        same
      );
      const renamed = diffSnapshots(
        snapshot(part(parent(1, 'p'))),
        snapshot(part(parent(1, 'q'))),
        same
      );

      expect([kept, renamed]).toEqual([[], []]);
    });

    test('tells a parent made again under its name as another one', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p'))),
        snapshot(part(parent(2, 'p'))),
        same
      );

      expect(changes.map((c) => c.type)).toEqual(['partition-detached', 'partition-attached']);
    });

    test('puts the change of parent after the kind and before the columns', () => {
      const before = snapshot(table(5, 'part', [column(1, 'id')], { partitionOf: null }));
      const after = snapshot(
        table(5, 'part', [column(1, 'id'), column(2, 'x')], {
          kind: 'partitioned',
          partitionOf: parent(1, 'p')
        })
      );

      expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
        'table-kind-changed',
        'partition-attached',
        'column-added'
      ]);
    });

    test('puts a rename before the move between parents, naming the table by its later name', () => {
      const before = snapshot(
        table(5, 'part', [column(1, 'id')], { partitionOf: parent(1, 'p_old') })
      );
      const after = snapshot(table(5, 'part2', [column(1, 'id')], { partitionOf: parent(2, 'q') }));
      const part2 = { namespace: 'public', name: 'part2' };

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-renamed', before: PART, after: part2 },
        {
          type: 'partition-detached',
          table: part2,
          parent: { namespace: 'public', name: 'p_old' }
        },
        { type: 'partition-attached', table: part2, parent: Q, bound: BOUND }
      ]);
    });

    test('puts a move to another schema before the move between parents', () => {
      const before = snapshot(table(5, 'part', [column(1, 'id')], { partitionOf: parent(1, 'p') }));
      const after = snapshot(
        table(5, 'part', [column(1, 'id')], { namespace: 'archive', partitionOf: parent(2, 'q') })
      );

      expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
        'table-moved',
        'partition-detached',
        'partition-attached'
      ]);
    });

    describe('the clones', () => {
      // The constraint of the oid 7 and the index of the oid 8, named as a clone and as one of
      // the table's own
      const key = constraint(7, 'part_pkey', [1], { kind: 'primary-key' });
      const own = index(8, 'part_x_idx', [1]);

      test('tells no constraint removed that became a clone on either side', () => {
        const before = snapshot(part(null, { constraints: [key] }));
        const after = snapshot(part(parent(1, 'p'), { clonedConstraints: [key] }));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'partition-attached'
        ]);
      });

      test('tells no constraint added that was a clone', () => {
        const before = snapshot(part(parent(1, 'p'), { clonedConstraints: [key] }));
        const after = snapshot(part(null, { constraints: [key] }));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'partition-detached'
        ]);
      });

      test('tells no index added or removed that was or became a clone', () => {
        const attached = snapshot(part(parent(1, 'p'), { clonedIndexes: [own] }));
        const detached = snapshot(part(null, { indexes: [own] }));

        expect([
          diffSnapshots(attached, detached, same).map((c) => c.type),
          diffSnapshots(detached, attached, same).map((c) => c.type)
        ]).toEqual([['partition-detached'], ['partition-attached']]);
      });

      test('still tells an addition in the same migration, whose oid is no clone’s', () => {
        const before = snapshot(part(parent(1, 'p'), { clonedIndexes: [own] }));
        const after = snapshot(part(null, { indexes: [own, index(9, 'part_new', [1])] }));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'partition-detached',
          'index-added'
        ]);
      });

      test('matches a clone by oid, not by name, in one database', () => {
        const before = snapshot(
          part(parent(1, 'p'), {
            clonedConstraints: [constraint(99, 'part_pkey', [1], { kind: 'primary-key' })]
          })
        );
        const after = snapshot(part(null, { constraints: [key] }));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'partition-detached',
          'constraint-made-again'
        ]);
      });

      // A clone is the table's own once detached, so what the same migration then does to it is told
      // as it is for any constraint or index
      describe('after the partition is detached', () => {
        const detached = (rest: Partial<SnapshotTable>) => snapshot(part(null, rest));
        const attached = snapshot(
          part(parent(1, 'p'), { clonedConstraints: [key], clonedIndexes: [own] })
        );

        test('tells a primary key dropped in the same migration as removed', () => {
          expect(diffSnapshots(attached, detached({ indexes: [own] }), same)).toEqual([
            { type: 'partition-detached', table: PART, parent: P },
            { type: 'constraint-removed', table: PART, constraint: key }
          ]);
        });

        test('tells an index dropped in the same migration as removed', () => {
          expect(diffSnapshots(attached, detached({ constraints: [key] }), same)).toEqual([
            { type: 'partition-detached', table: PART, parent: P },
            { type: 'index-removed', table: PART, index: own }
          ]);
        });

        test('tells a key and an index altered in the same migration as changed', () => {
          const later = detached({
            constraints: [{ ...key, deferrable: true }],
            indexes: [{ ...own, valid: false }]
          });

          expect(
            diffSnapshots(attached, later, same).map((c) => [c.type, 'fields' in c && c.fields])
          ).toEqual([
            ['partition-detached', false],
            ['constraint-changed', ['deferrable']],
            ['index-changed', ['valid']]
          ]);
        });

        test('tells nothing of a key and an index left as they were', () => {
          expect(
            diffSnapshots(attached, detached({ constraints: [key], indexes: [own] }), same).map(
              (c) => c.type
            )
          ).toEqual(['partition-detached']);
        });

        test('tells no removal for a clone of a partition that is still one', () => {
          // The same partition of the same parent, its clones given up by the parent's change
          const kept = snapshot(part(parent(1, 'p')));

          expect(diffSnapshots(attached, kept, same)).toEqual([]);
        });
      });
    });
  });

  describe('across two databases', () => {
    const apart = { sameDatabase: false };

    test('tells other bounds on the parent of the same name as one change', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p', 'FOR VALUES FROM (1) TO (10)'))),
        snapshot(part(parent(9, 'p', 'FOR VALUES FROM (1) TO (20)'))),
        apart
      );

      expect(changes).toEqual([
        {
          type: 'partition-bound-changed',
          table: PART,
          parent: P,
          bound: { before: 'FOR VALUES FROM (1) TO (10)', after: 'FOR VALUES FROM (1) TO (20)' },
          // What differs, across two databases: bounds no leaf can be named for are told whole
          differences: [
            {
              part: 'bound',
              kind: 'shape',
              before: 'FOR VALUES FROM (1) TO (10)',
              after: 'FOR VALUES FROM (1) TO (20)'
            }
          ]
        }
      ]);
    });

    test('tells a parent of another name as detached and attached, and no change of bounds', () => {
      const changes = diffSnapshots(
        snapshot(part(parent(1, 'p', 'FOR VALUES FROM (1) TO (10)'))),
        snapshot(part(parent(1, 'q', 'FOR VALUES FROM (1) TO (20)'))),
        apart
      );

      expect(changes.map((c) => c.type)).toEqual(['partition-detached', 'partition-attached']);
    });

    test('compares the parents by schema and name, whatever their oids', () => {
      const kept = diffSnapshots(
        snapshot(part(parent(1, 'p'))),
        snapshot(part(parent(9, 'p'))),
        apart
      );
      const moved = diffSnapshots(
        snapshot(part(parent(1, 'p'))),
        snapshot(part(parent(1, 'q'))),
        apart
      );

      expect([kept, moved.map((c) => c.type)]).toEqual([
        [],
        ['partition-detached', 'partition-attached']
      ]);
    });

    test('matches a clone by name, not by oid', () => {
      const key = constraint(7, 'part_pkey', [1], { kind: 'primary-key' });
      const own = index(8, 'part_x_idx', [1]);
      const attached = snapshot(
        part(parent(1, 'p'), {
          clonedConstraints: [{ ...key, oid: 70 }],
          clonedIndexes: [{ ...own, oid: 80 }]
        })
      );
      const detached = snapshot(part(null, { constraints: [key], indexes: [own] }));

      expect([
        diffSnapshots(detached, attached, apart).map((c) => c.type),
        diffSnapshots(attached, detached, apart).map((c) => c.type)
      ]).toEqual([['partition-attached'], ['partition-detached']]);
    });

    test('still tells an own constraint of another name than the clone', () => {
      const attached = snapshot(
        part(parent(1, 'p'), { clonedConstraints: [constraint(70, 'other_pkey', [1])] })
      );
      const detached = snapshot(part(null, { constraints: [constraint(7, 'part_pkey', [1])] }));

      expect(diffSnapshots(attached, detached, apart).map((c) => c.type)).toEqual([
        'partition-detached',
        'constraint-added'
      ]);
    });
  });
});

describe('diffSnapshots', () => {
  describe('in one database', () => {
    const same = { sameDatabase: true };

    test('gives no change for identical snapshots', () => {
      const one = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));

      expect(diffSnapshots(one, one, same)).toEqual([]);
    });

    test('gives no change for two empty snapshots', () => {
      expect(diffSnapshots(snapshot(), snapshot(), same)).toEqual([]);
    });

    test('adds a table without listing its columns', () => {
      const after = snapshot(table(1, 'users', [column(1, 'id')], { kind: 'partitioned' }));

      expect(diffSnapshots(snapshot(), after, same)).toEqual([
        { type: 'table-added', table: users, tableKind: 'partitioned' }
      ]);
    });

    test('removes a table without listing its columns', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, snapshot(), same)).toEqual([
        { type: 'table-removed', table: users, tableKind: 'table' }
      ]);
    });

    test('tells a table renamed from one dropped and added by its oid', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'people', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-renamed', before: users, after: { namespace: 'public', name: 'people' } }
      ]);
    });

    test('tells a table dropped and created again from a rename by its oid', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(2, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-removed', table: users, tableKind: 'table' },
        { type: 'table-added', table: users, tableKind: 'table' }
      ]);
    });

    test('tells a table moved to another schema', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'users', [column(1, 'id')], { namespace: 'audit' }));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-moved', before: users, after: { namespace: 'audit', name: 'users' } }
      ]);
    });

    test('gives a table moved and renamed at once as one change', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const moved = table(1, 'people', [column(1, 'id')], { namespace: 'audit' });

      expect(diffSnapshots(before, snapshot(moved), same)).toEqual([
        { type: 'table-moved', before: users, after: { namespace: 'audit', name: 'people' } }
      ]);
    });

    test('adds and removes columns, each with all its fields', () => {
      const gone = column(2, 'old', { type: 'text', notNull: true });
      const fresh = column(3, 'fresh', { default: '0' });
      const before = snapshot(table(1, 'users', [column(1, 'id'), gone]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), fresh]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-removed', table: users, column: gone },
        { type: 'column-added', table: users, column: fresh }
      ]);
    });

    test('tells a column renamed from one dropped and added by its attnum', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'mail')]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-renamed', table: users, attnum: 2, before: 'mail', after: 'email' }
      ]);
    });

    test('gives a column dropped and added again under its name as a removal and an addition', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), column(3, 'email')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-removed', table: users, column: column(2, 'email') },
        { type: 'column-added', table: users, column: column(3, 'email') }
      ]);
    });

    test('tells two columns swapped by name from their attnums', () => {
      const before = snapshot(table(1, 'users', [column(1, 'a'), column(2, 'b')]));
      const after = snapshot(table(1, 'users', [column(1, 'b'), column(2, 'a')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-renamed', table: users, attnum: 1, before: 'a', after: 'b' },
        { type: 'column-renamed', table: users, attnum: 2, before: 'b', after: 'a' }
      ]);
    });

    test('gives one change for a column with several fields changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            type: 'bigint',
            notNull: true,
            default: null,
            identity: 'always',
            generated: '(1 + 1)',
            collation: '"C"'
          })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            type: { before: 'integer', after: 'bigint' },
            notNull: { before: false, after: true },
            default: { before: '1', after: null },
            identity: { before: null, after: 'always' },
            generated: { before: null, after: '(1 + 1)' },
            generatedKind: { before: null, after: 'stored' },
            collation: { before: null, after: '"C"' }
          },
          notNull: true,
          generation: { kind: 'stored', expression: '(1 + 1)', notNull: true }
        }
      ]);
    });

    test('lists only the fields that changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { identity: 'always' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { identity: 'by default' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { identity: { before: 'always', after: 'by default' } }
        }
      ]);
    });

    test('tells a NOT NULL that goes from validated to NOT VALID while the column stays NOT NULL', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { notNull: true })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { notNull: true, notNullValidated: false })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { notNullValidated: { before: true, after: false } }
        }
      ]);
    });

    test('tells a NOT NULL validated later as a change of its validity alone', () => {
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { notNull: true, notNullValidated: false })])
      );
      const after = snapshot(table(1, 'users', [column(1, 'id', { notNull: true })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { notNullValidated: { before: false, after: true } }
        }
      ]);
    });

    test('tells a NOT NULL added NOT VALID as the change of NOT NULL, with no second change of validity', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { notNull: true, notNullValidated: false })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { notNull: { before: false, after: true } },
          notNullNotValid: true
        }
      ]);
    });

    test('tells a NOT NULL added and validated as the change of NOT NULL alone', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { notNull: true })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { notNull: { before: false, after: true } }
        }
      ]);
    });

    test('tells a NOT NULL that was NOT VALID and is dropped as the change of NOT NULL alone', () => {
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { notNull: true, notNullValidated: false })])
      );
      const after = snapshot(table(1, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { notNull: { before: true, after: false } }
        }
      ]);
    });

    test('tells a column whose generation goes from stored to virtual with the same expression', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { generated: '(a * 2)' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 2)', generatedKind: 'virtual' })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { generatedKind: { before: 'stored', after: 'virtual' } },
          generation: { kind: 'virtual', expression: '(a * 2)', notNull: false }
        }
      ]);
    });

    test('tells a virtual column whose expression changed', () => {
      const before = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            generated: '(a * 2)',
            generatedStored: '{A}',
            generatedKind: 'virtual'
          })
        ])
      );
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            generated: '(a * 3)',
            generatedStored: '{B}',
            generatedKind: 'virtual'
          })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { generated: { before: '(a * 2)', after: '(a * 3)' } },
          // The kind did not move, so only `generation` says the column is still virtual
          generation: { kind: 'virtual', expression: '(a * 3)', notNull: false }
        }
      ]);
    });

    test('tells a virtual column that is NOT NULL as such in what it says of its generation', () => {
      const virtual = { generatedKind: 'virtual', notNull: true } as const;
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 2)', ...virtual })])
      );
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 3)', ...virtual })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { generated: { before: '(a * 2)', after: '(a * 3)' } },
          generation: { kind: 'virtual', expression: '(a * 3)', notNull: true }
        }
      ]);
    });

    test('says nothing of a generation for a column that is not generated after the change', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { generated: '(a * 2)' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            generated: { before: '(a * 2)', after: null },
            generatedKind: { before: 'stored', after: null }
          }
        }
      ]);
    });

    test('tells a column that becomes a virtual generated column by its expression and its kind', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 2)', generatedKind: 'virtual' })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            generated: { before: null, after: '(a * 2)' },
            generatedKind: { before: null, after: 'virtual' }
          },
          generation: { kind: 'virtual', expression: '(a * 2)', notNull: false }
        }
      ]);
    });

    test('tells a column whose default alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { default: '2' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { default: { before: '1', after: '2' } }
        }
      ]);
    });

    test('tells a column whose generation expression alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { generated: '(1 + 1)' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { generated: '(2 + 2)' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { generated: { before: '(1 + 1)', after: '(2 + 2)' } },
          generation: { kind: 'stored', expression: '(2 + 2)', notNull: false }
        }
      ]);
    });

    test('tells a column whose collation alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: '"C"' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { collation: '"POSIX"' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { collation: { before: '"C"', after: '"POSIX"' } }
        }
      ]);
    });

    test('tells a type changed by its modifier, with the printed type before and after', () => {
      const varchar20 = { type: 'character varying(20)', typeOid: 1043, typeModifier: 24 };
      const before = snapshot(table(1, 'users', [column(1, 'id', varchar20)]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', { ...varchar20, type: 'character varying(30)', typeModifier: 34 })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            type: { before: 'character varying(20)', after: 'character varying(30)' }
          },
          notNull: false
        }
      ]);
    });

    test('tells a type changed by its oid alone, with the printed type before and after', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { type: 'public.mood' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { type: 'public.mood', typeOid: 4242 })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { type: { before: 'public.mood', after: 'public.mood' } },
          notNull: false
        }
      ]);
    });

    test('gives no change for a type, default, expression and collation printed anew', () => {
      // Each printed field follows another object's rename; what PostgreSQL stores is the same
      const stored = {
        typeOid: 4242,
        collationOid: 950,
        defaultStored: '{FUNCEXPR 1}',
        generatedStored: '{OPEXPR 1}'
      };
      const was = column(1, 'id', {
        ...stored,
        type: 'public.mood',
        default: "nextval('s1'::regclass)",
        generated: '(a * 2)',
        collation: '"C"'
      });
      const now = column(1, 'id', {
        ...stored,
        type: 'public.feeling',
        default: "nextval('s2'::regclass)",
        generated: '(b * 2)',
        collation: 's.c'
      });

      expect(
        diffSnapshots(snapshot(table(1, 'users', [was])), snapshot(table(1, 'users', [now])), same)
      ).toEqual([]);
    });

    test('tells a default changed in its stored form and its printed one', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { default: '2', defaultStored: 'other' })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { default: { before: '1', after: '2' } }
        }
      ]);
    });

    test('still tells two nextval defaults of other sequences when stored otherwise', () => {
      // The nextval rule is for two databases only: here the stored form decides
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { default: "nextval('s1'::regclass)" })])
      );
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', { default: "nextval('s2'::regclass)", defaultStored: 'other' })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            default: { before: "nextval('s1'::regclass)", after: "nextval('s2'::regclass)" }
          }
        }
      ]);
    });

    test('tells a generation expression changed in its stored form and its printed one', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { generated: '(a * 2)' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 3)', generatedStored: 'other' })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { generated: { before: '(a * 2)', after: '(a * 3)' } },
          generation: { kind: 'stored', expression: '(a * 3)', notNull: false }
        }
      ]);
    });

    test('gives no change for a default and an expression stored anew but printed alike', () => {
      // A type cast again re-parses a default, which may store it otherwise and print it alike
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { default: '1', generated: '(a * 2)' })])
      );
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            default: '1',
            defaultStored: 'other',
            generated: '(a * 2)',
            generatedStored: 'other'
          })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([]);
    });

    test('tells a collation changed by its oid, with the printed one before and after', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: 's.c' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { collation: 's.c', collationOid: 7 })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { collation: { before: 's.c', after: 's.c' } }
        }
      ]);
    });

    test.each([
      ['public.ltree', 'text', 0, 100],
      ['character varying', 'text', 100, 100],
      ['text', 'public.ltree', 100, 0]
    ])('tells a column moved from %s to %s by its type alone', (from, to, was, now) => {
      // Neither column names a collation of its own: each follows its type's, so the ids differ
      // (0 for `ltree`) while the type's change says it all
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { type: from, collationOid: was })])
      );
      const after = snapshot(table(1, 'users', [column(1, 'id', { type: to, collationOid: now })]));

      const [change] = diffSnapshots(before, after, same);

      expect(change).toMatchObject({ type: 'column-changed', fields: { type: { before: from } } });
      expect(change).not.toHaveProperty('fields.collation');
    });

    test('tells a collation the column names on one side only, within one database', () => {
      // `text COLLATE "C"` made `text`, which follows its type's collation
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: '"C"' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { collationOid: 100 })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { collation: { before: '"C"', after: null } }
        }
      ]);
    });

    test('tells a column whose nullability alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { notNull: true })]));
      const after = snapshot(table(1, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { notNull: { before: true, after: false } }
        }
      ]);
    });

    test('gives a column renamed and changed at once as two changes, by its new name', () => {
      const before = snapshot(table(1, 'users', [column(1, 'mail')]));
      const after = snapshot(table(1, 'users', [column(1, 'email', { notNull: true })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-renamed', table: users, attnum: 1, before: 'mail', after: 'email' },
        {
          type: 'column-changed',
          table: users,
          column: { name: 'email' },
          fields: { notNull: { before: false, after: true } }
        }
      ]);
    });

    test('names the columns of a renamed table by its new name', () => {
      const people = { namespace: 'public', name: 'people' };
      const before = snapshot(table(1, 'users', [column(1, 'mail')]));
      const after = snapshot(table(1, 'people', [column(1, 'email')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-renamed', before: users, after: people },
        { type: 'column-renamed', table: people, attnum: 1, before: 'mail', after: 'email' }
      ]);
    });

    test('puts a table’s own change before its columns, and its columns in attnum order', () => {
      const before = snapshot(table(1, 'users', [column(1, 'a'), column(2, 'b'), column(3, 'c')]));
      const after = snapshot(
        table(1, 'people', [column(1, 'a2'), column(3, 'c', { type: 'text' }), column(4, 'd')])
      );

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        {
          type: 'table-renamed',
          before: users,
          after: { namespace: 'public', name: 'people' }
        },
        {
          type: 'column-renamed',
          table: { namespace: 'public', name: 'people' },
          attnum: 1,
          before: 'a',
          after: 'a2'
        },
        {
          type: 'column-removed',
          table: { namespace: 'public', name: 'people' },
          column: column(2, 'b')
        },
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 'people' },
          column: { name: 'c' },
          fields: { type: { before: 'integer', after: 'text' } },
          notNull: false
        },
        {
          type: 'column-added',
          table: { namespace: 'public', name: 'people' },
          column: column(4, 'd')
        }
      ]);
    });

    test('orders tables by schema and name, whatever order they are given in', () => {
      const before = snapshot();
      const after = snapshot(
        table(1, 'users', [], { namespace: 'public' }),
        table(2, 'zebra', [], { namespace: 'audit' }),
        table(3, 'apple', [], { namespace: 'public' }),
        table(4, 'Zed', [], { namespace: 'public' })
      );

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        {
          type: 'table-added',
          table: { namespace: 'audit', name: 'zebra' },
          tableKind: 'table'
        },
        { type: 'table-added', table: { namespace: 'public', name: 'Zed' }, tableKind: 'table' },
        { type: 'table-added', table: { namespace: 'public', name: 'apple' }, tableKind: 'table' },
        { type: 'table-added', table: users, tableKind: 'table' }
      ]);
    });

    test('orders names by their UTF-8 bytes, as the snapshot is read', () => {
      const before = snapshot();
      const after = snapshot(table(1, '\u{10000}', []), table(2, '｡', []));

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        { type: 'table-added', table: { namespace: 'public', name: '｡' }, tableKind: 'table' },
        {
          type: 'table-added',
          table: { namespace: 'public', name: '\u{10000}' },
          tableKind: 'table'
        }
      ]);
    });

    test('orders a removed table by its earlier name among the kept ones', () => {
      const before = snapshot(table(1, 'b', []), table(2, 'a', []), table(3, 'c', []));
      const after = snapshot(table(1, 'b', []), table(3, 'd', []));

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        { type: 'table-removed', table: { namespace: 'public', name: 'a' }, tableKind: 'table' },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'c' },
          after: { namespace: 'public', name: 'd' }
        }
      ]);
    });

    test('orders a kept table by its later name, not its earlier', () => {
      const before = snapshot(table(1, 'a_old', []), table(2, 'm', []), table(3, 'q', []));
      const after = snapshot(table(1, 'z_new', []), table(2, 'm', []));

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        { type: 'table-removed', table: { namespace: 'public', name: 'q' }, tableKind: 'table' },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'a_old' },
          after: { namespace: 'public', name: 'z_new' }
        }
      ]);
    });

    test('orders a kept table by its later schema, not its earlier', () => {
      const before = snapshot(
        table(1, 'users', [], { namespace: 'z' }),
        table(2, 'x', [], { namespace: 'm' })
      );
      const after = snapshot(
        table(1, 'users', [], { namespace: 'a' }),
        table(2, 'y', [], { namespace: 'm' })
      );

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        {
          type: 'table-moved',
          before: { namespace: 'z', name: 'users' },
          after: { namespace: 'a', name: 'users' }
        },
        {
          type: 'table-renamed',
          before: { namespace: 'm', name: 'x' },
          after: { namespace: 'm', name: 'y' }
        }
      ]);
    });

    test('removes a partitioned table with its kind', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')], { kind: 'partitioned' }));

      expect(diffSnapshots(before, snapshot(), same)).toEqual([
        { type: 'table-removed', table: users, tableKind: 'partitioned' }
      ]);
    });

    test('tells two tables that swapped names by their oids', () => {
      const before = snapshot(table(1, 'a', []), table(2, 'b', []));
      const after = snapshot(table(1, 'b', []), table(2, 'a', []));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'b' },
          after: { namespace: 'public', name: 'a' }
        },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'a' },
          after: { namespace: 'public', name: 'b' }
        }
      ]);
    });

    test('puts a removed table before a kept one that took its name', () => {
      const before = snapshot(table(1, 'a', []), table(2, 'b', []));
      const after = snapshot(table(2, 'a', []));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-removed', table: { namespace: 'public', name: 'a' }, tableKind: 'table' },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'b' },
          after: { namespace: 'public', name: 'a' }
        }
      ]);
    });

    test('does not change the snapshots it is given', () => {
      const before = snapshot(table(1, 'users', [column(2, 'b'), column(1, 'a')]));
      const after = snapshot(table(1, 'users', [column(1, 'a')]));
      const copy = structuredClone({ before, after });

      diffSnapshots(before, after, same);

      expect({ before, after }).toEqual(copy);
    });

    describe('constraints', () => {
      test('adds a constraint to a kept table', () => {
        const added = constraint(7, 'u', [1]);

        expect(diffSnapshots(withConstraints(), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added }
        ]);
      });

      test('removes a constraint from a kept table', () => {
        const removed = constraint(7, 'u', [1]);

        expect(diffSnapshots(withConstraints(removed), withConstraints(), same)).toEqual([
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      test('tells a constraint of the same name and definition with a new oid as made again', () => {
        const removed = constraint(7, 'u', [1]);
        const added = constraint(8, 'u', [1]);

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a constraint made again with another definition as one change of it', () => {
        const removed = constraint(7, 'u', [1]);
        const added = constraint(8, 'u', [1, 2]);

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: removed,
            after: added,
            fields: ['columns']
          }
        ]);
      });

      // One constraint of each kind, by the oid it is given and the fields the test sets
      const MADE_AGAIN_KINDS: {
        kind: string;
        make: (oid: number, rest?: Partial<SnapshotConstraint>) => SnapshotConstraint;
      }[] = [
        {
          kind: 'primary key',
          make: (oid, rest) => constraint(oid, 'k', [1], { kind: 'primary-key', ...rest })
        },
        { kind: 'unique', make: (oid, rest) => constraint(oid, 'k', [1], rest) },
        { kind: 'foreign key', make: (oid, rest) => ({ ...foreignKey(oid, 'k', [1]), ...rest }) },
        { kind: 'check', make: (oid, rest) => check(oid, 'k', '{A}', rest) },
        {
          kind: 'exclusion',
          make: (oid, rest) => constraint(oid, 'k', [1], { kind: 'exclusion', ...rest })
        }
      ];

      test.each(MADE_AGAIN_KINDS)(
        'tells a $kind constraint made again unchanged as made again',
        ({ make }) => {
          const changes = diffSnapshots(withConstraints(make(7)), withConstraints(make(8)), same);

          expect(changes).toEqual([madeAgainAs(make(7), make(8))]);
        }
      );

      test.each(MADE_AGAIN_KINDS)(
        'tells deferrable of a $kind constraint made again as its own field',
        ({ make }) => {
          const after = withConstraints(make(8, { deferrable: true }));

          expect(fieldsOf(diffSnapshots(withConstraints(make(7)), after, same))).toEqual([
            ['deferrable']
          ]);
        }
      );

      test.each(MADE_AGAIN_KINDS)(
        'tells deferred of a $kind constraint made again as its own field',
        ({ make }) => {
          const after = withConstraints(make(8, { deferred: true }));

          expect(fieldsOf(diffSnapshots(withConstraints(make(7)), after, same))).toEqual([
            ['deferred']
          ]);
        }
      );

      test.each(MADE_AGAIN_KINDS)(
        'tells validated of a $kind constraint made again as its own field',
        ({ make }) => {
          const after = withConstraints(make(8, { validated: false }));

          expect(fieldsOf(diffSnapshots(withConstraints(make(7)), after, same))).toEqual([
            ['validated']
          ]);
        }
      );

      test('tells a foreign key made again after the table it points at was renamed as made again', () => {
        const removed = foreignKey(7, 'fk', [1]);
        const added = {
          ...foreignKey(8, 'fk', [1]),
          definition: 'FOREIGN KEY (1) REFERENCES other.renamed(id)'
        };

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test.each<{
        change: string;
        reference: Partial<ConstraintReference>;
        field: ConstraintField;
      }>([
        { change: 'another table', reference: { tableOid: 51 }, field: 'references' },
        { change: 'other columns', reference: { columns: [2] }, field: 'references' },
        { change: 'another update action', reference: { onUpdate: 'cascade' }, field: 'onUpdate' },
        { change: 'another delete action', reference: { onDelete: 'set null' }, field: 'onDelete' },
        { change: 'another match type', reference: { match: 'full' }, field: 'match' }
      ])(
        'tells a foreign key made again with $change as a change of $field',
        ({ reference, field }) => {
          const before = withConstraints(foreignKey(7, 'fk', [1]));
          const after = withConstraints(foreignKey(8, 'fk', [1], reference));

          expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([[field]]);
        }
      );

      test('gives no change for ON DELETE SET NULL (a, b) against SET NULL (b, a)', () => {
        const before = withConstraints(
          foreignKey(7, 'fk', [1, 2], { onDelete: 'set null', onDeleteColumns: [1, 2] })
        );
        const after = withConstraints(
          foreignKey(7, 'fk', [1, 2], { onDelete: 'set null', onDeleteColumns: [2, 1] })
        );

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells a foreign key made again with ON DELETE SET NULL columns reordered as made again', () => {
        const removed = foreignKey(7, 'fk', [1, 2], {
          onDelete: 'set null',
          onDeleteColumns: [1, 2]
        });
        const added = foreignKey(8, 'fk', [1, 2], {
          onDelete: 'set null',
          onDeleteColumns: [2, 1]
        });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells the columns of a foreign key’s ON DELETE SET NULL (...) changed as its delete action', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1, 2], { onDelete: 'set null' }));
        const after = withConstraints(
          foreignKey(8, 'fk', [1, 2], { onDelete: 'set null', onDeleteColumns: [2] })
        );

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([['onDelete']]);
      });

      test('tells a foreign key made again over other columns as a change of the columns', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(foreignKey(8, 'fk', [2]));

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([['columns']]);
      });

      test('tells a check made again whose printed form is equal as made again', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{B}');

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a check made again whose stored form is equal as made again', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{A}', { definition: 'CHECK ((b <> 0))' });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      // The stored form says nothing of NO INHERIT, which is a field of its own
      test('tells a check made again that differs only in noInherit as a change of its definition', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{A}', { noInherit: true });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: removed,
            after: added,
            fields: ['definition']
          }
        ]);
      });

      test('tells a check made again NO INHERIT both times with an equal stored form as made again', () => {
        const removed = check(7, 'c', '{A}', { noInherit: true });
        const added = check(8, 'c', '{A}', {
          noInherit: true,
          definition: 'CHECK ((b <> 0)) NO INHERIT'
        });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a check made again with neither form equal as one change, with both printed', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{B}', { definition: 'CHECK ((a > 1))' });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: removed,
            after: added,
            fields: ['check']
          }
        ]);
      });

      test.each([
        { kind: 'primary-key' },
        { kind: 'unique' },
        { kind: 'exclusion' },
        { kind: 'check' }
      ] as const)(
        'tells a $kind constraint made again under the same text over other columns as a change of the columns',
        ({ kind }) => {
          const text = { kind, definition: 'UNIQUE (email)', checkStored: '{A}' };
          const before = withConstraints(constraint(7, 'k', [1], text));
          const after = withConstraints(constraint(8, 'k', [2], text));

          expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([['columns']]);
        }
      );

      test.each([{ kind: 'primary-key' }, { kind: 'unique' }, { kind: 'exclusion' }] as const)(
        'tells a $kind constraint made again with another printed form as a change of its definition',
        ({ kind }) => {
          const before = withConstraints(constraint(7, 'k', [1], { kind }));
          const after = withConstraints(
            constraint(9, 'k', [1], { kind, definition: 'UNIQUE (1) NULLS NOT DISTINCT' })
          );

          expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([['definition']]);
        }
      );

      test('tells a key made again with its columns and its printed definition changed by the columns', () => {
        const before = withConstraints(constraint(7, 'k', [1]));
        const after = withConstraints(constraint(8, 'k', [2], { definition: 'UNIQUE (2)' }));

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([['columns']]);
      });

      test('keeps a removal and an addition when the same name is made again as another kind', () => {
        const removed = constraint(7, 'k', [1]);
        const added = constraint(8, 'k', [1], { kind: 'primary-key' });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      test('orders a constraint made again among the others by its name, a rename before its change', () => {
        const before = withConstraints(
          constraint(1, 'old', [1]),
          constraint(2, 'm', [1]),
          constraint(3, 'z', [1])
        );
        const after = withConstraints(
          constraint(1, 'new', [1], { deferrable: true }),
          constraint(4, 'm', [1, 2]),
          constraint(5, 'b', [3])
        );

        expect(constraintNames(diffSnapshots(before, after, same))).toEqual([
          ['constraint-added', 'b'],
          ['constraint-changed', 'm'],
          ['constraint-renamed'],
          ['constraint-changed', 'new'],
          ['constraint-removed', 'z']
        ]);
      });

      test.each(MADE_AGAIN_KINDS)(
        'tells a $kind constraint dropped and added under another name as made again',
        ({ make }) => {
          const removed = make(7, { name: 'old' });
          const added = make(8, { name: 'new' });

          expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
            madeAgainAs(removed, added)
          ]);
        }
      );

      test('tells a foreign key made again under another name around a renamed table as made again', () => {
        const removed = foreignKey(7, 'fk_old', [1]);
        // The same stored reference, printed with the new table name
        const added = {
          ...foreignKey(8, 'fk_new', [1]),
          definition: 'FOREIGN KEY (1) REFERENCES other.renamed(id)'
        };

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test.each([
        { flag: 'deferrable', rest: { deferrable: true } },
        { flag: 'deferred', rest: { deferred: true } },
        { flag: 'validated', rest: { validated: false } },
        { flag: 'enforced', rest: { enforced: false, validated: false } },
        { flag: 'NO INHERIT', rest: { noInherit: true } }
      ])('keeps a removal and an addition of one rule with another $flag', ({ rest }) => {
        const removed = check(7, 'old', '{A}');
        const added = check(8, 'new', '{A}', rest);

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      test('keeps a removal and an addition of two rules', () => {
        const removed = constraint(7, 'old', [1]);
        const added = constraint(8, 'new', [2]);
        const pointing = foreignKey(9, 'to_other', [1], { tableOid: 51 });

        expect(
          constraintNames(diffSnapshots(withConstraints(removed), withConstraints(added), same))
        ).toEqual([
          ['constraint-added', 'new'],
          ['constraint-removed', 'old']
        ]);
        expect(
          constraintNames(
            diffSnapshots(
              withConstraints(foreignKey(7, 'fk', [1])),
              withConstraints(pointing),
              same
            )
          )
        ).toEqual([
          ['constraint-removed', 'fk'],
          ['constraint-added', 'to_other']
        ]);
      });

      test('pairs a removal with the first of several additions of its rule in name order', () => {
        const removed = constraint(7, 'old', [1]);
        const first = constraint(8, 'a_new', [1]);
        const second = constraint(9, 'b_new', [1]);

        expect(
          diffSnapshots(withConstraints(removed), withConstraints(second, first), same)
        ).toEqual([
          madeAgainAs(removed, first),
          { type: 'constraint-added', table: users, constraint: second }
        ]);
      });

      test('pairs an addition with the first of several removals of its rule in name order', () => {
        const first = constraint(7, 'a_old', [1]);
        const second = constraint(8, 'b_old', [1]);
        const added = constraint(9, 'new', [1]);

        expect(diffSnapshots(withConstraints(second, first), withConstraints(added), same)).toEqual(
          [
            { type: 'constraint-removed', table: users, constraint: second },
            madeAgainAs(first, added)
          ]
        );
      });

      test('pairs two removals with two additions by their rules', () => {
        const one = constraint(1, 'one', [1]);
        const two = constraint(2, 'two', [2]);
        const uno = constraint(3, 'uno', [1]);
        const dos = constraint(4, 'dos', [2]);

        expect(diffSnapshots(withConstraints(one, two), withConstraints(uno, dos), same)).toEqual([
          madeAgainAs(two, dos),
          madeAgainAs(one, uno)
        ]);
      });

      test('orders a constraint made again under two names at its later name among the others', () => {
        const before = withConstraints(constraint(1, 'm_old', [1]), constraint(2, 'z', [1, 2]));
        // `mm` sorts between the earlier name and the later one, so the rename's place shows
        const after = withConstraints(
          constraint(3, 'b_added', [3]),
          constraint(4, 'n_new', [1]),
          constraint(5, 'mm', [4]),
          constraint(6, 'z', [1, 2, 3])
        );

        expect(constraintNames(diffSnapshots(before, after, same))).toEqual([
          ['constraint-added', 'b_added'],
          ['constraint-added', 'mm'],
          ['constraint-made-again', 'n_new'],
          ['constraint-changed', 'z']
        ]);
      });

      // Pins the bucketing by kind in `pairUnderTwoNames`: the same columns, printed definition and flags
      // under two names and two kinds are not one rule
      test.each(['exclusion', 'primary-key'] as const)(
        'keeps a removal of a unique constraint and an addition of a %s one under another name',
        (kind) => {
          const removed = constraint(7, 'old', [1]);
          const added = constraint(8, 'new', [1], { kind });

          expect(
            constraintNames(diffSnapshots(withConstraints(removed), withConstraints(added), same))
          ).toEqual([
            ['constraint-added', 'new'],
            ['constraint-removed', 'old']
          ]);
        }
      );

      // A check is the same rule when either its stored form or its printed one is equal, as
      // when it is made again under its name
      test.each([
        {
          name: 'the stored form equal and the printed one not (a column renamed)',
          removed: check(7, 'old', '{A}'),
          added: check(8, 'new', '{A}', { definition: 'CHECK ((x > 0))' })
        },
        {
          name: 'the printed form equal and the stored one not',
          removed: check(7, 'old', '{A}'),
          added: check(8, 'new', '{B}')
        }
      ])('tells a check under another name with $name as made again', ({ removed, added }) => {
        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('keeps a removal and an addition of a check under two names with neither form equal', () => {
        const removed = check(7, 'old', '{A}');
        const added = check(8, 'new', '{B}', { definition: 'CHECK ((x > 0))' });

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      test('leaves a constraint made again under its name out of the pairing, when it is the same', () => {
        const kept = constraint(1, 'k', [1]);
        const keptAgain = constraint(3, 'k', [1]);
        const old = constraint(2, 'old', [1]);
        const added = constraint(4, 'new', [1]);
        const before = withConstraints(kept, old);
        const after = withConstraints(keptAgain, added);

        expect(diffSnapshots(before, after, same)).toEqual([
          madeAgainAs(kept, keptAgain),
          madeAgainAs(old, added)
        ]);
      });

      // `k` is made again with other columns, so it cannot take the rename that `old` has
      test('leaves a constraint made again under its name out of the pairing, when it changed', () => {
        const earlier = constraint(1, 'k', [1]);
        const later = constraint(3, 'k', [1, 2]);
        const old = constraint(2, 'old', [1]);
        const added = constraint(4, 'new', [1]);

        expect(
          diffSnapshots(withConstraints(earlier, old), withConstraints(later, added), same)
        ).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['columns']
          },
          madeAgainAs(old, added)
        ]);
      });

      // The earlier and later snapshot of `users` (oid 1, columns `a` and `b`) with the given
      // constraints, the table `parent` (oid 50, column `id`) a foreign key points at, and the table
      // `third` (oid 60, column `x`): `retype` gives the column `attnum` of the table `oid` other
      // stored fields in the later snapshot
      function retyped(
        removed: SnapshotConstraint,
        added: SnapshotConstraint,
        retype: { oid: number; attnum: number; rest: Partial<SnapshotColumn> }
      ): [Snapshot, Snapshot] {
        const tables = (constraints: SnapshotConstraint[], later: boolean) => {
          const columnsOf = (oid: number, columns: SnapshotColumn[]) =>
            columns.map((each) =>
              later && retype.oid === oid && retype.attnum === each.attnum
                ? { ...each, ...retype.rest }
                : each
            );
          return snapshot(
            table(1, 'users', columnsOf(1, [column(1, 'a'), column(2, 'b')]), { constraints }),
            table(50, 'parent', columnsOf(50, [column(1, 'id')])),
            table(60, 'third', columnsOf(60, [column(1, 'x')]))
          );
        };
        return [tables([removed], false), tables([added], true)];
      }

      // The constraint changes of a diff, which the retyped column's own change does not hide
      function constraintChanges(changes: Change[]): Change[] {
        return changes.filter((change) => change.type.startsWith('constraint-'));
      }

      // What PostgreSQL stores for a column that changed its type, its modifier or its collation
      const RETYPES: { stored: string; rest: Partial<SnapshotColumn> }[] = [
        { stored: 'type', rest: { typeOid: 20 } },
        { stored: 'type modifier', rest: { typeModifier: 14 } },
        { stored: 'collation', rest: { collationOid: 950 } }
      ];

      test.each(RETYPES)(
        'gives no constraint change for a key and a check made again over a column whose $stored changed',
        ({ rest }) => {
          const made = [
            [constraint(7, 'k', [1]), constraint(8, 'k', [1])],
            [check(7, 'c', '{A}'), check(8, 'c', '{A}')],
            [foreignKey(7, 'fk', [1]), foreignKey(8, 'fk', [1])]
          ];

          const found = made.map(([removed, added]) => {
            const [before, after] = retyped(removed, added, { oid: 1, attnum: 1, rest });
            return constraintChanges(diffSnapshots(before, after, same));
          });

          expect(found).toEqual([[], [], []]);
        }
      );

      test.each(RETYPES)(
        'gives no constraint change for a foreign key made again to a column whose $stored changed',
        ({ rest }) => {
          const [before, after] = retyped(foreignKey(7, 'fk', [2]), foreignKey(8, 'fk', [2]), {
            oid: 50,
            attnum: 1,
            rest
          });

          expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([]);
        }
      );

      test('marks a check made again for a retyped column whose only difference is its stored form', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{B}', { definition: 'CHECK ((a > 1))' });
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: removed,
            after: added,
            fields: ['check'],
            retyped: true
          }
        ]);
      });

      test('does not mark a retyped check when a flag differs beside its stored form', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{B}', { definition: 'CHECK ((a > 1))', validated: false });
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        const found = constraintChanges(diffSnapshots(before, after, same));

        expect(fieldsOf(found)).toEqual([['check', 'validated']]);
        expect(found[0]).not.toHaveProperty('retyped');
      });

      test('does not mark a retyped check whose NO INHERIT differs beside its stored form', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{B}', { definition: 'CHECK ((a > 1))', noInherit: true });
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        const found = constraintChanges(diffSnapshots(before, after, same));

        expect(fieldsOf(found)).toEqual([['check']]);
        expect(found[0]).not.toHaveProperty('retyped');
      });

      test.each([
        { what: 'only the second of two columns', rest: { typeOid: 20 } },
        {
          what: 'the second of two columns, which was also renamed',
          rest: { typeOid: 20, name: 'b2' }
        }
      ])('marks a check over two columns when $what changed type', ({ rest }) => {
        const removed = constraint(7, 'c', [1, 2], {
          kind: 'check',
          definition: 'CHECK ((a < b))',
          checkStored: '{A}'
        });
        const added = constraint(8, 'c', [1, 2], {
          kind: 'check',
          definition: 'CHECK ((a < b2))',
          checkStored: '{B}'
        });
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 2,
          rest
        });

        const found = constraintChanges(diffSnapshots(before, after, same));

        expect(found.map((change) => change.type)).toEqual(['constraint-changed']);
        expect(found[0]).toHaveProperty('retyped', true);
      });

      test('does not mark a foreign key or a unique constraint made again for a retyped column', () => {
        const kinds = [
          [foreignKey(7, 'fk', [1]), foreignKey(8, 'fk', [1], { onDelete: 'cascade' })],
          [constraint(7, 'k', [1]), constraint(8, 'k', [1], { deferrable: true })]
        ];

        const found = kinds.map(([removed, added]) => {
          const [before, after] = retyped(removed, added, {
            oid: 1,
            attnum: 1,
            rest: { typeOid: 20 }
          });
          return constraintChanges(diffSnapshots(before, after, same));
        });

        expect(found.map((changes) => changes.map((change) => change.type))).toEqual([
          ['constraint-changed'],
          ['constraint-changed']
        ]);
        expect(found.flat().map((change) => 'retyped' in change)).toEqual([false, false]);
      });

      test('does not mark a check whose stored form differs when no column changed type', () => {
        const removed = check(7, 'c', '{A}');
        const added = check(8, 'c', '{B}', { definition: 'CHECK ((a > 1))' });
        const [before, after] = retyped(removed, added, { oid: 1, attnum: 1, rest: {} });

        const found = constraintChanges(diffSnapshots(before, after, same));

        expect(fieldsOf(found)).toEqual([['check']]);
        expect(found[0]).not.toHaveProperty('retyped');
      });

      test('tells a constraint made again when only a column of another table with its attnum changed', () => {
        const removed = constraint(7, 'k', [1]);
        const added = constraint(8, 'k', [1]);
        const [before, after] = retyped(removed, added, {
          oid: 60,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a constraint made again when only a column it does not cover changed', () => {
        const removed = constraint(7, 'k', [1]);
        const added = constraint(8, 'k', [1]);
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 2,
          rest: { typeOid: 20 }
        });

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a foreign key made again when only a column it does not point at changed', () => {
        const removed = foreignKey(7, 'fk', [1]);
        const added = foreignKey(8, 'fk', [1]);
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 2,
          rest: { typeOid: 20 }
        });

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a constraint made again under another name though its column changed type', () => {
        const removed = constraint(7, 'old', [1]);
        const added = constraint(8, 'new', [1]);
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a foreign key made again when only a column of another table with the attnum it points at changed', () => {
        // The key's own column (2) and its target (parent's column 1) stay as they were; only the
        // column 1 of the table `third` is retyped
        const removed = foreignKey(7, 'fk', [2]);
        const added = foreignKey(8, 'fk', [2]);
        const [before, after] = retyped(removed, added, {
          oid: 60,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('tells a key made again over other columns as a change of them, though one is retyped', () => {
        // The same printed rule over column 1 before and column 2 after, and the reverse: the
        // retyped column 1 is covered by one constraint of the pair, whichever side it is on, yet
        // the key covers another column, which the retype does not explain
        const pairs = [
          [constraint(7, 'k', [1]), constraint(8, 'k', [2], { definition: 'UNIQUE (1)' })],
          [constraint(7, 'k', [2], { definition: 'UNIQUE (1)' }), constraint(8, 'k', [1])]
        ];

        const found = pairs.map(([removed, added]) => {
          const [before, after] = retyped(removed, added, {
            oid: 1,
            attnum: 1,
            rest: { typeOid: 20 }
          });
          return fieldsOf(constraintChanges(diffSnapshots(before, after, same)));
        });

        expect(found).toEqual([[['columns']], [['columns']]]);
      });

      test('tells a constraint made again over a column the later table adds as a change of its columns', () => {
        // The column 3 has no earlier column to differ from, so the constraint over it stands
        const removed = constraint(7, 'k', [1]);
        const added = constraint(8, 'k', [3], { definition: 'UNIQUE (1)' });
        const before = snapshot(table(1, 'users', [column(1, 'a')], { constraints: [removed] }));
        const after = snapshot(
          table(1, 'users', [column(1, 'a'), column(3, 'c')], { constraints: [added] })
        );

        expect(fieldsOf(constraintChanges(diffSnapshots(before, after, same)))).toEqual([
          ['columns']
        ]);
      });

      test('tells no constraint made again across two databases, though a column changed type', () => {
        // Their oids mean nothing to each other, so no column counts as retyped and no pair is
        // made: a key under another name is a removal and an addition, as with no retype
        const removed = constraint(7, 'old', [1]);
        const added = constraint(8, 'new', [1]);
        const [before, after] = retyped(removed, added, {
          oid: 1,
          attnum: 1,
          rest: { typeOid: 20 }
        });

        expect(
          constraintChanges(diffSnapshots(before, after, { sameDatabase: false })).map(
            (change) => change.type
          )
        ).toEqual(['constraint-added', 'constraint-removed']);
      });

      test('does not count a column of a table dropped and created again as retyped', () => {
        const removed = constraint(7, 'k', [1]);
        const added = constraint(8, 'k', [1]);
        const before = snapshot(
          table(1, 'users', [column(1, 'a')], { constraints: [removed] }),
          table(60, 'third', [column(1, 'x')])
        );
        const after = snapshot(
          table(1, 'users', [column(1, 'a')], { constraints: [added] }),
          table(61, 'third', [column(1, 'x', { type: 'text' })])
        );

        expect(constraintChanges(diffSnapshots(before, after, same))).toEqual([
          madeAgainAs(removed, added)
        ]);
      });

      test('renames a constraint that keeps its oid', () => {
        const before = withConstraints(constraint(7, 'old', [1]));
        const after = withConstraints(constraint(7, 'new', [1]));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'constraint-renamed', table: users, oid: 7, before: 'old', after: 'new' }
        ]);
      });

      test('gives no change when only the printed definition changed', () => {
        const before = withConstraints(constraint(7, 'u', [1, 2]));
        const after = withConstraints(
          constraint(7, 'u', [1, 2], { definition: 'UNIQUE (renamed, b)' })
        );

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('gives no change when only a check’s printed definition changed', () => {
        const before = withConstraints(check(7, 'c', '{A}'));
        const after = withConstraints(check(7, 'c', '{A}', { definition: 'CHECK ((aa > 0))' }));

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells a check whose stored expression changed', () => {
        const earlier = check(7, 'c', '{A}');
        const later = check(7, 'c', '{B}', { definition: 'CHECK ((a > 1))' });

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['check']
          }
        ]);
      });

      test('tells the columns a constraint covers changed', () => {
        const earlier = constraint(7, 'u', [1]);
        const later = constraint(7, 'u', [1, 2]);

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['columns']
          }
        ]);
      });

      test('tells the table or the columns a foreign key points at changed', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const otherTable = withConstraints(foreignKey(7, 'fk', [1], { tableOid: 51 }));
        const otherColumns = withConstraints(foreignKey(7, 'fk', [1], { columns: [2] }));

        expect([
          fieldsOf(diffSnapshots(before, otherTable, same)),
          fieldsOf(diffSnapshots(before, otherColumns, same))
        ]).toEqual([[['references']], [['references']]]);
      });

      test('gives no change when the table a foreign key points at is renamed or moved', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints({
          ...foreignKey(7, 'fk', [1], { name: 'renamed', namespace: 'other2' }),
          definition: 'FOREIGN KEY (1) REFERENCES other2.renamed(id)'
        });

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      // A hand-built case: PostgreSQL never changes a constraint's kind under its oid
      test('tells a reference that appears or goes as a change of the reference', () => {
        const plain = withConstraints(constraint(7, 'fk', [1]));
        const pointing = withConstraints(foreignKey(7, 'fk', [1]));

        expect([
          fieldsOf(diffSnapshots(plain, pointing, same)),
          fieldsOf(diffSnapshots(pointing, plain, same))
        ]).toEqual([[['references']], [['references']]]);
      });

      test('tells a foreign key’s actions and match type changed, each its own field', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(
          foreignKey(7, 'fk', [1], { onUpdate: 'cascade', onDelete: 'set null', match: 'full' })
        );

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([
          ['onUpdate', 'onDelete', 'match']
        ]);
      });

      test('tells deferrable, deferred and validated changed, each its own field', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(
          constraint(7, 'u', [1], { deferrable: true, deferred: true, validated: false })
        );

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([
          ['deferrable', 'deferred', 'validated']
        ]);
      });

      test('tells a constraint made valid as a change of validated alone', () => {
        const earlier = check(7, 'c', '{A}', {
          validated: false,
          definition: 'CHECK ((a > 0)) NOT VALID'
        });
        const later = check(7, 'c', '{A}');

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['validated']
          }
        ]);
      });

      test('tells a foreign key turned NOT ENFORCED as a change of enforced alone, not of validated too', () => {
        const earlier = foreignKey(7, 'fk', [1]);
        const later = { ...foreignKey(7, 'fk', [1]), enforced: false, validated: false };

        expect(
          fieldsOf(diffSnapshots(withConstraints(earlier), withConstraints(later), same))
        ).toEqual([['enforced']]);
      });

      test('tells a foreign key enforced again as a change of enforced alone, not of validated too', () => {
        const earlier = { ...foreignKey(7, 'fk', [1]), enforced: false, validated: false };
        const later = foreignKey(7, 'fk', [1]);

        expect(
          fieldsOf(diffSnapshots(withConstraints(earlier), withConstraints(later), same))
        ).toEqual([['enforced']]);
      });

      test('tells a NOT VALID constraint turned NOT ENFORCED as a change of enforced alone', () => {
        const earlier = check(7, 'c', '{A}', { validated: false });
        const later = check(7, 'c', '{A}', { enforced: false, validated: false });

        expect(
          fieldsOf(diffSnapshots(withConstraints(earlier), withConstraints(later), same))
        ).toEqual([['enforced']]);
      });

      test('tells a NOT ENFORCED constraint made enforced and NOT VALID as a change of enforced alone', () => {
        const earlier = check(7, 'c', '{A}', { enforced: false, validated: false });
        const later = check(7, 'c', '{A}', { validated: false });

        expect(
          fieldsOf(diffSnapshots(withConstraints(earlier), withConstraints(later), same))
        ).toEqual([['enforced']]);
      });

      test('tells a check made again NOT ENFORCED as a change of enforced, not as the same rule', () => {
        const earlier = check(7, 'c', '{A}');
        const later = check(8, 'c', '{A}', { enforced: false, validated: false });

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['enforced']
          }
        ]);
      });

      test('tells a NOT VALID check made again NOT ENFORCED as a change of enforced, not the same rule', () => {
        const earlier = check(7, 'c', '{A}', { validated: false });
        const later = check(8, 'c', '{A}', { enforced: false, validated: false });

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['enforced']
          }
        ]);
      });

      test('tells a NOT VALID foreign key made again NOT ENFORCED as a change of enforced', () => {
        const earlier = { ...foreignKey(7, 'fk', [1]), validated: false };
        const later = { ...foreignKey(8, 'fk', [1]), enforced: false, validated: false };

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['enforced']
          }
        ]);
      });

      test('tells a constraint dropped and added under its name with other flags as one change', () => {
        const dropped = constraint(7, 'u', [1]);
        const added = constraint(8, 'u', [1], { deferrable: true });

        expect(diffSnapshots(withConstraints(dropped), withConstraints(added), same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: dropped,
            after: added,
            fields: ['deferrable']
          }
        ]);
      });

      test('gives a rename and then the change of the same constraint', () => {
        const before = withConstraints(constraint(7, 'old', [1]));
        const after = withConstraints(constraint(7, 'new', [1], { deferrable: true }));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'constraint-renamed', table: users, oid: 7, before: 'old', after: 'new' },
          {
            type: 'constraint-changed',
            table: users,
            before: constraint(7, 'old', [1]),
            after: constraint(7, 'new', [1], { deferrable: true }),
            fields: ['deferrable']
          }
        ]);
      });

      test('lists no constraint of a table added or removed', () => {
        const withOne = withConstraints(constraint(7, 'u', [1]));

        expect([
          diffSnapshots(snapshot(), withOne, same).map((c) => c.type),
          diffSnapshots(withOne, snapshot(), same).map((c) => c.type)
        ]).toEqual([['table-added'], ['table-removed']]);
      });

      // The kept constraint sorts by its later name, the removed one by the name it had
      test('orders constraints after the columns, by name in byte order', () => {
        const before = snapshot(
          table(1, 'users', [column(1, 'id')], {
            constraints: [constraint(1, 'a_gone', [1]), constraint(2, 'z_old', [1])]
          })
        );
        const after = snapshot(
          table(1, 'users', [column(1, 'id'), column(2, 'x')], {
            constraints: [constraint(2, 'M_new', [1]), constraint(3, 'b_added', [2])]
          })
        );

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'column-added',
          'constraint-renamed',
          'constraint-removed',
          'constraint-added'
        ]);
      });
    });

    describe('indexes', () => {
      test('gives no change for identical indexes', () => {
        const one = withIndexes(index(7, 'i', [1]));

        expect(diffSnapshots(one, one, same)).toEqual([]);
      });

      test('adds and removes an index', () => {
        const added = index(7, 'i', [1]);

        expect([
          diffSnapshots(withIndexes(), withIndexes(added), same),
          diffSnapshots(withIndexes(added), withIndexes(), same)
        ]).toEqual([
          [{ type: 'index-added', table: users, index: added }],
          [{ type: 'index-removed', table: users, index: added }]
        ]);
      });

      test('tells an index kept under another name by its oid as a rename alone', () => {
        const before = withIndexes(index(7, 'old', [1]));
        const after = withIndexes(index(7, 'new', [1]));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'index-renamed', table: users, oid: 7, before: 'old', after: 'new' }
        ]);
      });

      test('gives no change when only the printed definition differs, as a column was renamed', () => {
        const before = withIndexes(index(7, 'i', [1]));
        const after = withIndexes(
          index(7, 'i', [1], { definition: 'CREATE INDEX i ON public.users USING btree (renamed)' })
        );

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells each stored field changed, with the printed definition before and after', () => {
        const before = withIndexes(index(7, 'i', [1]));
        const changed: Partial<SnapshotIndex>[] = [
          { method: 'hash' },
          { unique: true },
          { columns: [2] },
          { includes: [2] },
          { expressionsStored: '{FUNCEXPR}' },
          { predicateStored: '{OPEXPR}' },
          { nullsNotDistinct: true },
          { options: ['fillfactor=50'] },
          { valid: false }
        ];

        const fields = changed.map((rest) =>
          indexFields(diffSnapshots(before, withIndexes(index(7, 'i', [1], rest)), same))
        );

        expect(fields).toEqual([
          [['method']],
          [['unique']],
          [['columns']],
          [['includes']],
          [['expressions']],
          [['predicate']],
          [['nullsNotDistinct']],
          [['options']],
          [['valid']]
        ]);
      });

      test('tells storage options changed, from none, to none and to others, but not when equal', () => {
        const none = withIndexes(index(7, 'i', [1]));
        const fifty = withIndexes(index(7, 'i', [1], { options: ['fillfactor=50'] }));
        const sixty = withIndexes(index(7, 'i', [1], { options: ['fillfactor=60'] }));
        const alsoFifty = withIndexes(index(7, 'i', [1], { options: ['fillfactor=50'] }));

        expect([
          indexFields(diffSnapshots(none, fifty, same)),
          indexFields(diffSnapshots(fifty, none, same)),
          indexFields(diffSnapshots(fifty, sixty, same)),
          diffSnapshots(fifty, alsoFifty, same)
        ]).toEqual([[['options']], [['options']], [['options']], []]);
      });

      test('lists every changed field in one change', () => {
        const earlier = index(7, 'i', [1]);
        const later = index(7, 'i', [2], {
          unique: true,
          valid: false,
          definition: 'CREATE UNIQUE INDEX i'
        });

        expect(diffSnapshots(withIndexes(earlier), withIndexes(later), same)).toEqual([
          {
            type: 'index-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['unique', 'columns', 'valid']
          }
        ]);
      });

      test('puts a rename before the changed fields of the same index', () => {
        const before = withIndexes(index(7, 'old', [1]));
        const after = withIndexes(index(7, 'new', [1], { method: 'gin' }));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'index-renamed', table: users, oid: 7, before: 'old', after: 'new' },
          {
            type: 'index-changed',
            table: users,
            before: index(7, 'old', [1]),
            after: index(7, 'new', [1], { method: 'gin' }),
            fields: ['method']
          }
        ]);
      });

      // ALTER COLUMN ... TYPE rebuilds the indexes on the column, giving them new oids
      test('gives no change for an index removed and added again unchanged under a new oid', () => {
        const before = withIndexes(index(7, 'i', [1]));
        const after = withIndexes(index(70, 'i', [1]));

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      // A column renamed away and another given its name makes the printed definition equal, while
      // the index now covers another column
      test.each<{
        title: string;
        was: Partial<SnapshotIndex>;
        now: Partial<SnapshotIndex>;
        fields: IndexField[];
      }>([
        { title: 'key columns', was: { columns: [1] }, now: { columns: [2] }, fields: ['columns'] },
        {
          title: 'INCLUDE columns',
          was: { includes: [2] },
          now: { includes: [3] },
          fields: ['includes']
        },
        {
          title: 'the columns an expression reads',
          was: { columns: [0], expressionsStored: storedReading([1]) },
          now: { columns: [0], expressionsStored: storedReading([2]) },
          fields: ['expressions']
        },
        {
          title: 'the columns a condition reads',
          was: { predicateStored: storedReading([1]) },
          now: { predicateStored: storedReading([2]) },
          fields: ['predicate']
        }
      ])(
        'tells an index made again under the same text with other $title as one change of it',
        ({ was, now, fields }) => {
          // The same printed text on both sides, whatever the numbers say
          const text = { definition: 'CREATE INDEX i ON public.users USING btree (email)' };
          const before = withIndexes(index(7, 'i', [1], { ...text, ...was }));
          const after = withIndexes(index(70, 'i', [1], { ...text, ...now }));

          expect(indexFields(diffSnapshots(before, after, same))).toEqual([fields]);
        }
      );

      test('gives no change for an index made again that reads the same columns with other types', () => {
        const before = withIndexes(index(7, 'i', [0], { expressionsStored: storedReading([1]) }));
        const after = withIndexes(
          index(70, 'i', [0], { expressionsStored: storedReading([1], 20) })
        );

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test.each<{ rest: Partial<SnapshotIndex>; fields: IndexField[] }>([
        {
          rest: { definition: 'CREATE INDEX i ON public.users USING btree (1 DESC)' },
          fields: ['definition']
        },
        { rest: { method: 'hash' }, fields: ['method'] },
        { rest: { unique: true }, fields: ['unique'] },
        { rest: { valid: false }, fields: ['valid'] },
        {
          rest: { columns: [2], definition: 'CREATE INDEX i ON public.users USING btree (2)' },
          fields: ['columns']
        }
      ])(
        'tells an index made again with $fields differing as one change of it',
        ({ rest, fields }) => {
          const before = withIndexes(index(7, 'i', [1]));
          const after = withIndexes(index(70, 'i', [1], rest));

          expect(indexFields(diffSnapshots(before, after, same))).toEqual([fields]);
        }
      );

      test('orders an index made again among the others by its name', () => {
        const before = withIndexes(index(1, 'm', [1]), index(2, 'z', [1]));
        const after = withIndexes(index(3, 'm', [2]), index(4, 'b', [1]));

        // b is added, m made again, z removed: that is their order by name
        expect(diffSnapshots(before, after, same).map((change) => change.type)).toEqual([
          'index-added',
          'index-changed',
          'index-removed'
        ]);
      });

      test('gives the index before and after of an index made again, with their two oids', () => {
        const removed = index(7, 'i', [1]);
        const added = index(70, 'i', [2]);

        expect(diffSnapshots(withIndexes(removed), withIndexes(added), same)).toEqual([
          {
            type: 'index-changed',
            table: users,
            before: removed,
            after: added,
            fields: ['columns']
          }
        ]);
      });

      test('drops only the pair of the same name, not another change in the table', () => {
        const before = withIndexes(index(7, 'a', [1]), index(8, 'b', [1]));
        const after = withIndexes(index(70, 'a', [1]), index(9, 'c', [1]));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'index-removed',
          'index-added'
        ]);
      });

      // ADD CONSTRAINT ... USING INDEX adopts the index under its oid: the snapshot then leaves it
      // out, and the constraint added tells the change
      test('leaves out an index removed whose oid backs a constraint added', () => {
        const before = snapshot(
          table(1, 'users', [column(1, 'id')], { indexes: [index(7, 'i', [1])] })
        );
        const after = snapshot(
          table(1, 'users', [column(1, 'id')], {
            constraints: [constraint(5, 'i_key', [1], { backingIndexOid: 7 })]
          })
        );

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual(['constraint-added']);
      });

      // The later constraint backed by the earlier index 7 may be added, renamed by its oid, or
      // the same rule made again under another name: the index is left out in each, and the
      // earlier index 8, which no later constraint backs, is told as removed
      test.each([
        { how: 'added', earlier: [], later: constraint(5, 'k', [1], { backingIndexOid: 7 }) },
        {
          how: 'renamed by its oid',
          earlier: [constraint(5, 'old', [1])],
          later: constraint(5, 'k', [1], { backingIndexOid: 7 })
        },
        {
          how: 'made again under another name',
          earlier: [constraint(4, 'old', [1])],
          later: constraint(5, 'k', [1], { backingIndexOid: 7 })
        }
      ])('leaves out an index whose oid backs a constraint $how', ({ earlier, later }) => {
        const before = snapshot(
          table(1, 'users', [column(1, 'id')], {
            constraints: [...earlier],
            indexes: [index(7, 'i', [1]), index(8, 'j', [1])]
          })
        );
        const after = snapshot(table(1, 'users', [column(1, 'id')], { constraints: [later] }));

        expect(removedIndexNames(diffSnapshots(before, after, same))).toEqual(['j']);
      });

      test('keeps an index removed whose oid backs no constraint added', () => {
        const before = snapshot(
          table(1, 'users', [column(1, 'id')], {
            indexes: [index(7, 'i', [1]), index(8, 'j', [1])]
          })
        );
        const after = snapshot(
          table(1, 'users', [column(1, 'id')], {
            constraints: [constraint(5, 'j_key', [1], { backingIndexOid: 8 })]
          })
        );

        expect(diffSnapshots(before, after, same)).toMatchObject([
          { type: 'constraint-added' },
          { type: 'index-removed', index: { name: 'i' } }
        ]);
      });

      test('lists no index of a table added or removed', () => {
        const withOne = withIndexes(index(7, 'i', [1]));

        expect([
          diffSnapshots(snapshot(), withOne, same).map((c) => c.type),
          diffSnapshots(withOne, snapshot(), same).map((c) => c.type)
        ]).toEqual([['table-added'], ['table-removed']]);
      });

      // The kept index sorts by its later name, the removed one by the name it had
      test('orders indexes after the constraints, by name in byte order', () => {
        const before = snapshot(
          table(1, 'users', [column(1, 'id')], {
            indexes: [index(1, 'a_gone', [1]), index(2, 'z_old', [1])]
          })
        );
        const after = snapshot(
          table(1, 'users', [column(1, 'id')], {
            constraints: [constraint(5, 'u', [1])],
            indexes: [index(2, 'M_new', [1]), index(3, 'b_added', [1])]
          })
        );

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'constraint-added',
          'index-renamed',
          'index-removed',
          'index-added'
        ]);
      });
    });

    describe('enum types', () => {
      test('gives no change for identical enum types', () => {
        const one = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'happy')]));

        expect(diffSnapshots(one, one, same)).toEqual([]);
      });

      test('adds and removes a type, with its labels in order', () => {
        const type = enumType(1, 'mood', [label(10, 'sad'), label(11, 'happy')]);

        expect([
          diffSnapshots(withEnums(), withEnums(type), same),
          diffSnapshots(withEnums(type), withEnums(), same)
        ]).toEqual([
          [{ type: 'enum-added', enumType: mood, labels: ['sad', 'happy'] }],
          [{ type: 'enum-removed', enumType: mood, labels: ['sad', 'happy'] }]
        ]);
      });

      test('tells a type kept under another name by its oid as a rename', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad')]));
        const after = withEnums(enumType(1, 'feeling', [label(10, 'sad')]));

        expect(diffSnapshots(before, after, same)).toEqual([
          {
            type: 'enum-renamed',
            before: mood,
            after: { namespace: 'public', name: 'feeling' }
          }
        ]);
      });

      test('tells a type kept in another schema as a move, a new name with it', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad')]));
        const after = withEnums(enumType(1, 'feeling', [label(10, 'sad')], { namespace: 'other' }));

        expect(diffSnapshots(before, after, same)).toEqual([
          {
            type: 'enum-moved',
            before: mood,
            after: { namespace: 'other', name: 'feeling' }
          }
        ]);
      });

      test('tells a type dropped and made again with the same labels as nothing', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad')]));
        const after = withEnums(enumType(2, 'mood', [label(20, 'sad')]));

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells a type made again with a label gone as that label removed alone', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')]));
        const after = withEnums(enumType(2, 'mood', [label(20, 'sad')]));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'enum-label-removed', enumType: mood, label: 'ok', index: 1 }
        ]);
      });

      // A snapshot of a table `users` with one column `c` of the type `public.mood`, with the enum
      // types given and the column's fields as the test sets them
      function withMoodColumn(enums: SnapshotEnum[], rest: Partial<SnapshotColumn>): Snapshot {
        const columns = [column(1, 'c', { type: 'public.mood', ...rest })];
        const tables = [table(1, 'users', columns)];
        return { tables, enums, leftOut: [], schemas: [], references: [], ...nothingRead(tables) };
      }

      test('tells a kept table whose column follows a type made again as nothing', () => {
        const before = withMoodColumn([enumType(1, 'mood', [label(10, 'sad')])], { typeOid: 1 });
        const after = withMoodColumn([enumType(2, 'mood', [label(20, 'sad')])], { typeOid: 2 });

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells an array column following a type made again as nothing', () => {
        const before = withMoodColumn([enumType(1, 'mood', [label(10, 'sad')])], {
          type: 'public.mood[]',
          typeOid: 1001
        });
        const after = withMoodColumn([enumType(2, 'mood', [label(20, 'sad')])], {
          type: 'public.mood[]',
          typeOid: 1002
        });

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells a type made again with a label gone as that label alone, the column no change', () => {
        const before = withMoodColumn([enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')])], {
          typeOid: 1
        });
        const after = withMoodColumn([enumType(2, 'mood', [label(20, 'sad')])], { typeOid: 2 });

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'enum-label-removed', enumType: mood, label: 'ok', index: 1 }
        ]);
      });

      test('tells a column moved to another type than the one made again as changed', () => {
        const before = withMoodColumn([enumType(1, 'mood', [label(10, 'sad')])], { typeOid: 1 });
        const after = withMoodColumn([enumType(2, 'mood', [label(20, 'sad')])], { typeOid: 7 });

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual(['column-changed']);
      });

      test('tells a type renamed away while a new one takes its name as a rename and an addition', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad')]));
        const after = withEnums(
          enumType(1, 'feeling', [label(10, 'sad')]),
          enumType(2, 'mood', [label(20, 'sad')])
        );

        expect(
          diffSnapshots(before, after, same)
            .map((c) => c.type)
            .sort()
        ).toEqual(['enum-added', 'enum-renamed']);
      });

      test('tells a type under a name another type had as a removal and an addition', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad')]));
        const after = withEnums(enumType(2, 'feeling', [label(20, 'sad')]));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'enum-added',
          'enum-removed'
        ]);
      });

      test('tells a label added, with its place and the label before it', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'happy')]));
        const after = withEnums(
          enumType(1, 'mood', [
            label(12, 'down'),
            label(10, 'sad'),
            label(13, 'ok'),
            label(11, 'happy')
          ])
        );

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'enum-label-added', enumType: mood, label: 'down', index: 0, precededBy: null },
          { type: 'enum-label-added', enumType: mood, label: 'ok', index: 2, precededBy: 'sad' }
        ]);
      });

      test('tells a label kept under other text by its oid as a rename, and no reorder', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')]));
        const after = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'fine')]));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'enum-label-renamed', enumType: mood, oid: 11, before: 'ok', after: 'fine' }
        ]);
      });

      test('tells a label removed, with the place it had, and no reorder', () => {
        const before = withEnums(
          enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok'), label(12, 'happy')])
        );
        const after = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(12, 'happy')]));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'enum-label-removed', enumType: mood, label: 'ok', index: 1 }
        ]);
      });

      test('tells kept labels in another order as one reorder, naming them as each side has them', () => {
        const before = withEnums(
          enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok'), label(12, 'happy')])
        );
        const after = withEnums(
          enumType(1, 'mood', [label(12, 'happy'), label(10, 'sad'), label(11, 'fine')])
        );

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'enum-label-renamed', enumType: mood, oid: 11, before: 'ok', after: 'fine' },
          {
            type: 'enum-labels-reordered',
            enumType: mood,
            labels: { before: ['sad', 'ok', 'happy'], after: ['happy', 'sad', 'fine'] }
          }
        ]);
      });

      test('orders a type’s changes: its name, labels renamed, added, removed, then reordered', () => {
        const before = withEnums(
          enumType(1, 'mood', [label(10, 'a'), label(11, 'b'), label(12, 'c'), label(13, 'd')])
        );
        const after = withEnums(
          enumType(1, 'feeling', [label(12, 'c'), label(10, 'a'), label(14, 'e'), label(13, 'D')])
        );

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'enum-renamed',
          'enum-label-renamed',
          'enum-label-added',
          'enum-label-removed',
          'enum-labels-reordered'
        ]);
      });

      test('lists no label of a type added or removed', () => {
        const type = enumType(1, 'mood', [label(10, 'sad')]);

        expect([
          diffSnapshots(withEnums(), withEnums(type), same).map((c) => c.type),
          diffSnapshots(withEnums(type), withEnums(), same).map((c) => c.type)
        ]).toEqual([['enum-added'], ['enum-removed']]);
      });

      test('orders types by schema and name in byte order, a removed one first on a tie', () => {
        // The type 1 named b is removed, and the type 2 is renamed to b: not one made again, as the
        // oid of the type 2 is kept
        const before = withEnums(enumType(1, 'b', []), enumType(2, 'c', []), enumType(6, 'z', []));
        const after = withEnums(
          enumType(2, 'b', []),
          enumType(4, 'B', []),
          enumType(5, 'a', [], { namespace: 'other' })
        );

        expect(enumMoves(diffSnapshots(before, after, same))).toEqual([
          ['enum-added', 'other', 'a'],
          ['enum-added', 'public', 'B'],
          ['enum-removed', 'public', 'b'],
          ['enum-renamed'],
          ['enum-removed', 'public', 'z']
        ]);
      });

      test('puts the enum types’ changes before the tables’', () => {
        const before = snapshot();
        const after: Snapshot = {
          tables: [table(1, 'users', [column(1, 'id')])],
          enums: [enumType(2, 'mood', [label(10, 'sad')])],
          leftOut: [],
          schemas: [],
          references: [],
          ...nothingRead()
        };

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'enum-added',
          'table-added'
        ]);
      });
    });
  });

  describe('across two databases', () => {
    const apart = { sameDatabase: false };

    test('matches tables by schema and name, whatever their oids', () => {
      const before = snapshot(table(10, 'users', [column(1, 'id')]));
      const after = snapshot(table(99, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    test('gives a table under another name as a removal and an addition, never a rename', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'people', [column(1, 'id')]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        { type: 'table-added', table: { namespace: 'public', name: 'people' }, tableKind: 'table' },
        { type: 'table-removed', table: users, tableKind: 'table' }
      ]);
    });

    test('gives a table in another schema as a removal and an addition, never a move', () => {
      const before = snapshot(table(1, 'users', []));
      const after = snapshot(table(1, 'users', [], { namespace: 'audit' }));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'table-added',
          table: { namespace: 'audit', name: 'users' },
          tableKind: 'table'
        },
        { type: 'table-removed', table: users, tableKind: 'table' }
      ]);
    });

    test('puts a table’s kind change before its columns', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(
        table(2, 'users', [column(1, 'id', { type: 'bigint' })], { kind: 'partitioned' })
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'table-kind-changed',
          table: users,
          tableKind: { before: 'table', after: 'partitioned' }
        },
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { type: { before: 'integer', after: 'bigint' } },
          differences: [{ part: 'type', kind: 'type', before: 'integer', after: 'bigint' }],
          notNull: false
        }
      ]);
    });

    test('tells a table that is plain in one database and partitioned in the other', () => {
      const before = snapshot(table(1, 'users', []));
      const after = snapshot(table(2, 'users', [], { kind: 'partitioned' }));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'table-kind-changed',
          table: users,
          tableKind: { before: 'table', after: 'partitioned' }
        }
      ]);
    });

    describe('the key of a partitioned table', () => {
      test('tells a table split by another key as one change, naming both keys as they are printed', () => {
        const before = eventsBy('RANGE (created_at)', keyOf('range', [1]));
        const after = eventsBy('LIST (region)', keyOf('list', [2]));

        expect(diffSnapshots(before, after, apart)).toEqual([
          {
            type: 'partition-key-changed',
            table: EVENTS,
            partitionKey: { before: 'RANGE (created_at)', after: 'LIST (region)' },
            differences: [
              { part: 'key', kind: 'shape', before: 'RANGE (created_at)', after: 'LIST (region)' }
            ]
          }
        ]);
      });

      test('tells a table split by the same column in another way as one change', () => {
        const before = eventsBy('RANGE (region)', keyOf('range', [2]));
        const after = eventsBy('LIST (region)', keyOf('list', [2]));

        expect(diffSnapshots(before, after, apart).map((change) => change.type)).toEqual([
          'partition-key-changed'
        ]);
      });

      test('tells nothing for the same key over the same column under another number', () => {
        const before = eventsBy('RANGE (region)', keyOf('range', [2]));
        const after = eventsBy('RANGE (region)', keyOf('range', [3]), [
          column(1, 'created_at'),
          column(3, 'region')
        ]);

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('puts the change of the key before the changes of the table’s columns', () => {
        const before = eventsBy('RANGE (created_at)', keyOf('range', [1]));
        const after = eventsBy('RANGE (region)', keyOf('range', [2]), [
          ...EVENTS_COLUMNS,
          column(3, 'extra')
        ]);

        expect(diffSnapshots(before, after, apart).map((change) => change.type)).toEqual([
          'partition-key-changed',
          'column-added'
        ]);
      });

      test('tells a table plain on one side and partitioned on the other as its kind alone', () => {
        const plain = snapshot(table(1, 'events', EVENTS_COLUMNS));
        const split = eventsBy('RANGE (created_at)', keyOf('range', [1]));

        expect(diffSnapshots(plain, split, apart).map((change) => change.type)).toEqual([
          'table-kind-changed'
        ]);
        expect(diffSnapshots(split, plain, apart).map((change) => change.type)).toEqual([
          'table-kind-changed'
        ]);
      });

      describe('its partitions', () => {
        // The table `public.part`, the one partition of `events` these tests make
        const PART = { namespace: 'public', name: 'part' };

        // `events` as `eventsBy` makes it, with `part` beside it, a partition of `events` (or a
        // plain table for `null`) whose stored bound is the tree of the text given
        const withPart = (
          printed: string,
          key: StoredPartitionKey,
          partitionOf: ReturnType<typeof parent> | null,
          boundTree = BOUND
        ): Snapshot => {
          const partition = part(partitionOf);
          return snapshot(
            ...eventsBy(printed, key).tables,
            partitionOf === null
              ? partition
              : {
                  ...partition,
                  trees: {
                    ...partition.trees,
                    partition: { bound: treeOfText(boundTree), key: null }
                  }
                }
          );
        };

        test('tells a partition attached to a table whose key differs', () => {
          const before = withPart('RANGE (created_at)', keyOf('range', [1]), null);
          const after = withPart('LIST (region)', keyOf('list', [2]), parent(1, 'events'));

          expect(diffSnapshots(before, after, apart)).toEqual([
            {
              type: 'partition-key-changed',
              table: EVENTS,
              partitionKey: { before: 'RANGE (created_at)', after: 'LIST (region)' },
              differences: [
                { part: 'key', kind: 'shape', before: 'RANGE (created_at)', after: 'LIST (region)' }
              ]
            },
            { type: 'partition-attached', table: PART, parent: EVENTS, bound: BOUND }
          ]);
        });

        test('tells a partition detached from a table whose key differs', () => {
          const before = withPart('RANGE (created_at)', keyOf('range', [1]), parent(1, 'events'));
          const after = withPart('LIST (region)', keyOf('list', [2]), null);

          expect(diffSnapshots(before, after, apart)).toEqual([
            {
              type: 'partition-key-changed',
              table: EVENTS,
              partitionKey: { before: 'RANGE (created_at)', after: 'LIST (region)' },
              differences: [
                { part: 'key', kind: 'shape', before: 'RANGE (created_at)', after: 'LIST (region)' }
              ]
            },
            { type: 'partition-detached', table: PART, parent: EVENTS }
          ]);
        });

        test('tells a partition of a table whose key is the same by its bound’s tree, so bounds printed alike can differ', () => {
          const key = keyOf('range', [1]);
          const before = withPart('RANGE (created_at)', key, parent(1, 'events'), 'a tree');
          const after = withPart('RANGE (created_at)', key, parent(1, 'events'), 'another tree');

          expect(diffSnapshots(before, after, apart)).toEqual([
            {
              type: 'partition-bound-changed',
              table: PART,
              parent: EVENTS,
              bound: { before: BOUND, after: BOUND },
              // Bounds that print alike differ in their trees: the part says both on its own
              differences: [{ part: 'bound', kind: 'shape', before: BOUND, after: BOUND }]
            }
          ]);
        });
      });
    });

    test('matches columns by name, whatever their attnums', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), column(7, 'email')]));

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    test('gives a column under another name as an addition and a removal, never a rename', () => {
      const before = snapshot(table(1, 'users', [column(1, 'mail')]));
      const after = snapshot(table(1, 'users', [column(1, 'email')]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        { type: 'column-added', table: users, column: column(1, 'email') },
        { type: 'column-removed', table: users, column: column(1, 'mail') }
      ]);
    });

    test('puts a column removed before one added at the same attnum, by name', () => {
      const before = snapshot(table(1, 'users', [column(1, 'email')]));
      const after = snapshot(table(1, 'users', [column(1, 'mail')]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        { type: 'column-removed', table: users, column: column(1, 'email') },
        { type: 'column-added', table: users, column: column(1, 'mail') }
      ]);
    });

    test('tells a column of another type', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'users', [column(3, 'id', { type: 'bigint' })]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { type: { before: 'integer', after: 'bigint' } },
          differences: [{ part: 'type', kind: 'type', before: 'integer', after: 'bigint' }],
          notNull: false
        }
      ]);
    });

    // The type of a column across two databases is its identity and its modifier, never the id and
    // never the printed text; each database's names are read from the real ones in
    // `compare.integration.spec.ts`
    describe('a type', () => {
      // The table `users` with one column, `c`, of the type given, named as given by the snapshot
      function typed(type: string, typeModifier = -1): Snapshot {
        return snapshot(table(1, 'users', [column(1, 'c', { type, typeModifier })]));
      }

      test('tells no change for the same type under another id in each database', () => {
        const before = snapshot(table(1, 'users', [column(1, 'c', { type: 'text', typeOid: 25 })]));
        const after = snapshot(table(1, 'users', [column(1, 'c', { type: 'text', typeOid: 77 })]));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('tells another type as changed, in the words each database prints it', () => {
        expect(diffSnapshots(typed('text'), typed('bigint'), apart)).toEqual([
          {
            type: 'column-changed',
            table: users,
            column: { name: 'c' },
            fields: { type: { before: 'text', after: 'bigint' } },
            differences: [{ part: 'type', kind: 'type', before: 'text', after: 'bigint' }],
            notNull: false
          }
        ]);
      });

      test('tells another modifier of the type as changed', () => {
        const changes = diffSnapshots(
          typed('numeric(10,2)', 655366),
          typed('numeric(10,3)', 655367),
          apart
        );

        expect(changes.map((change) => change.type)).toEqual(['column-changed']);
      });
    });

    describe('a default and a generated expression, across two databases', () => {
      // The table `users` with one column, `c`, holding the field given (a default, or a
      // generation expression) as printed; its stored tree is the printed text as one token, so
      // two columns hold the same tree where they print the same text (`treeOfText`)
      function withField(field: 'default' | 'generated', printed: string | null): Snapshot {
        return snapshot(table(1, 'users', [column(1, 'c', { [field]: printed })]));
      }

      // The same table, with the tree of the field given one the CLI could not read
      function withUnreadField(field: 'default' | 'generated', printed: string): Snapshot {
        const held = withField(field, printed);
        const [only] = held.tables;
        if (only === undefined) throw new Error('the snapshot holds no table');
        const unread = { problem: 'a node the table lacks' };
        const trees =
          field === 'default'
            ? { name: 'c', default: unread, generated: null }
            : { name: 'c', default: null, generated: unread };
        return snapshot({ ...only, trees: { ...only.trees, columns: [trees] } });
      }

      // The change of `c`'s default, as printed by each database
      function defaultChanged(before: string, after: string | null): Change[] {
        return [
          {
            type: 'column-changed',
            table: users,
            column: { name: 'c' },
            fields: { default: { before, after } },
            differences: [{ part: 'default', kind: 'shape', before, after: after ?? 'none' }]
          }
        ];
      }

      // The change of `c`'s generation expression, as printed by each database; a column left
      // with none is no longer generated, which is a change of its kind too
      function generatedChanged(before: string, after: string | null): Change[] {
        const stored: GeneratedKind = 'stored';
        const kind = after === null ? { generatedKind: { before: stored, after: null } } : {};
        const generation =
          after === null ? {} : { generation: { kind: stored, expression: after, notNull: false } };
        return [
          {
            type: 'column-changed',
            table: users,
            column: { name: 'c' },
            fields: { generated: { before, after }, ...kind },
            differences: [{ part: 'generated', kind: 'shape', before, after: after ?? 'none' }],
            ...generation
          }
        ];
      }

      // The two fields, each with the change a person is shown
      const fields = [
        ['default', defaultChanged],
        ['generated', generatedChanged]
      ] as const;

      describe.each(fields)('the %s', (field, changed) => {
        test('tells no change for the same tree', () => {
          const before = withField(field, 'norm(name)');
          const after = withField(field, 'norm(name)');

          expect(diffSnapshots(before, after, apart)).toEqual([]);
        });

        test('tells another tree as changed, by the text each database prints', () => {
          const before = withField(field, 'norm(name)');
          const after = withField(field, 'lower(name)');

          expect(diffSnapshots(before, after, apart)).toEqual(changed('norm(name)', 'lower(name)'));
        });

        test('tells one expression against none, without reading the one', () => {
          // The one tree could not be read, which only a side that is compared would show
          const unreadable = withUnreadField(field, 'norm(name)');
          const after = withField(field, null);

          expect(diffSnapshots(unreadable, after, apart)).toEqual(changed('norm(name)', null));
        });
      });

      test('tells a nextval default on another sequence as changed, by the sequence’s name', () => {
        const before = withField('default', "nextval('old_users_id_seq'::regclass)");
        const after = withField('default', "nextval('users_id_seq'::regclass)");

        expect(diffSnapshots(before, after, apart)).toEqual(
          defaultChanged(
            "nextval('old_users_id_seq'::regclass)",
            "nextval('users_id_seq'::regclass)"
          )
        );
      });
    });

    test('compares each stored field by what it names, whatever the oids', () => {
      // The ids of the type and the collation differ, as two databases' ids do, while each names
      // the same object, and the stored text is the same
      const printed = {
        type: 'public.mood',
        default: "nextval('s'::regclass)",
        generated: null,
        collation: '"C"'
      };
      const before = snapshot(table(1, 'users', [column(1, 'id', printed)]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { ...printed, typeOid: 1, collationOid: 3 })])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    test('tells a collation by the object it names', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: '"C"' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { collation: '"POSIX"' })]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { collation: { before: '"C"', after: '"POSIX"' } },
          differences: [{ part: 'collation', kind: 'collation', before: '"C"', after: '"POSIX"' }]
        }
      ]);
    });

    test('tells no collation where both columns follow their types’ own', () => {
      // `ltree` has no collation (the id 0) and `text` the default one (100): neither column names
      // one of its own, so the type's line says it all, and no collation is told or even read
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { type: 'public.ltree', collationOid: 0 })])
      );
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { type: 'text', collationOid: 100 })])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { type: { before: 'public.ltree', after: 'text' } },
          differences: [{ part: 'type', kind: 'type', before: 'public.ltree', after: 'text' }],
          notNull: false
        }
      ]);
    });

    test('tells a collation the column names on one side only', () => {
      // `text COLLATE "C"` against `text`, which follows its type's collation
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: '"C"' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { collationOid: 0 })]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { collation: { before: '"C"', after: null } },
          differences: [{ part: 'collation', kind: 'collation', before: '"C"', after: 'default' }]
        }
      ]);
    });

    test('tells the collation two columns of one type follow, said as the type’s', () => {
      // A domain `d` over `text COLLATE "C"` against one over `text`: each column stores its
      // type's collation, so none is printed, and the types' own collations are what differ
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { type: 'public.d', collationOid: 100 })])
      );
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { type: 'public.d', collationOid: 950 })])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: { collation: { before: null, after: null } },
          differences: [
            {
              part: 'collation',
              kind: 'collation',
              before: "default (its type's)",
              after: `"C" (its type's)`
            }
          ]
        }
      ]);
    });

    test('tells no collation of two columns of one type that follow the same one', () => {
      const made = () =>
        snapshot(table(1, 'users', [column(1, 'id', { type: 'public.d', collationOid: 950 })]));

      expect(diffSnapshots(made(), made(), apart)).toEqual([]);
    });

    test.each([['1'], ["(nextval('users_id_seq'::regclass) + 1)"], [null]])(
      'tells a nextval default against %p',
      (other) => {
        const nextval = "nextval('users_id_seq'::regclass)";
        const before = snapshot(table(1, 'users', [column(1, 'id', { default: nextval })]));
        const after = snapshot(table(1, 'users', [column(1, 'id', { default: other })]));

        expect(diffSnapshots(before, after, apart)).toEqual([
          {
            type: 'column-changed',
            table: users,
            column: { name: 'id' },
            fields: { default: { before: nextval, after: other } },
            differences: [
              { part: 'default', kind: 'shape', before: nextval, after: other ?? 'none' }
            ]
          }
        ]);
      }
    );

    test('tells a changed default, expression and collation, each told by the text printed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', { default: '2', generated: '(a * 2)', collation: '"C"' })
        ])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            default: { before: '1', after: '2' },
            generated: { before: null, after: '(a * 2)' },
            generatedKind: { before: null, after: 'stored' },
            collation: { before: null, after: '"C"' }
          },
          // In the order of the fields: the default, the expression, the collation
          differences: [
            { part: 'default', kind: 'shape', before: '1', after: '2' },
            { part: 'generated', kind: 'shape', before: 'none', after: '(a * 2)' },
            { part: 'collation', kind: 'collation', before: 'default', after: '"C"' }
          ],
          generation: { kind: 'stored', expression: '(a * 2)', notNull: false }
        }
      ]);
    });

    test('tells a generation kind and a NOT NULL validity changed across two databases', () => {
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 2)', notNull: true })])
      );
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            generated: '(a * 2)',
            generatedKind: 'virtual',
            notNull: true,
            notNullValidated: false
          })
        ])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: { name: 'id' },
          fields: {
            notNullValidated: { before: true, after: false },
            generatedKind: { before: 'stored', after: 'virtual' }
          },
          generation: { kind: 'virtual', expression: '(a * 2)', notNull: true }
        }
      ]);
    });

    test('tells two columns swapped by name as unchanged', () => {
      const before = snapshot(table(1, 'users', [column(1, 'a'), column(2, 'b')]));
      const after = snapshot(table(1, 'users', [column(1, 'b'), column(2, 'a')]));

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    describe('constraints', () => {
      test('adds and removes constraints by name, whatever their oids', () => {
        const kept = constraint(7, 'kept', [1]);
        const gone = constraint(8, 'gone', [1]);
        const added = constraint(9, 'added', [1]);

        expect(
          diffSnapshots(
            withConstraints(gone, kept),
            withConstraints(added, constraint(70, 'kept', [1])),
            apart
          )
        ).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: gone }
        ]);
      });

      test('tells a constraint under another name as a removal and an addition', () => {
        const before = withConstraints(constraint(7, 'old', [1]));
        const after = withConstraints(constraint(7, 'new', [1]));

        expect(diffSnapshots(before, after, apart).map((c) => c.type)).toEqual([
          'constraint-added',
          'constraint-removed'
        ]);
      });

      test('keeps a removal and an addition of one rule under two names, with two oids', () => {
        const removed = constraint(7, 'old', [1]);
        const added = constraint(8, 'new', [1]);

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), apart)).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      // The table `users` with the columns `id` and `x`, the second numbered as the test says, and
      // the constraints given
      const overTwo = (second: number, ...constraints: SnapshotConstraint[]) =>
        snapshot(table(1, 'users', [column(1, 'id'), column(second, 'x')], { constraints }));

      test('tells a constraint over other columns, carrying both printed definitions', () => {
        const earlier = constraint(7, 'u', [1]);
        const later = constraint(7, 'u', [2], { definition: 'UNIQUE (x)' });

        expect(diffSnapshots(overTwo(2, earlier), overTwo(2, later), apart)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['definition'],
            // The columns a key covers are no leaf: the key is told by its whole definition
            differences: [
              { part: 'constraint', kind: 'shape', before: 'UNIQUE (1)', after: 'UNIQUE (x)' }
            ]
          }
        ]);
      });

      test('tells no change for a constraint over the same columns under other numbers', () => {
        const earlier = constraint(7, 'u', [1, 2]);
        const later = constraint(70, 'u', [1, 5]);

        expect(diffSnapshots(overTwo(2, earlier), overTwo(5, later), apart)).toEqual([]);
      });

      test('tells a key over the same columns in another order, and a check over them as the same', () => {
        const key = constraint(7, 'u', [1, 2]);
        const keyFlipped = constraint(7, 'u', [2, 1]);
        const checkOver = (columns: number[]) => check(8, 'c', '{A}', { columns });

        expect([
          fieldsOf(diffSnapshots(overTwo(2, key), overTwo(2, keyFlipped), apart)),
          diffSnapshots(overTwo(2, checkOver([1, 2])), overTwo(2, checkOver([2, 1])), apart)
        ]).toEqual([[['definition']], []]);
      });

      test('tells deferrable, deferred and validated changed, and the rule the same', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(
          constraint(7, 'u', [1], {
            definition: 'UNIQUE (1) DEFERRABLE INITIALLY DEFERRED NOT VALID',
            deferrable: true,
            deferred: true,
            validated: false
          })
        );

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([
          ['deferrable', 'deferred', 'validated']
        ]);
      });

      test('tells a check turned NOT ENFORCED as a change of enforced alone', () => {
        const before = withConstraints(check(7, 'c', '{A}'));
        const after = withConstraints(
          check(7, 'c', '{A}', {
            definition: 'CHECK ((a > 0)) NOT ENFORCED',
            enforced: false,
            validated: false
          })
        );

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([['enforced']]);
      });

      test('ignores the oid and the stored form’s own numbers, which differ between two databases', () => {
        const before = withConstraints(check(7, 'c', '{A}'));
        const after = withConstraints(check(70, 'c', '{A}'));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('tells a check whose stored expression differs', () => {
        const before = withConstraints(check(7, 'c', '{A}'));
        const after = withConstraints(check(70, 'c', '{B}'));

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([['definition']]);
      });

      // A foreign key's table oid and columns differ between two databases by construction
      test('tells no change for a foreign key to the same table and columns under other numbers', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(foreignKey(70, 'fk', [1], { tableOid: 99, columns: [5] }));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('tells a foreign key to a table of another schema, whatever the oid', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(foreignKey(7, 'fk', [1], { namespace: 'audit' }));

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([['definition']]);
      });

      test('tells a foreign key’s action changed', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(
          foreignKey(70, 'fk', [1], { tableOid: 99, columns: [5], onDelete: 'cascade' })
        );

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([['definition']]);
      });

      test('tells a foreign key to other columns of its table', () => {
        const columns = [column(1, 'id')];
        const pointingAt = (names: string[]) => {
          const key = foreignKey(7, 'fk', [1]);
          const trees = treesOfConstraints([key]).map((entry) => ({
            ...entry,
            referencedColumns: names
          }));
          return snapshot(
            table(1, 'users', columns, {
              constraints: [key],
              trees: { ...treesOfColumns(columns), constraints: trees }
            })
          );
        };

        expect(fieldsOf(diffSnapshots(pointingAt(['id']), pointingAt(['code']), apart))).toEqual([
          ['definition']
        ]);
      });

      // The table `users` holding the constraint given, whose trees are its plain ones with the
      // fields of `set` and, for a key, those of `backing` in its backing index
      const withTrees = (
        key: SnapshotConstraint,
        set: Partial<ConstraintTrees>,
        backing: Partial<BackingIndexTrees> = {}
      ) => {
        const trees = treesOfConstraints([key]).map((entry) => ({
          ...entry,
          ...set,
          backing: entry.backing === null ? null : { ...PLAIN_BACKING, ...backing }
        }));
        const columns = [column(1, 'id')];
        return snapshot(
          table(1, 'users', columns, {
            constraints: [key],
            trees: { ...treesOfColumns(columns), constraints: trees }
          })
        );
      };

      test('tells a key over a period against a plain one', () => {
        const key = foreignKey(7, 'fk', [1]);

        expect(
          fieldsOf(
            diffSnapshots(
              withTrees(key, { period: true }),
              withTrees(key, { period: false }),
              apart
            )
          )
        ).toEqual([['definition']]);
      });

      test('tells no change for a key over a period in each database', () => {
        const key = foreignKey(7, 'fk', [1]);

        expect(
          diffSnapshots(withTrees(key, { period: true }), withTrees(key, { period: true }), apart)
        ).toEqual([]);
      });

      test('tells no change for the index behind a key alike but for its printed keys', () => {
        const key = constraint(7, 'k', [1]);
        const printedAs = (printed: PrintedKeys) => withTrees(key, {}, { printed });

        expect(
          diffSnapshots(printedAs(PRINTED_LOWER), printedAs(PRINTED_OTHERWISE), apart)
        ).toEqual([]);
      });

      test('tells no change for a check and a foreign key alike but for what they print and refer to', () => {
        // The same check printed with another function and another reference, and the same key
        // with another equality: what a path, or an object of another schema, would print
        const printedAs = (printed: PrintedConstraint) => ({ printed });
        const checked = check(7, 'ck', '{A}');
        const foreign = foreignKey(8, 'fk', [1]);
        const was = printedAs({
          check: 'price > 0::numeric',
          equality: [
            {
              referenced: 'bigint',
              referencing: 'integer',
              operator: { schema: 'pg_catalog', name: '=' }
            }
          ],
          references: PRINTED_LOWER.references
        });
        const is = printedAs({
          check: 'ext.positive(price)',
          equality: [
            { referenced: 'text', referencing: 'text', operator: { schema: 'ext', name: '=' } }
          ],
          references: PRINTED_OTHERWISE.references
        });

        expect([
          diffSnapshots(withTrees(checked, was), withTrees(checked, is), apart),
          diffSnapshots(withTrees(foreign, was), withTrees(foreign, is), apart)
        ]).toEqual([[], []]);
      });

      test('tells the storage options of the index behind a key', () => {
        const key = constraint(7, 'k', [1]);
        const options = (list: string[] | null) => withTrees(key, {}, { options: list });

        expect(fieldsOf(diffSnapshots(options(['fillfactor=70']), options(null), apart))).toEqual([
          ['definition']
        ]);
        expect(
          fieldsOf(diffSnapshots(options(['fillfactor=70']), options(['fillfactor=80']), apart))
        ).toEqual([['definition']]);
        expect(
          diffSnapshots(options(['fillfactor=70']), options(['fillfactor=70']), apart)
        ).toEqual([]);
      });

      // Matched by name, a pair of the same name is never a removal and an addition, whatever the
      // kind
      test('tells a kind changed under one name across two databases', () => {
        const unique = constraint(7, 'k', [1]);
        const primary = constraint(8, 'k', [1], {
          kind: 'primary-key',
          definition: 'PRIMARY KEY (1)'
        });

        expect(
          fieldsOf(diffSnapshots(withConstraints(unique), withConstraints(primary), apart))
        ).toEqual([['definition']]);
      });

      // The oid of the table a key points at means nothing across two databases: the same schema
      // and name is the same table
      test('ignores the oid of the table a foreign key points at, which differs between two databases', () => {
        const pointingAt = foreignKey(7, 'fk', [1]);
        const pointingElsewhere = foreignKey(8, 'fk', [1], { tableOid: 51 });

        expect(
          diffSnapshots(withConstraints(pointingAt), withConstraints(pointingElsewhere), apart)
        ).toEqual([]);
      });

      // Oids mean nothing across two databases: one name and one rule is no made-again change
      test('gives no change for a constraint of one name and rule with another oid', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(constraint(8, 'u', [1]));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      describe('a state told once, not also as a change of the rule', () => {
        // A key's printed definition with the state words PostgreSQL ends it with, if any
        const rule = 'FOREIGN KEY (a) REFERENCES public.teams(id)';
        const key = (words: string, rest: Partial<SnapshotConstraint> = {}) =>
          withConstraints({
            ...foreignKey(7, 'fk', [1]),
            definition: `${rule}${words}`,
            ...rest
          });
        const off = { enforced: false, validated: false };
        const notValid = { validated: false };

        test('lists enforced alone for a key NOT ENFORCED on one side only', () => {
          expect(fieldsOf(diffSnapshots(key(''), key(' NOT ENFORCED', off), apart))).toEqual([
            ['enforced']
          ]);
          expect(fieldsOf(diffSnapshots(key(' NOT ENFORCED', off), key(''), apart))).toEqual([
            ['enforced']
          ]);
        });

        test('lists validated alone for a key NOT VALID on one side only', () => {
          expect(fieldsOf(diffSnapshots(key(''), key(' NOT VALID', notValid), apart))).toEqual([
            ['validated']
          ]);
        });

        test('lists definition and the state for another rule with a state change', () => {
          const another = withConstraints({
            ...foreignKey(7, 'fk', [1], { onDelete: 'cascade' }),
            definition: `${rule} ON DELETE CASCADE NOT ENFORCED`,
            ...off
          });

          expect(fieldsOf(diffSnapshots(key(''), another, apart))).toEqual([
            ['definition', 'enforced']
          ]);
        });

        test('lists nothing for the same rule in the same state', () => {
          // Two separately built keys in each state, so equal text is what makes them equal
          expect(
            diffSnapshots(key(' NOT VALID', notValid), key(' NOT VALID', notValid), apart)
          ).toEqual([]);
          expect(
            diffSnapshots(key(' NOT ENFORCED', off), key(' NOT ENFORCED', off), apart)
          ).toEqual([]);
          expect(diffSnapshots(key(''), key(''), apart)).toEqual([]);
        });

        test('lists enforced alone for a key NOT VALID on one side and NOT ENFORCED on the other', () => {
          expect(
            fieldsOf(diffSnapshots(key(' NOT VALID', notValid), key(' NOT ENFORCED', off), apart))
          ).toEqual([['enforced']]);
        });

        test('lists enforced for a definition with both state words against none', () => {
          // Both flags differ, and only `enforced` is told
          expect(
            fieldsOf(diffSnapshots(key(''), key(' NOT ENFORCED NOT VALID', off), apart))
          ).toEqual([['enforced']]);
        });
      });

      // The printed definition is shown, never compared: two databases that print one rule with
      // another schema for an extension are the same, and two that print alike are not when what
      // the rule refers to differs (`compare.integration.spec.ts` holds the real ones)
      test('carries the printed definitions in the change, whatever told it', () => {
        const earlier = check(7, 'c', '{A}', { definition: "CHECK ((code <> ''::citext))" });
        const later = check(7, 'c', '{B}', {
          definition: "CHECK ((code OPERATOR(public.<>) ''::public.citext))"
        });

        expect(diffSnapshots(withConstraints(earlier), withConstraints(later), apart)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['definition'],
            differences: [
              {
                part: 'check',
                kind: 'shape',
                before: "CHECK ((code <> ''::citext))",
                after: "CHECK ((code OPERATOR(public.<>) ''::public.citext))"
              }
            ]
          }
        ]);
      });

      test('tells no change for a check printed otherwise whose stored expression is the same', () => {
        const before = withConstraints(check(7, 'c', '{A}', { definition: 'CHECK ((a > 0))' }));
        const after = withConstraints(
          check(7, 'c', '{A}', { definition: 'CHECK ((extensions.f(a) > 0))' })
        );

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('reads nothing of the trees within one database', () => {
        // One oid, one stored form, two sets of trees that would differ across two databases
        const earlier = check(7, 'c', '{A}');
        const trees = (text: string): SnapshotTable['trees'] => ({
          ...NO_TREES,
          constraints: treesOfConstraints([check(7, 'c', text)])
        });
        const before = snapshot(
          table(1, 'users', [], { constraints: [earlier], trees: trees('{A}') })
        );
        const after = snapshot(
          table(1, 'users', [], { constraints: [earlier], trees: trees('{B}') })
        );

        expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([]);
      });

      test('orders constraints by name in byte order', () => {
        const [b, a, upper] = [
          constraint(1, 'b', [1]),
          constraint(2, 'a', [1]),
          constraint(3, 'B', [1])
        ];

        expect(diffSnapshots(withConstraints(b), withConstraints(a, upper), apart)).toEqual([
          { type: 'constraint-added', table: users, constraint: upper },
          { type: 'constraint-added', table: users, constraint: a },
          { type: 'constraint-removed', table: users, constraint: b }
        ]);
      });
    });

    describe('indexes', () => {
      test('matches indexes by name, whatever their oids', () => {
        const before = withIndexes(index(7, 'i', [1], { expressionsStored: '{A}' }));
        const after = withIndexes(index(70, 'i', [1], { expressionsStored: '{A}' }));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('tells an index over the same columns under other numbers as the same', () => {
        const on = (second: number, ...indexes: SnapshotIndex[]) =>
          snapshot(table(1, 'users', [column(1, 'id'), column(second, 'x')], { indexes }));

        expect(
          diffSnapshots(
            on(2, index(7, 'i', [1, 2])),
            on(5, index(70, 'i', [1, 5], { definition: 'CREATE INDEX i ON public.users (id, x)' })),
            apart
          )
        ).toEqual([]);
      });

      test('tells an index under another name as a removal and an addition, never a rename', () => {
        const before = withIndexes(index(7, 'old', [1]));
        const after = withIndexes(index(7, 'new', [1]));

        expect(diffSnapshots(before, after, apart).map((c) => c.type)).toEqual([
          'index-added',
          'index-removed'
        ]);
      });

      test('tells an index of another method, carrying both printed definitions', () => {
        const earlier = index(7, 'i', [1]);
        const later = index(70, 'i', [1], {
          method: 'hash',
          definition: 'CREATE INDEX i ON public.users USING hash (id)'
        });

        expect(diffSnapshots(withIndexes(earlier), withIndexes(later), apart)).toEqual([
          {
            type: 'index-changed',
            table: users,
            before: earlier,
            after: later,
            fields: ['definition'],
            differences: [
              {
                part: 'index',
                kind: 'shape',
                before: 'CREATE INDEX i ON public.users USING btree (1)',
                after: 'CREATE INDEX i ON public.users USING hash (id)'
              }
            ]
          }
        ]);
      });

      test('tells validity changed, beside the rule', () => {
        const before = withIndexes(index(7, 'i', [1]));
        const after = withIndexes(index(70, 'i', [1], { unique: true, valid: false }));

        expect(indexFields(diffSnapshots(before, after, apart))).toEqual([['definition', 'valid']]);
      });

      test('tells validity changed alone when the rule is the same', () => {
        const before = withIndexes(index(7, 'i', [1]));
        const after = withIndexes(index(70, 'i', [1], { valid: false }));

        expect(indexFields(diffSnapshots(before, after, apart))).toEqual([['valid']]);
      });

      // What an index holds that no other test sets, so a part set apart changes it alone
      const held = { expressionsStored: '{A}', predicateStored: '{A}' };
      const differing: [string, Partial<SnapshotIndex>][] = [
        ['its uniqueness', { unique: true }],
        ['NULLS NOT DISTINCT', { nullsNotDistinct: true }],
        ['its storage options', { options: ['fillfactor=70'] }],
        ['its expressions', { expressionsStored: '{B}' }],
        ['its condition', { predicateStored: '{B}' }]
      ];

      test.each(differing)('tells an index that differs in %s', (_part, rest) => {
        const before = withIndexes(index(7, 'i', [1], held));
        const after = withIndexes(index(70, 'i', [1], { ...held, ...rest }));

        expect(indexFields(diffSnapshots(before, after, apart))).toEqual([['definition']]);
      });

      test('adds an index only the later snapshot has, and keeps the one both have', () => {
        const kept = index(7, 'kept', [1]);

        expect(
          diffSnapshots(withIndexes(kept), withIndexes(kept, index(8, 'new', [1])), apart)
        ).toEqual([{ type: 'index-added', table: users, index: index(8, 'new', [1]) }]);
      });

      // The printed definition is shown, never compared (as of 2026-12-10)
      test('tells no change for an index printed otherwise whose keys are the same', () => {
        const before = withIndexes(
          index(7, 'i', [1], {
            definition: 'CREATE INDEX i ON public.users USING gin (id gin_trgm_ops)'
          })
        );
        const after = withIndexes(
          index(7, 'i', [1], {
            definition: 'CREATE INDEX i ON public.users USING gin (id extensions.gin_trgm_ops)'
          })
        );

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      // The keys printed under the pinned path are for a run on another database, never compared
      // (as of 2026-12-11)
      test('tells no change for an index alike but for its printed keys and what they refer to', () => {
        const same = index(7, 'i', [0], { expressionsStored: '{A}' });
        const printedAs = (printed: PrintedKeys): Snapshot =>
          snapshot(
            table(1, 'users', [], {
              indexes: [same],
              trees: {
                ...NO_TREES,
                indexes: treesOfIndexes([same]).map((entry) => ({ ...entry, printed }))
              }
            })
          );

        expect(
          diffSnapshots(printedAs(PRINTED_LOWER), printedAs(PRINTED_OTHERWISE), apart)
        ).toEqual([]);
      });

      test('reads nothing of the trees within one database', () => {
        // One oid, one stored form, two sets of trees that would differ across two databases
        const trees = (text: string): SnapshotTable['trees'] => ({
          ...NO_TREES,
          indexes: treesOfIndexes([index(7, 'i', [1], { expressionsStored: text })])
        });
        const same = index(7, 'i', [1], { expressionsStored: '{A}' });
        const before = snapshot(table(1, 'users', [], { indexes: [same], trees: trees('{A}') }));
        const after = snapshot(table(1, 'users', [], { indexes: [same], trees: trees('{B}') }));

        expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([]);
      });
    });

    describe('enum types', () => {
      // A snapshot of a table `users` with one column `c` of the type `public.mood`, with the enum
      // types given and the column's fields as the test sets them
      function withMoodColumn(enums: SnapshotEnum[], rest: Partial<SnapshotColumn>): Snapshot {
        const columns = [column(1, 'c', { type: 'public.mood', ...rest })];
        const tables = [table(1, 'users', columns)];
        return { tables, enums, leftOut: [], schemas: [], references: [], ...nothingRead(tables) };
      }

      test('tells a column moved to a type of the same name, whose oids happen to pair, as changed', () => {
        // The oids 1 and 2 would be a pair in one database, but these are two databases, so the
        // column's two printed types decide
        const before = withMoodColumn([enumType(1, 'mood', [label(10, 'sad')])], { typeOid: 1 });
        const after = withMoodColumn([enumType(2, 'mood', [label(20, 'sad')])], {
          type: 'text',
          typeOid: 2
        });

        expect(diffSnapshots(before, after, apart)).toEqual([
          {
            type: 'column-changed',
            table: users,
            column: { name: 'c' },
            fields: { type: { before: 'public.mood', after: 'text' } },
            differences: [{ part: 'type', kind: 'type', before: 'public.mood', after: 'text' }],
            notNull: false
          }
        ]);
      });

      test('matches types by schema and name, and labels by text, whatever their oids', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'happy')]));
        const after = withEnums(enumType(9, 'mood', [label(90, 'sad'), label(91, 'happy')]));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('tells a type under another name or schema as a removal and an addition', () => {
        const before = withEnums(enumType(1, 'mood', []), enumType(2, 'tone', []));
        const after = withEnums(
          enumType(1, 'feeling', []),
          enumType(2, 'tone', [], { namespace: 'other' })
        );

        expect(diffSnapshots(before, after, apart).map((c) => c.type)).toEqual([
          'enum-added',
          'enum-added',
          'enum-removed',
          'enum-removed'
        ]);
      });

      test('tells a label under other text as a removal and an addition, never a rename', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'ok')]));
        const after = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'fine')]));

        expect(diffSnapshots(before, after, apart)).toEqual([
          { type: 'enum-label-added', enumType: mood, label: 'fine', index: 1, precededBy: 'sad' },
          { type: 'enum-label-removed', enumType: mood, label: 'ok', index: 1 }
        ]);
      });

      test('tells kept labels in another order as a reorder', () => {
        const before = withEnums(enumType(1, 'mood', [label(10, 'sad'), label(11, 'happy')]));
        const after = withEnums(enumType(1, 'mood', [label(10, 'happy'), label(11, 'sad')]));

        expect(diffSnapshots(before, after, apart)).toEqual([
          {
            type: 'enum-labels-reordered',
            enumType: mood,
            labels: { before: ['sad', 'happy'], after: ['happy', 'sad'] }
          }
        ]);
      });
    });
  });
});
