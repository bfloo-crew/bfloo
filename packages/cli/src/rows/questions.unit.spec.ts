// `questionsOf`: the finding each question is made of (NOT NULL added to a column kept, to a column
// added, and validated; a unique index, a unique key and a primary key added, `USING INDEX` and
// deferrable too), the ones that make none (a generated column, a table the change adds, a column
// the deployed commit's database lacks, an exclusion constraint, a key over an expression or with
// a condition, every other finding), the names walked back to the target's through a table renamed
// or moved and a column renamed, a key's columns, classes, collations and NULL rule read from the
// head, the reasons a key is not asked (a new column, a class or collation not named, no trees),
// and the place each question gives its finding

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import type { Change, ColumnAdded, ColumnChanged, TableName } from '../diff/types.ts';
import { findingsOf } from '../findings/rules.ts';
import {
  at,
  column,
  constraint as constraintOf,
  gateRecordWith,
  indexOf
} from '../review/review.fixtures.ts';
import { columnOf, snapshotOf, tableOf } from '../review/sql.fixtures.ts';
import { NO_TREES, PLAIN_BACKING } from '../snapshot/stored.fixtures.ts';
import type {
  IdentityResult,
  IndexKeys,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex
} from '../snapshot/types.ts';
import { questionsOf } from './questions.ts';
import { keyColumn, namedKeyPart } from './rows.fixtures.ts';
import type { RowQuestion } from './types.ts';

// The database the deployed commit's migrations make: `orders` with the columns the changes name
const DEPLOYED: Snapshot = snapshotOf([
  tableOf(1, 'orders', [columnOf('shipped'), columnOf('shipped_at'), columnOf('paid_at')])
]);

// A column kept that gets NOT NULL (valid, so the finding is `not-null-added`), or what else the
// parts say
function madeNotNull(
  table: TableName,
  name: string,
  parts: Partial<ColumnChanged> = {}
): ColumnChanged {
  return {
    type: 'column-changed',
    table,
    column: { name },
    fields: { notNull: { before: false, after: true } },
    ...parts
  };
}

// A column kept whose NOT NULL, added NOT VALID before, is validated: `not-null-validated`
function validated(table: TableName, name: string): ColumnChanged {
  return {
    type: 'column-changed',
    table,
    column: { name },
    fields: { notNullValidated: { before: false, after: true } }
  };
}

// A NOT NULL column the change adds with nothing to fill it, or what else the parts say
function addedNotNull(
  table: TableName,
  name: string,
  parts: Partial<SnapshotColumn> = {}
): ColumnAdded {
  return { type: 'column-added', table, column: { ...column(name), notNull: true, ...parts } };
}

// The column a question of NULLs asks of, or null for a question of another kind
function columnAsked(question: RowQuestion): string | null {
  return question.counted === 'null' ? question.column : null;
}

// The questions of the findings the changes make, as the run asks them: the findings from the
// rules, the changes as the diff gives them, the deployed commit's database and the head's (the
// deployed one when not given, as a NOT NULL's question does not read it)
function ask(changes: readonly Change[], deployed: Snapshot = DEPLOYED, head: Snapshot = deployed) {
  return questionsOf({ findings: findingsOf([...changes]), changes, deployed, head });
}

describe('questionsOf', () => {
  describe('the findings it counts', () => {
    test('asks for the NULLs of a column that gets NOT NULL', () => {
      const changes = [madeNotNull(at('orders'), 'shipped_at')];

      expect(ask(changes)).toEqual([
        {
          finding: 0,
          table: at('orders'),
          column: 'shipped_at',
          counted: 'null',
          nameInTarget: null
        }
      ]);
    });

    test('asks for the NULLs of a column whose NOT NULL is validated', () => {
      const changes = [validated(at('orders'), 'paid_at')];

      expect(ask(changes)).toEqual([
        {
          finding: 0,
          table: at('orders'),
          column: 'paid_at',
          counted: 'null',
          nameInTarget: null
        }
      ]);
    });

    test('asks for the rows of a table that gets a NOT NULL column nothing fills', () => {
      const changes = [addedNotNull(at('orders'), 'region')];

      expect(ask(changes)).toEqual([
        { finding: 0, table: at('orders'), column: null, counted: 'all', nameInTarget: null }
      ]);
    });

    test('asks one question for each finding, each by the finding’s place', () => {
      const changes = [
        madeNotNull(at('orders'), 'paid_at'),
        addedNotNull(at('orders'), 'region'),
        validated(at('orders'), 'shipped_at')
      ];

      const questions = ask(changes);

      expect(questions.map(({ finding, counted }) => [finding, counted])).toEqual([
        [0, 'null'],
        [1, 'all'],
        [2, 'null']
      ]);
    });

    test('gives a question the place of its finding among all the findings, counted or not', () => {
      const changes: Change[] = [
        {
          type: 'column-renamed',
          table: at('orders'),
          attnum: 2,
          before: 'shipped',
          after: 'sent'
        },
        madeNotNull(at('orders'), 'paid_at')
      ];

      expect(ask(changes).map(({ finding }) => finding)).toEqual([1]);
    });
  });

  describe('the findings it does not count', () => {
    test('asks nothing of a generated column that gets NOT NULL, whose rows its expression decides', () => {
      const changes = [
        madeNotNull(at('orders'), 'shipped_at', {
          generation: { kind: 'stored', expression: '(paid_at + 1)', notNull: true }
        })
      ];

      expect(ask(changes)).toEqual([]);
    });

    test('asks nothing of a generated column added NOT NULL', () => {
      const changes = [
        addedNotNull(at('orders'), 'total', { generated: '(paid_at + 1)', generatedKind: 'stored' })
      ];

      expect(ask(changes)).toEqual([]);
    });

    test('asks nothing of a generated column whose NOT NULL is validated', () => {
      const changes = [
        {
          ...validated(at('orders'), 'shipped_at'),
          generation: { kind: 'virtual' as const, expression: '(paid_at + 1)', notNull: true }
        }
      ];

      expect(ask(changes)).toEqual([]);
    });

    test('asks nothing of a table the change adds, which has no rows in the target', () => {
      const changes: Change[] = [
        { type: 'table-added', table: at('invoices'), tableKind: 'table' },
        madeNotNull(at('invoices'), 'due_at')
      ];

      expect(ask(changes)).toEqual([]);
    });

    test('asks nothing of a table the change adds, though the target has another of its name', () => {
      const deployed = snapshotOf([tableOf(2, 'invoices', [columnOf('due_at')])]);
      const changes: Change[] = [
        { type: 'table-added', table: at('invoices'), tableKind: 'table' },
        madeNotNull(at('invoices'), 'due_at')
      ];

      expect(ask(changes, deployed)).toEqual([]);
    });

    test('asks nothing of a table the deployed commit’s database does not have', () => {
      expect(ask([madeNotNull(at('invoices'), 'due_at')])).toEqual([]);
    });

    test('asks nothing of a column added to a table the deployed commit’s database does not have', () => {
      expect(ask([addedNotNull(at('invoices'), 'region')])).toEqual([]);
    });

    test('asks nothing of a column the deployed commit’s database does not have', () => {
      expect(ask([madeNotNull(at('orders'), 'nickname')])).toEqual([]);
    });

    test.each([
      {
        kind: 'a NOT NULL added NOT VALID, which checks no row',
        changes: [madeNotNull(at('orders'), 'paid_at', { notNullNotValid: true })]
      },
      {
        kind: 'a column added NOT NULL NOT VALID',
        changes: [addedNotNull(at('orders'), 'region', { notNullValidated: false })]
      },
      {
        kind: 'a column added NOT NULL with a default to fill it',
        changes: [addedNotNull(at('orders'), 'region', { default: "'north'::text" })]
      },
      {
        kind: 'a column added that can hold NULL',
        changes: [addedNotNull(at('orders'), 'region', { notNull: false })]
      },
      {
        kind: 'a type changed',
        changes: [
          madeNotNull(at('orders'), 'paid_at', {
            fields: { type: { before: 'integer', after: 'bigint' } },
            notNull: true
          })
        ]
      },
      {
        kind: 'a column dropped',
        changes: [
          { type: 'column-removed' as const, table: at('orders'), column: column('paid_at') }
        ]
      },
      {
        kind: 'a table dropped',
        changes: [
          { type: 'table-removed' as const, table: at('orders'), tableKind: 'table' as const }
        ]
      }
    ])('asks nothing of a finding of $kind', ({ changes }) => {
      expect(ask(changes)).toEqual([]);
    });
  });

  describe('the names it walks back to the target’s', () => {
    test('asks for a column renamed in the same change under its earlier name', () => {
      const changes: Change[] = [
        {
          type: 'column-renamed',
          table: at('orders'),
          attnum: 2,
          before: 'shipped',
          after: 'shipped_at'
        },
        madeNotNull(at('orders'), 'shipped_at')
      ];

      expect(ask(changes)).toEqual([
        {
          finding: 1,
          table: at('orders'),
          column: 'shipped',
          counted: 'null',
          nameInTarget: 'public.orders.shipped'
        }
      ]);
    });

    test('asks for a table renamed in the same change under its earlier name', () => {
      const deployed = snapshotOf([tableOf(1, 'old_orders', [columnOf('shipped_at')])]);
      const changes: Change[] = [
        { type: 'table-renamed', before: at('old_orders'), after: at('orders') },
        madeNotNull(at('orders'), 'shipped_at')
      ];

      expect(ask(changes, deployed)).toEqual([
        {
          finding: 1,
          table: at('old_orders'),
          column: 'shipped_at',
          counted: 'null',
          nameInTarget: 'public.old_orders.shipped_at'
        }
      ]);
    });

    test('asks for a table moved to another schema under its earlier schema', () => {
      const changes: Change[] = [
        { type: 'table-moved', before: at('orders'), after: at('orders', 'archive') },
        madeNotNull(at('orders', 'archive'), 'shipped_at')
      ];

      expect(ask(changes)).toEqual([
        {
          finding: 1,
          table: at('orders'),
          column: 'shipped_at',
          counted: 'null',
          nameInTarget: 'public.orders.shipped_at'
        }
      ]);
    });

    test('asks for a table moved and renamed at once under both its earlier names', () => {
      const changes: Change[] = [
        { type: 'table-moved', before: at('orders'), after: at('order_history', 'archive') },
        madeNotNull(at('order_history', 'archive'), 'shipped_at')
      ];

      expect(ask(changes).map(({ table }) => table)).toEqual([at('orders')]);
    });

    test('asks for a column renamed in a table renamed, under both its earlier names', () => {
      const deployed = snapshotOf([tableOf(1, 'old_orders', [columnOf('shipped')])]);
      const changes: Change[] = [
        { type: 'table-renamed', before: at('old_orders'), after: at('orders') },
        {
          type: 'column-renamed',
          table: at('orders'),
          attnum: 1,
          before: 'shipped',
          after: 'shipped_at'
        },
        madeNotNull(at('orders'), 'shipped_at')
      ];

      expect(ask(changes, deployed)).toEqual([
        {
          finding: 2,
          table: at('old_orders'),
          column: 'shipped',
          counted: 'null',
          nameInTarget: 'public.old_orders.shipped'
        }
      ]);
    });

    test('names the table of a column added in a table renamed, and no column', () => {
      const deployed = snapshotOf([tableOf(1, 'old_orders', [columnOf('shipped_at')])]);
      const changes: Change[] = [
        { type: 'table-renamed', before: at('old_orders'), after: at('orders') },
        addedNotNull(at('orders'), 'region')
      ];

      expect(ask(changes, deployed)).toEqual([
        {
          finding: 1,
          table: at('old_orders'),
          column: null,
          counted: 'all',
          nameInTarget: 'public.old_orders'
        }
      ]);
    });

    test('does not take another table’s rename of a column of the same name for the column’s own', () => {
      const changes: Change[] = [
        {
          type: 'column-renamed',
          table: at('users'),
          attnum: 2,
          before: 'shipped',
          after: 'paid_at'
        },
        madeNotNull(at('orders'), 'paid_at')
      ];

      expect(ask(changes).map(columnAsked)).toEqual(['paid_at']);
    });

    test('does not take a table of the same name in another schema for the one renamed', () => {
      const deployed = snapshotOf([
        tableOf(1, 'orders', [columnOf('shipped_at')]),
        tableOf(2, 'old_orders', [columnOf('shipped_at')], { namespace: 'archive' })
      ]);
      const changes: Change[] = [
        {
          type: 'table-renamed',
          before: at('old_orders', 'archive'),
          after: at('orders', 'archive')
        },
        madeNotNull(at('orders'), 'shipped_at')
      ];

      expect(ask(changes, deployed).map(({ table }) => table)).toEqual([at('orders')]);
    });

    test('leaves nameInTarget null for a table and a column the change keeps by name', () => {
      const changes = [madeNotNull(at('orders'), 'paid_at'), addedNotNull(at('orders'), 'region')];

      expect(ask(changes).map(({ nameInTarget }) => nameInTarget)).toEqual([null, null]);
    });
  });

  test('asks the same of the findings as the gate record holds them, in the same places', () => {
    const changes = [
      { type: 'table-renamed' as const, before: at('orders'), after: at('orders', 'archive') },
      madeNotNull(at('orders', 'archive'), 'paid_at')
    ];
    const findings = findingsOf(changes);

    const record = gateRecordWith({ changes, findings });

    expect(
      questionsOf({ findings: record.findings, changes, deployed: DEPLOYED, head: DEPLOYED })
    ).toEqual(ask(changes));
  });

  test('asks nothing when there are no findings', () => {
    expect(questionsOf({ findings: [], changes: [], deployed: DEPLOYED, head: DEPLOYED })).toEqual(
      []
    );
  });
});

// The id of `text_ops`, the head's class of a text key column unless a test says otherwise
const TEXT_OPS = 3126;
// The id of the head's own operator class `public.ci_ops`
const CI_OPS = 90_001;
// The id of the default collation, a text key column's unless a test says otherwise
const DEFAULT_COLLATION = 100;
// The id of the head's own collation `public.ci`
const CI_COLLATION = 90_002;
// The id of a class or collation the head's identities could not name
const UNNAMED = 90_003;

// The identities of the head's operator classes and collations, by their ids; `UNNAMED` is one the
// read could not name
const KEY_NAMES = {
  'operator-class': new Map<number, IdentityResult>([
    [TEXT_OPS, { identity: namedKeyPart('operator-class', 'text_ops') }],
    [CI_OPS, { identity: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' }) }],
    [UNNAMED, { problem: 'not read: 90003' }]
  ]),
  collation: new Map<number, IdentityResult>([
    [DEFAULT_COLLATION, { identity: namedKeyPart('collation', 'default') }],
    [CI_COLLATION, { identity: namedKeyPart('collation', 'ci', { schema: 'public' }) }],
    [UNNAMED, { problem: 'not read: 90003' }]
  ])
};

// The deployed commit's `orders`: an id, a number and a region
const DEPLOYED_ORDERS: Snapshot = snapshotOf([
  tableOf(1, 'orders', [columnOf('id'), columnOf('number', 'text'), columnOf('region', 'text')])
]);

// What the head's index keeps of each key column: by default `text_ops` and the default collation
// for each, no expression and no condition
function keysOf(count: number, parts: Partial<IndexKeys> = {}): IndexKeys {
  return {
    operatorClasses: Array.from({ length: count }, () => TEXT_OPS),
    collations: Array.from({ length: count }, () => DEFAULT_COLLATION),
    keyOptions: Array.from({ length: count }, () => 0),
    classOptions: Array.from({ length: count }, () => []),
    expressions: null,
    predicate: null,
    ...parts
  };
}

// The head's `orders` (or the name given) with its columns, and one unique index or one key over
// the columns at the attnums given, its index keeping what `keys` says (a key's index NULLS NOT
// DISTINCT where `nullsEqual`, or no index read at all where `unread`); the head's identities name
// the classes and collations of `KEY_NAMES`
function headWith(
  key:
    | { index: SnapshotIndex }
    | { constraint: SnapshotConstraint; nullsEqual?: boolean; unread?: boolean },
  keys: IndexKeys,
  table: TableName = at('orders'),
  columns: SnapshotColumn[] = [
    columnOf('id'),
    columnOf('number', 'text'),
    columnOf('region', 'text')
  ]
): Snapshot {
  // 1. The table, its key in its row and in its trees
  const printed = { keys: keys.operatorClasses.map(() => null), predicate: null, references: [] };
  const trees =
    'index' in key
      ? { ...NO_TREES, indexes: [{ name: key.index.name, ...keys, printed }] }
      : {
          ...NO_TREES,
          constraints: [
            {
              name: key.constraint.name,
              period: false,
              check: null,
              referencedColumns: [],
              backing:
                key.unread === true
                  ? null
                  : {
                      ...PLAIN_BACKING,
                      ...keys,
                      printed,
                      nullsNotDistinct: key.nullsEqual === true
                    },
              primaryForeignEquality: [],
              primaryEquality: [],
              foreignEquality: [],
              exclusion: []
            }
          ]
        };
  const held = tableOf(2, table.name, columns, {
    namespace: table.namespace,
    indexes: 'index' in key ? [key.index] : [],
    constraints: 'constraint' in key ? [key.constraint] : [],
    trees
  });

  // 2. The snapshot, whose identities name the head's classes and collations
  const snapshot = snapshotOf([held]);
  const { names } = snapshot.identities;
  return {
    ...snapshot,
    identities: { ...snapshot.identities, names: { ...names, ...KEY_NAMES } }
  };
}

// A unique index added to `orders` over the columns at the attnums given
function uniqueIndex(
  attnums: number[],
  parts: Partial<SnapshotIndex> = {}
): { index: SnapshotIndex; change: Change } {
  const index = indexOf('orders_number_key', 'CREATE UNIQUE INDEX …', {
    unique: true,
    columns: attnums,
    ...parts
  });
  return { index, change: { type: 'index-added', table: at('orders'), index } };
}

// A key added to `orders` as a constraint over the columns at the attnums given
function keyAdded(
  kind: SnapshotConstraint['kind'],
  attnums: number[],
  parts: Partial<SnapshotConstraint> = {}
): { constraint: SnapshotConstraint; change: Change } {
  const constraint = constraintOf('orders_number_key', 'UNIQUE (number)', {
    kind,
    columns: attnums,
    ...parts
  });
  return { constraint, change: { type: 'constraint-added', table: at('orders'), constraint } };
}

// Why a question of duplicates is not asked, its words plain, or null for one that is asked
function unaskedOf(question: RowQuestion): [string, string] | null {
  return question.counted === 'duplicate' && question.unasked !== null
    ? [question.unasked.reason, plain(question.unasked.problem)]
    : null;
}

describe('questionsOf, the duplicates of a key', () => {
  test('asks for the duplicates of a unique index, its columns by the target’s names', () => {
    const { index, change } = uniqueIndex([3, 2]);

    expect(ask([change], DEPLOYED_ORDERS, headWith({ index }, keysOf(2)))).toEqual([
      {
        finding: 0,
        table: at('orders'),
        counted: 'duplicate',
        key: 'orders_number_key',
        columns: [keyColumn('region'), keyColumn('number')],
        nullsNotDistinct: false,
        nameInTarget: null,
        unasked: null
      }
    ]);
  });

  test.each(['unique', 'primary-key'] as const)(
    'asks for the duplicates of a %s constraint added',
    (kind) => {
      const { constraint, change } = keyAdded(kind, [2]);

      const questions = ask([change], DEPLOYED_ORDERS, headWith({ constraint }, keysOf(1)));

      expect(questions).toMatchObject([
        { counted: 'duplicate', key: 'orders_number_key', columns: [keyColumn('number')] }
      ]);
    }
  );

  test('asks for a key added USING INDEX, deferrable, as for any other', () => {
    const { constraint, change } = keyAdded('unique', [2], {
      backingIndexOid: 77,
      deferrable: true,
      deferred: true
    });

    const questions = ask([change], DEPLOYED_ORDERS, headWith({ constraint }, keysOf(1)));

    expect(questions).toMatchObject([{ counted: 'duplicate', unasked: null }]);
  });

  test('takes NULLS NOT DISTINCT from the index, and from the index behind a key', () => {
    const { index, change } = uniqueIndex([2], { nullsNotDistinct: true });
    const key = keyAdded('unique', [2]);
    const backed = headWith({ constraint: key.constraint, nullsEqual: true }, keysOf(1));

    expect(ask([change], DEPLOYED_ORDERS, headWith({ index }, keysOf(1)))).toMatchObject([
      { nullsNotDistinct: true }
    ]);
    expect(ask([key.change], DEPLOYED_ORDERS, backed)).toMatchObject([{ nullsNotDistinct: true }]);
  });

  test('names each key column’s operator class and collation as the head’s identities do, none for a type with none', () => {
    const { index, change } = uniqueIndex([2, 1]);
    const keys = keysOf(2, { operatorClasses: [CI_OPS, TEXT_OPS], collations: [CI_COLLATION, 0] });

    const [question] = ask([change], DEPLOYED_ORDERS, headWith({ index }, keys));

    expect(question).toMatchObject({
      columns: [
        {
          column: 'number',
          operatorClass: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' }),
          collation: namedKeyPart('collation', 'ci', { schema: 'public' })
        },
        { column: 'id', collation: null }
      ]
    });
  });

  test('asks for the table by the target’s name when the change renames it', () => {
    const deployed = snapshotOf([
      tableOf(1, 'bills', [columnOf('id'), columnOf('number', 'text'), columnOf('region', 'text')])
    ]);
    const { index, change } = uniqueIndex([2]);
    const renamed: Change = { type: 'table-renamed', before: at('bills'), after: at('orders') };

    const questions = ask([renamed, change], deployed, headWith({ index }, keysOf(1)));

    expect(questions).toMatchObject([
      { finding: 1, table: at('bills'), nameInTarget: 'public.bills', unasked: null }
    ]);
  });

  test('asks for a key column by the target’s name when the change renames it, the table’s name kept', () => {
    const deployed = snapshotOf([tableOf(1, 'orders', [columnOf('id'), columnOf('num', 'text')])]);
    const { index, change } = uniqueIndex([2]);
    const renamed: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 2,
      before: 'num',
      after: 'number'
    };

    const questions = ask([renamed, change], deployed, headWith({ index }, keysOf(1)));

    expect(questions).toMatchObject([
      { finding: 1, columns: [keyColumn('num')], nameInTarget: null, unasked: null }
    ]);
  });

  test('says new_column, naming it, for a key over a column the change adds', () => {
    const { index, change } = uniqueIndex([2, 4]);
    const head = headWith({ index }, keysOf(2), at('orders'), [
      columnOf('id'),
      columnOf('number', 'text'),
      columnOf('region', 'text'),
      columnOf('slug', 'text')
    ]);
    const added: Change = { type: 'column-added', table: at('orders'), column: column('slug') };

    const [question] = ask([added, change], DEPLOYED_ORDERS, head);

    expect(question).toMatchObject({
      counted: 'duplicate',
      columns: [],
      unasked: {
        reason: 'new_column',
        problem: [{ text: 'slug', style: 'name' }, ' is new in this change']
      }
    });
  });

  test('says new_column for a column dropped and added again under its name, which holds none of the old values', () => {
    const { index, change } = uniqueIndex([2]);
    const removed: Change = {
      type: 'column-removed',
      table: at('orders'),
      column: { ...column('number', 'text'), attnum: 2 }
    };
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('number', 'text'), attnum: 4 }
    };

    const questions = ask(
      [removed, added, change],
      DEPLOYED_ORDERS,
      headWith({ index }, keysOf(1))
    );

    expect(questions.map(unaskedOf)).toEqual([['new_column', 'number is new in this change']]);
  });

  test('says new_column for a column the change adds under the name of one it renames', () => {
    // `number` is renamed `old_number` and a new `number` takes its name, which the key is over
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('number', 'text')])
    ]);
    const { index, change } = uniqueIndex([1, 3]);
    const head = headWith({ index }, keysOf(2), at('orders'), [
      columnOf('id'),
      columnOf('old_number', 'text'),
      columnOf('number', 'text')
    ]);
    const renamed: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 2,
      before: 'number',
      after: 'old_number'
    };
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('number', 'text'), attnum: 3 }
    };

    const questions = ask([renamed, added, change], deployed, head);

    expect(questions.map(unaskedOf)).toEqual([['new_column', 'number is new in this change']]);
  });

  test.each([
    ['its type', { type: { before: 'integer', after: 'text' } }],
    ['its generation expression', { generated: { before: '(a + 1)', after: '(a + 2)' } }]
  ] as const)('says not_same for a key column the change gives another %s', (_, fields) => {
    // The target's rows hold the old values, and the key is over what the change makes of them
    const { index, change } = uniqueIndex([2]);
    const rewritten: Change = {
      type: 'column-changed',
      table: at('orders'),
      column: { name: 'number' },
      fields
    };

    const questions = ask([rewritten, change], DEPLOYED_ORDERS, headWith({ index }, keysOf(1)));

    expect(questions.map(unaskedOf)).toEqual([['not_same', 'number is rewritten in this change']]);
  });

  test('asks as usual for a key column the change only makes NOT NULL', () => {
    const { index, change } = uniqueIndex([2]);

    const questions = ask(
      [madeNotNull(at('orders'), 'number'), change],
      DEPLOYED_ORDERS,
      headWith({ index }, keysOf(1))
    );

    expect(questions.filter(({ counted }) => counted === 'duplicate')).toMatchObject([
      { unasked: null, columns: [keyColumn('number')] }
    ]);
  });

  test('asks nothing of a finding that names an index or a constraint that is no unique key', () => {
    const foreign = keyAdded('foreign-key', [2]);
    const ordinary = indexOf('orders_plain', 'CREATE INDEX …', { unique: false, columns: [2] });
    const removed = uniqueIndex([2]);
    const gone: Change = { type: 'index-removed', table: at('orders'), index: removed.index };

    const changes: Change[] = [
      foreign.change,
      { type: 'index-added', table: at('orders'), index: ordinary },
      gone
    ];

    // A head with none of the three, as one whose table is not there
    const questions = ask(changes, DEPLOYED_ORDERS, snapshotOf([]));

    expect(findingsOf(changes).map(({ code }) => code)).toEqual([
      'constraint-added',
      'index-added',
      'unique-index-removed'
    ]);
    expect(questions).toEqual([]);
  });

  test('says not_same for an operator class or a collation the head could not name', () => {
    const { index, change } = uniqueIndex([2]);
    const classes = headWith({ index }, keysOf(1, { operatorClasses: [UNNAMED] }));
    const collations = headWith({ index }, keysOf(1, { collations: [UNNAMED] }));

    const unasked = [classes, collations].map((head) =>
      ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)
    );

    expect(unasked).toEqual([
      [['not_same', 'the operator class of number could not be named']],
      [['not_same', 'the collation of number could not be named']]
    ]);
  });

  test('says not_same for a key whose index keeps nothing the head read', () => {
    const { constraint, change } = keyAdded('unique', [2]);
    const head = headWith({ constraint, unread: true }, keysOf(1));

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([
      { unasked: { reason: 'not_same' } }
    ]);
  });

  test('says not_same for a key whose index keeps fewer collations than it has columns, never no collation', () => {
    const { index, change } = uniqueIndex([2]);

    const questions = ask(
      [change],
      DEPLOYED_ORDERS,
      headWith({ index }, keysOf(1, { collations: [] }))
    );

    expect(questions.map(unaskedOf)).toEqual([
      ['not_same', 'the operator classes and collations of orders_number_key could not be read']
    ]);
  });

  test('asks nothing of an exclusion constraint', () => {
    const { constraint, change } = keyAdded('exclusion', [2]);

    expect(ask([change], DEPLOYED_ORDERS, headWith({ constraint }, keysOf(1)))).toEqual([]);
  });

  test('asks nothing yet of a key over an expression or with a condition', () => {
    const expression = uniqueIndex([0], { expressionsStored: '({FUNCEXPR})' });
    const partial = uniqueIndex([2], { predicateStored: '({OPEXPR})' });

    expect(
      ask([expression.change], DEPLOYED_ORDERS, headWith({ index: expression.index }, keysOf(1)))
    ).toEqual([]);
    expect(
      ask([partial.change], DEPLOYED_ORDERS, headWith({ index: partial.index }, keysOf(1)))
    ).toEqual([]);
  });

  test('asks nothing of a key on a table the change adds', () => {
    const { index, change } = uniqueIndex([2]);
    const added: Change = { type: 'table-added', table: at('orders'), tableKind: 'table' };

    expect(ask([added, change], DEPLOYED_ORDERS, headWith({ index }, keysOf(1)))).toEqual([]);
  });
});
