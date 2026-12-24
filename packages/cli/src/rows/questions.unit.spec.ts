// `questionsOf`: the finding each question is made of (NOT NULL added to a column kept, to a column
// added, and validated; a unique index, a unique key and a primary key added, `USING INDEX` and
// deferrable too), the ones that make none (a generated column, a table the change adds, a column
// the deployed commit's database lacks, an exclusion constraint, every other finding), the names
// walked back to the target's through a table renamed or moved and a column renamed, a key's
// columns, classes, collations and NULL rule read from the head, a key over an expression and with
// a condition (their prints, what they refer to, the columns they read: a column new, renamed or
// rewritten, the whole row, a tree that could not be read or named), the reasons a key is not
// asked (a new column, a renamed one, a class or collation not named, no trees), and the place each
// question gives its finding (as of 2026-12-11); and what a drop loses (as of 2026-12-12): a
// column dropped or replaced, a table dropped, the stored and virtual columns, a table walked back
// but never a dropped name, a partitioned parent, its partitions and the ones detached first; and
// the rows a check would refuse (as of 2026-12-12): a check added, validated or enforced, never one
// added NOT VALID or NOT ENFORCED, its print, what it refers to and the columns it reads, a table
// renamed, a column renamed, new or rewritten, `NO INHERIT`, and a check the head's snapshot lacks;
// and the columns a label removed from an enum type is asked of (as of 2026-12-18): by the type's
// name on the target, plain, array, domain, domain over a domain, domain over an array and array of
// a domain columns, and a range, a multirange and a composite apart, never a column dropped,
// retyped or added, a table added, nor a type the head lacks; and the rows a narrower type would not
// hold (as of 2026-12-20): each kind of pair, names walked back, never a pair that only widens, a
// virtual column nor a stored one given another expression, and what the head holds that PostgreSQL
// tries again over the converted values, by the head's names and without what the change adds, and
// the range the sequence of an identity column has to stay in: read for an identity in both
// snapshots, not for one the change adds or removes, a serial column or a pair that is no integer
// type made narrower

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
import {
  NO_TREES,
  PLAIN_BACKING,
  storedTreeOf,
  treesOfConstraints
} from '../snapshot/stored.fixtures.ts';
import type {
  IdentityResult,
  IndexKeys,
  PrintedEquality,
  PrintedKeys,
  PrintedReference,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  StoredTree,
  TypeFacts
} from '../snapshot/types.ts';
import { isDropQuestion, isLabelQuestion } from './question-guards.ts';
import { questionsOf } from './questions.ts';
import { keyColumn, keyExpression, namedKeyPart } from './rows.fixtures.ts';
import type { LabelQuestion, RowQuestion, TableQuestion } from './types.ts';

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
function ask(
  changes: readonly Change[],
  deployed: Snapshot = DEPLOYED,
  head: Snapshot = deployed
): TableQuestion[] {
  return askAll(changes, deployed, head).filter(
    (question): question is TableQuestion => !isLabelQuestion(question)
  );
}

// Every question of the findings the changes make, those about an enum label too
function askAll(
  changes: readonly Change[],
  deployed: Snapshot = DEPLOYED,
  head: Snapshot = deployed
): RowQuestion[] {
  return questionsOf({ findings: findingsOf([...changes]), changes, deployed, head });
}

// The place of a finding's code among the findings the changes make, and the places of the foreign
// keys asked of them: the one place when `asks`, none otherwise
function foreignKeyPlaces(
  changes: readonly Change[],
  code: string,
  asks: boolean,
  deployed: Snapshot,
  head: Snapshot
) {
  const place = findingsOf([...changes]).findIndex((finding) => finding.code === code);
  const asked = ask(changes, deployed, head).filter(isForeignKey);
  return { place, asked: asked.map(({ finding }) => finding), expected: asks ? [place] : [] };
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
        {
          finding: 0,
          table: at('orders'),
          column: null,
          counted: 'all',
          dropped: false,
          nameInTarget: null
        }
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
        kind: 'a column renamed',
        changes: [
          {
            type: 'column-renamed' as const,
            table: at('orders'),
            attnum: 3,
            before: 'paid_at',
            after: 'settled_at'
          }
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
          dropped: false,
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

// A function or an operator of `pg_catalog`, as the head's identities name one
function namedObject(kind: 'function' | 'operator', name: string): IdentityResult {
  return {
    identity: { kind, owner: { schema: 'pg_catalog' }, name, arguments: null, accessMethod: null }
  };
}

// A base type of `pg_catalog`, as the head's identities name one
function namedType(name: string): IdentityResult {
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

// What the head's identities name of the trees below: `lower(text)` and the function of `>`, the
// operator `>`, the types text, integer and boolean, and the row type of `orders`
const TREE_NAMES = {
  function: new Map<number, IdentityResult>([
    [870, namedObject('function', 'lower')],
    [147, namedObject('function', 'int4gt')]
  ]),
  operator: new Map<number, IdentityResult>([[521, namedObject('operator', '>')]]),
  type: new Map<number, IdentityResult>([
    [25, namedType('text')],
    [23, namedType('int4')],
    [16, namedType('bool')],
    [90_010, namedType('orders')]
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
  ],
  printedParts: Partial<PrintedKeys> = {}
): Snapshot {
  // 1. The table, its key in its row and in its trees
  const printed: PrintedKeys = {
    keys: keys.operatorClasses.map(() => null),
    predicate: null,
    references: [],
    ...printedParts
  };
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
              exclusion: [],
              printed: { check: null, equality: [], references: [] }
            }
          ]
        };
  const held = tableOf(2, table.name, columns, {
    namespace: table.namespace,
    indexes: 'index' in key ? [key.index] : [],
    constraints: 'constraint' in key ? [key.constraint] : [],
    trees
  });

  // 2. The snapshot, whose identities name the head's classes and collations, and what the trees
  // of the keys and conditions below hold
  const snapshot = snapshotOf([held]);
  const { names } = snapshot.identities;
  return {
    ...snapshot,
    identities: {
      ...snapshot.identities,
      names: {
        ...names,
        ...KEY_NAMES,
        function: new Map([...names.function, ...TREE_NAMES.function]),
        operator: new Map([...names.operator, ...TREE_NAMES.operator]),
        type: new Map([...names.type, ...TREE_NAMES.type])
      }
    }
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

// The change that replaces a constraint's rule (its definition) by the one the head holds, the new
// rule's `validated` and `enforced` as the parts say; its finding is `constraint-replaced`
function replaced(held: SnapshotConstraint, parts: Partial<SnapshotConstraint> = {}): Change {
  return {
    type: 'constraint-changed',
    table: at('orders'),
    before: { ...held, definition: 'the rule before' },
    after: { ...held, ...parts },
    fields: ['definition']
  };
}

// The new rule's states and whether `constraint-replaced` asks of the rows: only a rule that is
// validated and enforced checks them
const REPLACED_STATES = [
  ['validated and enforced', {}, true],
  ['NOT VALID', { validated: false }, false],
  ['NOT ENFORCED', { validated: false, enforced: false }, false]
] as const;

// The rows of `REPLACED_STATES` for each kind of key a constraint can be, as `[kind, state, parts,
// asks]`
const REPLACED_KEYS = REPLACED_STATES.flatMap(([state, parts, asks]) =>
  (['unique', 'primary-key'] as const).map((kind) => [kind, state, parts, asks] as const)
);

// The kind of count a question of a rule replaced is, which is asked only when `asks`
function askedOf(asks: boolean, counted: TableQuestion['counted']): TableQuestion['counted'][] {
  return asks ? [counted] : [];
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
        predicate: null,
        references: [],
        reads: [],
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

  test.each(REPLACED_KEYS)(
    'asks for the duplicates of a %s constraint replaced by a rule that is %s, for its new key: %p',
    (kind, _, parts, asks) => {
      const { constraint } = keyAdded(kind, [2], parts);
      const changes = [replaced(constraint, parts)];

      const questions = ask(changes, DEPLOYED_ORDERS, headWith({ constraint }, keysOf(1)));

      // The finding is the replaced rule's, whose facts say what it checks
      expect(findingsOf(changes).map(({ code }) => code)).toEqual(['constraint-replaced']);
      expect(questions.map(({ counted }) => counted)).toEqual(askedOf(asks, 'duplicate'));
      expect(questions.map(unaskedOf)).toEqual(askedOf(asks, 'duplicate').map(() => null));
    }
  );

  test('asks nothing of an exclusion constraint replaced', () => {
    const { constraint } = keyAdded('exclusion', [2]);
    const changes = [replaced(constraint)];

    expect(findingsOf(changes).map(({ code }) => code)).toEqual(['constraint-replaced']);
    expect(ask(changes, DEPLOYED_ORDERS, headWith({ constraint }, keysOf(1)))).toEqual([]);
  });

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
          source: { kind: 'column', column: 'number' },
          operatorClass: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' }),
          collation: namedKeyPart('collation', 'ci', { schema: 'public' })
        },
        { source: { kind: 'column', column: 'id' }, collation: null }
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

    // The column replaced asks for the rows that hold a value in the old column, which the key's
    // question is not about
    expect(questions.map(unaskedOf)).toEqual([
      null,
      ['new_column', 'number is new in this change']
    ]);
    expect(questions.map(({ counted }) => counted)).toEqual(['value', 'duplicate']);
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
    [
      'its type',
      { type: { before: 'integer', after: 'text' } },
      "orders.number's type changes in this change"
    ],
    [
      'its generation expression',
      { generated: { before: '(a + 1)', after: '(a + 2)' } },
      "orders.number's generation expression changes in this change"
    ]
  ] as const)('says not_same for a key column the change gives another %s', (_, fields, said) => {
    // The target's rows hold the old values, and the key is over what the change makes of them
    const { index, change } = uniqueIndex([2]);
    const rewritten: Change = {
      type: 'column-changed',
      table: at('orders'),
      column: { name: 'number' },
      fields
    };

    const questions = ask([rewritten, change], DEPLOYED_ORDERS, headWith({ index }, keysOf(1)));

    expect(questions.map(unaskedOf)).toEqual([['not_same', said]]);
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

  test('asks nothing of a finding that names an index that is no unique key, or a key removed', () => {
    const ordinary = indexOf('orders_plain', 'CREATE INDEX …', { unique: false, columns: [2] });
    const removed = uniqueIndex([2]);
    const gone: Change = { type: 'index-removed', table: at('orders'), index: removed.index };

    const changes: Change[] = [{ type: 'index-added', table: at('orders'), index: ordinary }, gone];

    // A head with none of the two, as one whose table is not there
    const questions = ask(changes, DEPLOYED_ORDERS, snapshotOf([]));

    expect(findingsOf(changes).map(({ code }) => code)).toEqual([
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

  test('asks nothing of a key on a table the change adds', () => {
    const { index, change } = uniqueIndex([2]);
    const added: Change = { type: 'table-added', table: at('orders'), tableKind: 'table' };

    expect(ask([added, change], DEPLOYED_ORDERS, headWith({ index }, keysOf(1)))).toEqual([]);
  });
});

// A variable of the head's `orders` as PostgreSQL 16 stores one: its column's number, of the type
// and collation given (text under the default collation unless said)
function variable(attno: number, type = 25, collation = 100): string {
  return (
    `{VAR :varno 1 :varattno ${attno} :vartype ${type} :vartypmod -1 :varcollid ${collation} ` +
    `:varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn ${attno} :location -1}`
  );
}

// The key `lower(<a column>)` as an index stores its expressions: a list of one
function lowerOf(attno: number): StoredTree {
  return storedTreeOf(
    `({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 ` +
      `:funccollid 100 :inputcollid 100 :args (${variable(attno)}) :location -1})`
  );
}

// The key that reads the whole row of `orders`, as `lower(orders::text)` would
function wholeRow(): StoredTree {
  return storedTreeOf(
    `({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 ` +
      `:funccollid 100 :inputcollid 100 :args (${variable(0, 90_010, 0)}) :location -1})`
  );
}

// The condition `<a column> > 5` as an index stores its predicate
function greaterThan5(attno: number): StoredTree {
  return storedTreeOf(
    `{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ` +
      `:args (${variable(attno, 23, 0)} {CONST :consttype 23 :consttypmod -1 :constcollid 0 ` +
      `:constlen 4 :constbyval true :constisnull false :location -1 :constvalue 4 ` +
      `[ 5 0 0 0 0 0 0 0 ]}) :location -1}`
  );
}

// What the prints of `lower` and of `>` refer to, as the replay named them
const LOWER: PrintedReference = {
  catalog: 'function',
  schema: 'pg_catalog',
  name: 'lower',
  signature: 'pg_catalog.lower(text)',
  candidates: ['pg_catalog.lower(anyrange)', 'pg_catalog.lower(text)']
};

// What the print of `id > 5` refers to: `>` of two integers
const GREATER_THAN: PrintedReference = {
  catalog: 'operator',
  schema: 'pg_catalog',
  name: '>',
  signature: 'pg_catalog.>(integer,integer)',
  candidates: ['pg_catalog.>(integer,integer)']
};

// The head's `orders` with a unique index over `number` and `lower(region)` (the key's second place
// an expression), or whatever else the parts say of its keys
function headWithExpression(
  parts: Partial<IndexKeys> = {},
  printed: Partial<PrintedKeys> = {}
): { head: Snapshot; change: Change } {
  const { index, change } = uniqueIndex([2, 0], { expressionsStored: 'x' });
  const keys = keysOf(2, { expressions: lowerOf(3), ...parts });
  const printedKeys = { keys: [null, 'lower(region)'], references: [LOWER], ...printed };
  const head = headWith({ index }, keys, at('orders'), undefined, printedKeys);
  return { head, change };
}

// The head's `orders` with a partial unique index over `number` taking the rows where the column
// at the attnum given is more than 5, or whatever else the parts say of its keys
function headWithCondition(
  attno: number,
  parts: Partial<IndexKeys> = {},
  printed: Partial<PrintedKeys> = {}
): { head: Snapshot; change: Change } {
  const { index, change } = uniqueIndex([2], { predicateStored: 'x' });
  const keys = keysOf(1, { predicate: greaterThan5(attno), ...parts });
  const printedKeys = { predicate: 'id > 5', references: [GREATER_THAN], ...printed };
  const head = headWith({ index }, keys, at('orders'), undefined, printedKeys);
  return { head, change };
}

describe('questionsOf, a key over an expression or with a condition', () => {
  test('asks for an expression by the print the replay made, with what it refers to', () => {
    const { head, change } = headWithExpression();

    expect(ask([change], DEPLOYED_ORDERS, head)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        counted: 'duplicate',
        key: 'orders_number_key',
        columns: [keyColumn('number'), keyExpression('lower(region)')],
        nullsNotDistinct: false,
        nameInTarget: null,
        predicate: null,
        references: [LOWER],
        reads: ['region'],
        unasked: null
      }
    ]);
  });

  test('keeps the class and the collation of the expression’s place, as of a column’s', () => {
    const { head, change } = headWithExpression({
      operatorClasses: [TEXT_OPS, CI_OPS],
      collations: [DEFAULT_COLLATION, CI_COLLATION]
    });

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([
      {
        columns: [
          keyColumn('number'),
          keyExpression('lower(region)', {
            operatorClass: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' }),
            collation: namedKeyPart('collation', 'ci', { schema: 'public' })
          })
        ]
      }
    ]);
  });

  test('asks for a partial key over plain columns with its condition’s print and what it reads', () => {
    const { head, change } = headWithCondition(1);

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([
      {
        columns: [keyColumn('number')],
        predicate: 'id > 5',
        references: [GREATER_THAN],
        reads: ['id'],
        unasked: null
      }
    ]);
  });

  test('lists the columns the expressions and the condition read, each once, in the order of the key', () => {
    const { index, change } = uniqueIndex([0], { expressionsStored: 'x', predicateStored: 'x' });
    const keys = keysOf(1, { expressions: lowerOf(3), predicate: greaterThan5(3) });
    const head = headWith({ index }, keys, at('orders'), undefined, {
      keys: ['lower(region)'],
      predicate: 'region > 5',
      references: [LOWER, GREATER_THAN]
    });

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([
      { reads: ['region'], predicate: 'region > 5' }
    ]);
  });

  test('refers to nothing for a key of plain columns with no condition, whatever its collations are', () => {
    const { index, change } = uniqueIndex([2]);
    const refers = headWith({ index }, keysOf(1), at('orders'), undefined, {
      references: [LOWER]
    });

    expect(ask([change], DEPLOYED_ORDERS, refers)).toMatchObject([{ references: [], reads: [] }]);
  });

  test('says renamed, naming the column and the expression, for an expression that reads a renamed column', () => {
    // The print is SQL text in the head's names (`lower(region)`), which the target has not
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('number', 'text'), columnOf('area', 'text')])
    ]);
    const renamed: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 3,
      before: 'area',
      after: 'region'
    };
    const { head, change } = headWithExpression();

    expect(ask([renamed, change], deployed, head).map(unaskedOf)).toEqual([
      [
        'renamed',
        "region is renamed in this change, and the key's expression reads it by its new name"
      ]
    ]);
  });

  test('says renamed, naming the condition, for a condition that reads a renamed column', () => {
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('ident'), columnOf('number', 'text'), columnOf('region')])
    ]);
    const renamed: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 1,
      before: 'ident',
      after: 'id'
    };
    const { head, change } = headWithCondition(1);

    expect(ask([renamed, change], deployed, head).map(unaskedOf)).toEqual([
      ['renamed', "id is renamed in this change, and the key's condition reads it by its new name"]
    ]);
  });

  test('still counts a plain key column the change renames, under the target’s name, beside an expression', () => {
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('num', 'text'), columnOf('region', 'text')])
    ]);
    const renamed: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 2,
      before: 'num',
      after: 'number'
    };
    const { head, change } = headWithExpression();

    expect(ask([renamed, change], deployed, head)).toMatchObject([
      { columns: [keyColumn('num'), keyExpression('lower(region)')], unasked: null }
    ]);
  });

  test('says new_column for a condition that reads a column the change adds', () => {
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('number', 'text'), columnOf('region', 'text')])
    ]);
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('id'), attnum: 1 }
    };
    const { head, change } = headWithCondition(1);

    expect(ask([added, change], deployed, head).map(unaskedOf)).toEqual([
      ['new_column', 'id is new in this change']
    ]);
  });

  test('says new_column for an expression that reads a column the change adds', () => {
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('number', 'text')])
    ]);
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('region', 'text'), attnum: 3 }
    };
    const { head, change } = headWithExpression();

    expect(ask([added, change], deployed, head).map(unaskedOf)).toEqual([
      ['new_column', 'region is new in this change']
    ]);
  });

  test('says not_same for an expression that reads a column the change gives another type', () => {
    const rewritten: Change = {
      type: 'column-changed',
      table: at('orders'),
      column: { name: 'region' },
      fields: { type: { before: 'integer', after: 'text' } }
    };
    const { head, change } = headWithExpression();

    expect(ask([rewritten, change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', "orders.region's type changes in this change"]
    ]);
  });

  test('reads every column for a reference to the whole row', () => {
    const { index, change } = uniqueIndex([0], { expressionsStored: 'x' });
    const head = headWith(
      { index },
      keysOf(1, { expressions: wholeRow() }),
      at('orders'),
      undefined,
      {
        keys: ['lower((orders.*)::text)'],
        references: [LOWER]
      }
    );

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([
      { reads: ['id', 'number', 'region'], unasked: null }
    ]);
  });

  test('says new_column, naming the first, for a whole-row reference when the change adds a column', () => {
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('number', 'text')])
    ]);
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('region', 'text'), attnum: 3 }
    };
    const { index, change } = uniqueIndex([0], { expressionsStored: 'x' });
    const head = headWith(
      { index },
      keysOf(1, { expressions: wholeRow() }),
      at('orders'),
      undefined,
      {
        keys: ['lower((orders.*)::text)'],
        references: [LOWER]
      }
    );

    expect(ask([added, change], deployed, head).map(unaskedOf)).toEqual([
      ['new_column', 'region is new in this change']
    ]);
  });

  test('says not_same for an expression whose stored tree could not be read', () => {
    const { head, change } = headWithExpression({ expressions: { problem: 'no node FOO' } });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key could not be read']
    ]);
  });

  test('says not_same for an expression place whose stored expressions are missing, never counted with no references', () => {
    const { head, change } = headWithExpression({ expressions: null });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key could not be read']
    ]);
  });

  test('says not_same for a condition whose stored tree could not be read', () => {
    const { head, change } = headWithCondition(1, { predicate: { problem: 'no node FOO' } });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the condition of orders_number_key could not be read']
    ]);
  });

  test('says not_same for an expression that holds an id the head’s identities could not name', () => {
    // The function 871 is in the tree, and named by no identity the snapshot read
    const unnamed = storedTreeOf(
      `({FUNCEXPR :funcid 871 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 ` +
        `:funccollid 100 :inputcollid 100 :args (${variable(3)}) :location -1})`
    );
    const { head, change } = headWithExpression({ expressions: unnamed });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key could not be read']
    ]);
  });

  test('says not_same for a condition that holds an id the head’s identities named only as a problem', () => {
    const problem = new Map<number, IdentityResult>([[521, { problem: 'not read: 521' }]]);
    const { head, change } = headWithCondition(1);
    const { names } = head.identities;
    const named: Snapshot = {
      ...head,
      identities: { ...head.identities, names: { ...names, operator: problem } }
    };

    expect(ask([change], DEPLOYED_ORDERS, named).map(unaskedOf)).toEqual([
      ['not_same', 'the condition of orders_number_key could not be read']
    ]);
  });

  test('says not_same for an expression place the replay printed no text for', () => {
    const { head, change } = headWithExpression({}, { keys: [null, null] });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key could not be read']
    ]);
  });

  test('says not_same for a condition the replay printed no text for', () => {
    const { head, change } = headWithCondition(1, {}, { predicate: null });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the condition of orders_number_key could not be read']
    ]);
  });

  test('says not_same, as for an unreadable tree, for an expression whose print is no one expression', () => {
    const { head, change } = headWithExpression({}, { keys: [null, 'lower(region); COMMIT'] });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key could not be read']
    ]);
  });

  test('says not_same, as for an unreadable tree, for a condition that calls a function the tree does not refer to', () => {
    const { head, change } = headWithCondition(1, {}, { predicate: 'pg_sleep(9) IS NULL' });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the condition of orders_number_key could not be read']
    ]);
  });

  test('says not_same for an expression that reads a column the head does not hold', () => {
    const { head, change } = headWithExpression({ expressions: lowerOf(9) });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key reads a column the head does not hold']
    ]);
  });

  test('says not_same for an expression whose variable has no attribute number', () => {
    const odd = storedTreeOf(
      `({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 ` +
        `:funccollid 100 :inputcollid 100 :args ({VAR :varno 1 :varattno x :vartype 25 :vartypmod -1 ` +
        `:varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 :location -1}) ` +
        `:location -1})`
    );
    const { head, change } = headWithExpression({ expressions: odd });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the expression of orders_number_key could not be read']
    ]);
  });

  test('names a class of an expression place that could not be named by the print', () => {
    const { head, change } = headWithExpression({ operatorClasses: [TEXT_OPS, UNNAMED] });

    expect(ask([change], DEPLOYED_ORDERS, head).map(unaskedOf)).toEqual([
      ['not_same', 'the operator class of the expression lower(region) could not be named']
    ]);
  });

  test('asks nothing of an exclusion constraint over an expression either', () => {
    const { constraint, change } = keyAdded('exclusion', [0]);

    expect(ask([change], DEPLOYED_ORDERS, headWith({ constraint }, keysOf(1)))).toEqual([]);
  });

  test('asks for the expression of a unique key added as a constraint from the index behind it', () => {
    const { constraint, change } = keyAdded('unique', [0]);
    const head = headWith(
      { constraint },
      keysOf(1, { expressions: lowerOf(3) }),
      at('orders'),
      undefined,
      {
        keys: ['lower(region)'],
        references: [LOWER]
      }
    );

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([
      { columns: [keyExpression('lower(region)')], references: [LOWER], reads: ['region'] }
    ]);
  });
});

// A partition of a table, as the deployed commit's database holds it
function partitionOf(oid: number, name: string, parent: string, parentOid: number) {
  return tableOf(oid, name, [columnOf('id'), columnOf('kind')], {
    partitionOf: { oid: parentOid, namespace: 'public', name: parent, bound: 'DEFAULT' }
  });
}

// The database the deployed commit's migrations make for what a drop loses: `orders` with a column
// each of the kinds a drop is asked of, a partitioned `events` with partitions `events_a` and
// `events_b`, `events_b` itself partitioned into `events_b1`, and `ip`, a plain table
const DEPLOYED_DROPS: Snapshot = snapshotOf([
  tableOf(1, 'orders', [columnOf('nickname'), columnOf('status'), columnOf('total')]),
  tableOf(2, 'events', [columnOf('id'), columnOf('kind')], { kind: 'partitioned' }),
  partitionOf(3, 'events_a', 'events', 2),
  {
    ...partitionOf(4, 'events_b', 'events', 2),
    kind: 'partitioned'
  },
  partitionOf(5, 'events_b1', 'events_b', 4),
  tableOf(6, 'ip', [columnOf('id'), columnOf('v')])
]);

// A column the change drops, or the table's whole drop
function removed(table: TableName, name: string, parts: Partial<SnapshotColumn> = {}): Change {
  return { type: 'column-removed', table, column: { ...column(name), ...parts } };
}

// A table the change drops, with the partitioned table it was a partition of when it was one
function tableRemoved(table: TableName, parent?: TableName): Change {
  return {
    type: 'table-removed',
    table,
    tableKind: 'table',
    ...(parent === undefined ? {} : { parent })
  };
}

// A partition the change detaches, by its later name, from the table it was a partition of
function detached(table: TableName, parent: TableName): Change {
  return { type: 'partition-detached', table, parent };
}

describe('questionsOf, what a drop loses', () => {
  test('asks for the rows that hold a value in a column the change drops', () => {
    const changes = [removed(at('orders'), 'nickname')];

    expect(ask(changes, DEPLOYED_DROPS)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        column: 'nickname',
        counted: 'value',
        nameInTarget: null,
        detached: []
      }
    ]);
  });

  test('asks for the rows that hold a value in a column dropped and added again, by the old column', () => {
    const changes: Change[] = [
      removed(at('orders'), 'status'),
      { type: 'column-added', table: at('orders'), column: column('status', 'text') }
    ];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions).toEqual([
      {
        finding: 0,
        table: at('orders'),
        column: 'status',
        counted: 'value',
        nameInTarget: null,
        detached: []
      }
    ]);
    expect(findingsOf(changes).map(({ code }) => code)).toEqual(['column-replaced']);
  });

  test('asks for every row of a table the change drops', () => {
    const changes = [tableRemoved(at('orders'))];

    expect(ask(changes, DEPLOYED_DROPS)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        column: null,
        counted: 'all',
        dropped: true,
        nameInTarget: null,
        detached: []
      }
    ]);
  });

  test('asks for a plain table with inheritance children as any other: its own rows are decided later', () => {
    expect(ask([tableRemoved(at('ip'))], DEPLOYED_DROPS)).toMatchObject([
      { table: at('ip'), counted: 'all', detached: [] }
    ]);
  });

  test('asks nothing of a virtual column the change drops, which stores nothing', () => {
    const changes = [
      removed(at('orders'), 'total', { generatedKind: 'virtual', generated: '(1)' })
    ];

    expect(ask(changes, DEPLOYED_DROPS)).toEqual([]);
  });

  test('asks about a stored generated column the change drops, as it holds values', () => {
    const changes = [removed(at('orders'), 'total', { generatedKind: 'stored', generated: '(1)' })];

    expect(ask(changes, DEPLOYED_DROPS)).toMatchObject([{ counted: 'value', column: 'total' }]);
  });

  test('asks nothing of a column the deployed commit’s table does not have', () => {
    expect(ask([removed(at('orders'), 'missing')], DEPLOYED_DROPS)).toEqual([]);
  });

  test('asks nothing of a table, or a column of a table, the deployed commit’s database does not have', () => {
    const changes = [removed(at('invoices'), 'nickname'), tableRemoved(at('invoices'))];

    expect(ask(changes, DEPLOYED_DROPS)).toEqual([]);
  });

  test('walks the table of a dropped column back through a rename, naming it in the target', () => {
    const changes: Change[] = [
      { type: 'table-renamed', before: at('orders'), after: at('purchases') },
      removed(at('purchases'), 'nickname')
    ];

    expect(ask(changes, DEPLOYED_DROPS)).toMatchObject([
      {
        finding: 1,
        table: at('orders'),
        column: 'nickname',
        counted: 'value',
        nameInTarget: 'public.orders.nickname'
      }
    ]);
  });

  test('walks the table of a dropped column back through a move to another schema', () => {
    const changes: Change[] = [
      { type: 'table-moved', before: at('orders'), after: at('orders', 'archive') },
      removed(at('orders', 'archive'), 'nickname')
    ];

    expect(ask(changes, DEPLOYED_DROPS)).toMatchObject([
      { table: at('orders'), column: 'nickname', nameInTarget: 'public.orders.nickname' }
    ]);
  });

  test('never follows a column renamed into the dropped column’s name', () => {
    const changes: Change[] = [
      removed(at('orders'), 'nickname'),
      {
        type: 'column-renamed',
        table: at('orders'),
        attnum: 2,
        before: 'status',
        after: 'nickname'
      }
    ];

    expect(ask(changes, DEPLOYED_DROPS)).toMatchObject([
      { counted: 'value', column: 'nickname', nameInTarget: null }
    ]);
  });

  test('names a dropped table as the removal does, never walked back: a table renamed into its name is another', () => {
    const changes: Change[] = [
      tableRemoved(at('orders')),
      { type: 'table-renamed', before: at('ip'), after: at('orders') }
    ];

    expect(ask(changes, DEPLOYED_DROPS)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        column: null,
        counted: 'all',
        dropped: true,
        nameInTarget: null,
        detached: []
      }
    ]);
  });

  test('asks nothing of a table dropped under a name the deployed commit’s database lacks', () => {
    const changes: Change[] = [
      { type: 'table-renamed', before: at('orders'), after: at('purchases') },
      tableRemoved(at('purchases'))
    ];

    expect(ask(changes, DEPLOYED_DROPS)).toEqual([]);
  });

  test('asks one question for a partitioned table the change drops, none for the partitions it takes with it, at any depth', () => {
    const changes = [
      tableRemoved(at('events')),
      tableRemoved(at('events_a'), at('events')),
      tableRemoved(at('events_b'), at('events')),
      tableRemoved(at('events_b1'), at('events_b'))
    ];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions.map(({ finding, table }) => [finding, table.name])).toEqual([[0, 'events']]);
  });

  test('asks its own question for a partition dropped alone, its partitioned table kept', () => {
    const changes = [tableRemoved(at('events_a'), at('events')), tableRemoved(at('ip'))];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions.map(({ finding, table }) => [finding, table.name])).toEqual([
      [0, 'events_a'],
      [1, 'ip']
    ]);
  });

  test('names the partitions the change detaches under the one question of a partitioned table, at any depth', () => {
    const changes = [
      detached(at('events_a'), at('events')),
      detached(at('events_b1'), at('events_b')),
      tableRemoved(at('events')),
      tableRemoved(at('events_b'), at('events'))
    ];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions.map((question) => isDropQuestion(question) && question.detached)).toEqual([
      [at('events_a'), at('events_b1')]
    ]);
  });

  test('leaves out of a dropped column’s count the partitions the change drops as tables, at any depth, and asks the one question of the table they go with', () => {
    const changes = [
      removed(at('events'), 'kind'),
      tableRemoved(at('events_b'), at('events')),
      tableRemoved(at('events_b1'), at('events_b'))
    ];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions.map((question) => isDropQuestion(question) && question.detached)).toEqual([
      [at('events_b'), at('events_b1')],
      []
    ]);
    expect(questions.map(({ table }) => table.name)).toEqual(['events', 'events_b']);
  });

  test('counts a partition the change drops as a table in the sum of its dropped parent, with no line of its own', () => {
    const changes = [tableRemoved(at('events')), tableRemoved(at('events_b'), at('events'))];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions.map((question) => isDropQuestion(question) && question.detached)).toEqual([
      []
    ]);
  });

  test('leaves out of a dropped column’s count only the partitions dropped under its own table', () => {
    const changes = [removed(at('events'), 'kind'), tableRemoved(at('orders'), at('other'))];

    expect(ask(changes, DEPLOYED_DROPS)).toMatchObject([
      { counted: 'value', table: at('events'), detached: [] },
      { counted: 'all', table: at('orders'), detached: [] }
    ]);
  });

  test('names a partition detached by its name on the target, walked back through a rename', () => {
    const changes = [
      { type: 'table-renamed' as const, before: at('events_a'), after: at('events_first') },
      detached(at('events_first'), at('events')),
      removed(at('events'), 'kind')
    ];

    const questions = ask(changes, DEPLOYED_DROPS);

    expect(questions).toMatchObject([{ counted: 'value', detached: [at('events_a')] }]);
  });

  test('leaves the partitions detached from another table out of a table’s list', () => {
    const changes = [detached(at('x'), at('orders')), tableRemoved(at('events'))];

    expect(ask(changes, DEPLOYED_DROPS)).toMatchObject([{ table: at('events'), detached: [] }]);
  });

  test('asks one question for each finding, by the finding’s place, with the NOT NULL ones', () => {
    const changes = [
      madeNotNull(at('orders'), 'status'),
      removed(at('orders'), 'nickname'),
      tableRemoved(at('ip'))
    ];

    expect(ask(changes, DEPLOYED_DROPS).map(({ finding, counted }) => [finding, counted])).toEqual([
      [0, 'null'],
      [1, 'value'],
      [2, 'all']
    ]);
  });
});

// The check `id > 5` of the head's `orders`, as its `constraint-added` change and the head hold it
// (`orders_id_check`, over the column at attnum 1), or what else the parts say of the constraint;
// `printed` is what the replay made of it, and `tree` what it stored (`id > 5` unless given)
function checkAdded(
  parts: Partial<SnapshotConstraint> = {},
  printed: { check: string | null; references: PrintedReference[] } = {
    check: 'id > 5',
    references: [GREATER_THAN]
  },
  table: TableName = at('orders'),
  tree: StoredTree = greaterThan5(1)
): { head: Snapshot; change: Change } {
  // 1. The constraint, and the head's `orders` that holds it with the print and the stored tree
  const held = constraintOf('orders_id_check', 'CHECK ((id > 5))', {
    kind: 'check',
    columns: [1],
    ...parts
  });
  const base = headWith({ index: indexOf('x', 'CREATE INDEX …') }, keysOf(1));
  const orders = tableOf(2, table.name, [columnOf('id'), columnOf('region', 'text')], {
    namespace: table.namespace,
    constraints: [held],
    trees: {
      ...NO_TREES,
      constraints: [
        {
          name: held.name,
          period: false,
          check: tree,
          referencedColumns: [],
          backing: null,
          primaryForeignEquality: [],
          primaryEquality: [],
          foreignEquality: [],
          exclusion: [],
          printed: { check: printed.check, equality: [], references: printed.references }
        }
      ]
    }
  });

  // 2. The head, with the identities that name the tree's operator and types
  return {
    head: { ...base, tables: [orders] },
    change: { type: 'constraint-added', table, constraint: held }
  };
}

// The check `<a column> > <another>` as a check stores its expression: it reads two columns
function binary(first: number, second: number): StoredTree {
  return storedTreeOf(
    `{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ` +
      `:args (${variable(first, 23, 0)} ${variable(second, 23, 0)}) :location -1}`
  );
}

// The check `true` as a check stores its expression: a constant, which reads no column
function constantTrue(): StoredTree {
  return storedTreeOf(
    `{CONST :consttype 16 :consttypmod -1 :constcollid 0 :constlen 1 :constbyval true ` +
      `:constisnull false :location -1 :constvalue 1 [ 1 0 0 0 0 0 0 0 ]}`
  );
}

// Whether a question is about a check
function isCheck(question: RowQuestion): boolean {
  return question.counted === 'failing_check';
}

// The check question of a finding, its reason apart, or null for one asked
function checkUnaskedOf(question: RowQuestion | undefined): [string, string] | null {
  return question?.counted === 'failing_check' && question.unasked !== null
    ? [question.unasked.reason, plain(question.unasked.problem)]
    : null;
}

describe('questionsOf, the rows a check would refuse (as of 2026-12-12)', () => {
  test('asks for a check added, by the head’s print, what it refers to and the columns it reads', () => {
    const { head, change } = checkAdded();

    expect(ask([change], DEPLOYED_ORDERS, head)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        nameInTarget: null,
        counted: 'failing_check',
        constraint: 'orders_id_check',
        expression: 'id > 5',
        references: [GREATER_THAN],
        reads: ['id'],
        noInherit: false,
        alias: 'orders',
        unasked: null
      }
    ]);
  });

  test.each([
    ['validated', { validated: false }, { validated: true }],
    ['enforced', { enforced: false }, { enforced: true }]
  ] as const)('asks for a check %s', (field, from, to) => {
    const { head } = checkAdded();
    const kept = constraintOf('orders_id_check', 'CHECK ((id > 5))', { kind: 'check' });
    const change: Change = {
      type: 'constraint-changed',
      table: at('orders'),
      before: { ...kept, ...from },
      after: { ...kept, ...to },
      fields: [field]
    };

    expect(
      ask([change], DEPLOYED_ORDERS, head).map(({ finding, counted }) => [finding, counted])
    ).toEqual([[0, 'failing_check']]);
  });

  test.each(REPLACED_STATES)(
    'asks for a check replaced by a rule that is %s: %p',
    (_, parts, asks) => {
      const { head } = checkAdded();
      const kept = constraintOf('orders_id_check', 'CHECK ((id > 5))', { kind: 'check' });
      const changes = [replaced(kept, parts)];

      const questions = ask(changes, DEPLOYED_ORDERS, head).filter(isCheck);

      // The finding is the replaced rule's, whose facts say what it checks
      expect(findingsOf(changes).map(({ code }) => code)).toEqual(['constraint-replaced']);
      expect(questions.map(({ counted }) => counted)).toEqual(askedOf(asks, 'failing_check'));
      expect(questions).toMatchObject(
        askedOf(asks, 'failing_check').map(() => ({
          finding: 0,
          constraint: 'orders_id_check',
          expression: 'id > 5',
          unasked: null
        }))
      );
    }
  );

  test('asks nothing of a check added NOT VALID or NOT ENFORCED, which checks no row', () => {
    const notValid = checkAdded({ validated: false });
    const notEnforced = checkAdded({ enforced: false });

    expect(ask([notValid.change], DEPLOYED_ORDERS, notValid.head)).toEqual([]);
    expect(ask([notEnforced.change], DEPLOYED_ORDERS, notEnforced.head)).toEqual([]);
  });

  test('asks nothing of a check on a table the change adds, or the deployed commit lacks', () => {
    const { head, change } = checkAdded({}, undefined, at('invoices'));
    const added: Change = { type: 'table-added', table: at('invoices'), tableKind: 'table' };

    expect(ask([added, change], DEPLOYED_ORDERS, head)).toEqual([]);
    expect(ask([change], DEPLOYED_ORDERS, head)).toEqual([]);
  });

  test('asks for the check of a NO INHERIT constraint as one that reads the table alone', () => {
    const { head, change } = checkAdded({ noInherit: true });

    expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([{ noInherit: true }]);
  });

  test('asks for a table renamed in the same change under its earlier name, read as the head’s', () => {
    const deployed = snapshotOf([tableOf(1, 'old_orders', [columnOf('id')])]);
    const { head, change } = checkAdded();
    const renamed: Change = {
      type: 'table-renamed',
      before: at('old_orders'),
      after: at('orders')
    };

    expect(ask([renamed, change], deployed, head)).toMatchObject([
      { table: at('old_orders'), nameInTarget: 'public.old_orders', alias: 'orders' }
    ]);
  });

  test('says renamed for a column the check reads that the change renames', () => {
    const renamed: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 1,
      before: 'ident',
      after: 'id'
    };
    const deployed = snapshotOf([tableOf(1, 'orders', [columnOf('ident')])]);
    const { head, change } = checkAdded();

    const questions = ask([renamed, change], deployed, head);

    expect(questions.map(checkUnaskedOf)).toEqual([
      ['renamed', 'id is renamed in this change, and the check reads it by its new name']
    ]);
  });

  test('says new_column for a column the check reads that the change adds', () => {
    const deployed = snapshotOf([tableOf(1, 'orders', [columnOf('region', 'text')])]);
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('id'), attnum: 1 }
    };
    const { head, change } = checkAdded();

    const questions = ask([added, change], deployed, head);

    expect(questions.map(checkUnaskedOf)).toEqual([['new_column', 'id is new in this change']]);
  });

  test.each([
    [
      'type',
      { type: { before: 'integer', after: 'text' } },
      "orders.id's type changes in this change"
    ],
    [
      'generation expression',
      { generated: { before: '(a + 1)', after: '(a + 2)' } },
      "orders.id's generation expression changes in this change"
    ]
  ] as const)('says not_same for a column the check reads whose %s changes', (_, fields, said) => {
    const rewritten: Change = {
      type: 'column-changed',
      table: at('orders'),
      column: { name: 'id' },
      fields
    };
    const { head, change } = checkAdded();

    const questions = ask([rewritten, change], DEPLOYED_ORDERS, head);

    expect(questions.map(checkUnaskedOf)).toEqual([['not_same', said]]);
  });

  test('says not_same for a check the head’s snapshot does not hold', () => {
    const { head, change } = checkAdded();
    const without = {
      ...head,
      tables: head.tables.map((table) => ({ ...table, constraints: [] }))
    };

    expect(ask([change], DEPLOYED_ORDERS, without).map(checkUnaskedOf)).toEqual([
      ['not_same', "orders_id_check is not in the head's snapshot"]
    ]);
  });

  test('says not_same for a check whose print could not be read', () => {
    const { head, change } = checkAdded({}, { check: null, references: [] });

    expect(ask([change], DEPLOYED_ORDERS, head).map(checkUnaskedOf)).toEqual([
      ['not_same', 'the check of orders_id_check could not be read']
    ]);
  });

  test('says not_same, as for an unreadable print, for a check whose print holds a second statement', () => {
    const { head, change } = checkAdded(
      {},
      { check: 'id > 5); COMMIT; SELECT (true', references: [GREATER_THAN] }
    );

    expect(ask([change], DEPLOYED_ORDERS, head).map(checkUnaskedOf)).toEqual([
      ['not_same', 'the check of orders_id_check could not be read']
    ]);
  });

  test('says not_same for a check whose stored tree could not be read', () => {
    const { head, change } = checkAdded({}, undefined, at('orders'), { problem: 'no node FOO' });

    expect(ask([change], DEPLOYED_ORDERS, head).map(checkUnaskedOf)).toEqual([
      ['not_same', 'the check of orders_id_check could not be read']
    ]);
  });

  test('says not_same for a check whose tree holds an id the head’s identities could not name', () => {
    // The operator 522 is in the tree, and named by no identity the snapshot read
    const unnamed = storedTreeOf(
      `{OPEXPR :opno 522 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ` +
        `:args (${variable(1, 23, 0)} ${variable(1, 23, 0)}) :location -1}`
    );
    const { head, change } = checkAdded({}, undefined, at('orders'), unnamed);

    expect(ask([change], DEPLOYED_ORDERS, head).map(checkUnaskedOf)).toEqual([
      ['not_same', 'the check of orders_id_check could not be read']
    ]);
  });

  test('says new_column for a column the change adds, though the target has a column of its name', () => {
    // The target's `id` is another column: the change drops or renames it, and adds this one
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('id'), attnum: 1 }
    };
    const { head, change } = checkAdded();

    const questions = ask([added, change], DEPLOYED_ORDERS, head);

    expect(questions.map(checkUnaskedOf)).toEqual([['new_column', 'id is new in this change']]);
  });

  test('says new_column for a column the target lacks, though no change of the diff adds it', () => {
    const deployed = snapshotOf([tableOf(1, 'orders', [columnOf('region', 'text')])]);
    const { head, change } = checkAdded();

    const questions = ask([change], deployed, head);

    expect(questions.map(checkUnaskedOf)).toEqual([['new_column', 'id is new in this change']]);
  });

  test.each([
    [
      'made again as the same rule',
      (kept: SnapshotConstraint): Change[] => [
        { type: 'constraint-made-again', table: at('orders'), before: kept, after: kept }
      ]
    ],
    [
      'retyped',
      (kept: SnapshotConstraint): Change[] => [
        {
          type: 'constraint-changed',
          table: at('orders'),
          before: kept,
          after: { ...kept, definition: 'CHECK ((id > 6))' },
          fields: ['check'],
          retyped: true
        }
      ]
    ],
    [
      'added NOT VALID',
      (kept: SnapshotConstraint): Change[] => [
        {
          type: 'constraint-added',
          table: at('orders'),
          constraint: { ...kept, validated: false }
        }
      ]
    ],
    [
      'added NOT ENFORCED',
      (kept: SnapshotConstraint): Change[] => [
        {
          type: 'constraint-added',
          table: at('orders'),
          constraint: { ...kept, validated: false, enforced: false }
        }
      ]
    ],
    [
      'an exclusion constraint',
      (kept: SnapshotConstraint): Change[] => [
        {
          type: 'constraint-added',
          table: at('orders'),
          constraint: { ...kept, kind: 'exclusion' }
        }
      ]
    ],
    [
      'an exclusion constraint replaced',
      (kept: SnapshotConstraint): Change[] => [replaced({ ...kept, kind: 'exclusion' })]
    ],
    [
      'a foreign key',
      (kept: SnapshotConstraint): Change[] => [
        {
          type: 'constraint-added',
          table: at('orders'),
          constraint: {
            ...kept,
            kind: 'foreign-key',
            references: {
              tableOid: 9,
              namespace: 'public',
              name: 'customers',
              columns: [1],
              columnNames: ['id'],
              onUpdate: 'no action',
              onDelete: 'no action',
              onDeleteColumns: [],
              onDeleteColumnNames: [],
              match: 'simple'
            }
          }
        }
      ]
    ]
  ])('asks nothing of %s, though the head holds the check’s print', (_, changesOf) => {
    const { head } = checkAdded();
    const kept = constraintOf('orders_id_check', 'CHECK ((id > 5))', { kind: 'check' });

    expect(ask(changesOf(kept), DEPLOYED_ORDERS, head).filter(isCheck)).toEqual([]);
  });

  test.each([
    ['two columns', binary(1, 2), ['id', 'region']],
    ['none', constantTrue(), []],
    ['the whole row', wholeRow(), ['id', 'region']]
  ])(
    'asks the check that reads %s with the columns it reads, by the target’s names',
    (_, tree, reads) => {
      const { head, change } = checkAdded({}, undefined, at('orders'), tree);

      expect(ask([change], DEPLOYED_ORDERS, head)).toMatchObject([{ reads, unasked: null }]);
    }
  );
});

// The equality of `integer = integer`, as the head prints the operator the key compares with
const INTEGER_EQUALS: PrintedReference = {
  catalog: 'operator',
  schema: 'pg_catalog',
  name: '=',
  signature: 'pg_catalog.=(integer,integer)',
  candidates: null
};

// What the head's snapshot says of the equality of an integer column that points at an integer key:
// the types on each side and the operator, `pg_catalog.=`
const INTEGER_EQUALITY: PrintedEquality = {
  referenced: 'integer',
  referencing: 'integer',
  operator: { schema: 'pg_catalog', name: '=' }
};

// The database the deployed commit's migrations make: `orders` with the column the key is on, and
// the `customers` it points at
const DEPLOYED_KEYS: Snapshot = snapshotOf([
  tableOf(1, 'orders', [columnOf('id'), columnOf('customer_id')]),
  tableOf(2, 'customers', [columnOf('id')])
]);

// The foreign key `orders_customer_id_fkey` of the head's `orders` (its `customer_id`, attnum 2) to
// `customers (id)`, as its `constraint-added` change and the head hold it, or what else the parts
// say of the constraint, its reference, its print and the table it points at
function keyPointing(
  parts: {
    constraint?: Partial<SnapshotConstraint>;
    match?: 'simple' | 'full' | 'partial';
    equality?: PrintedEquality[];
    references?: PrintedReference[];
    period?: boolean;
    pointsAt?: string;
    schema?: string;
    columns?: SnapshotColumn[];
  } = {}
): { head: Snapshot; held: SnapshotConstraint; change: Change } {
  // 1. The constraint, with the table it points at
  const pointsAt = parts.pointsAt ?? 'customers';
  const schema = parts.schema ?? 'public';
  const held = constraintOf('orders_customer_id_fkey', 'FOREIGN KEY (customer_id) …', {
    kind: 'foreign-key',
    columns: [2],
    references: {
      tableOid: 2,
      namespace: schema,
      name: pointsAt,
      columns: [1],
      columnNames: ['id'],
      onUpdate: 'no action',
      onDelete: 'no action',
      onDeleteColumns: [],
      onDeleteColumnNames: [],
      match: parts.match ?? 'simple'
    },
    ...parts.constraint
  });

  // 2. The head's two tables, the first with the key's print and what it refers to
  const orders = tableOf(1, 'orders', [columnOf('id'), columnOf('customer_id')], {
    constraints: [held],
    trees: {
      ...NO_TREES,
      constraints: [
        {
          name: held.name,
          period: parts.period ?? false,
          check: null,
          referencedColumns: ['id'],
          backing: null,
          primaryForeignEquality: [],
          primaryEquality: [],
          foreignEquality: [],
          exclusion: [],
          printed: {
            check: null,
            equality: parts.equality ?? [INTEGER_EQUALITY],
            references: parts.references ?? [INTEGER_EQUALS]
          }
        }
      ]
    }
  });
  const pointed = tableOf(2, pointsAt, parts.columns ?? [columnOf('id')], { namespace: schema });
  return {
    head: snapshotOf([orders, pointed]),
    held,
    change: { type: 'constraint-added', table: at('orders'), constraint: held }
  };
}

// The foreign key question of a finding, its reason apart, or null for one asked
function keyUnaskedOf(question: RowQuestion | undefined): [string, string] | null {
  return question?.counted === 'orphan' && question.unasked !== null
    ? [question.unasked.reason, plain(question.unasked.problem)]
    : null;
}

describe('questionsOf, the rows a foreign key would refuse (as of 2026-12-12)', () => {
  test('asks for a key added, by the columns of both tables and the equality of each', () => {
    const { head, change } = keyPointing();

    expect(ask([change], DEPLOYED_KEYS, head)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        nameInTarget: null,
        counted: 'orphan',
        constraint: 'orders_customer_id_fkey',
        columns: ['customer_id'],
        match: 'simple',
        referenced: {
          added: false,
          table: at('customers'),
          compared: true,
          equalities: [
            {
              column: 'id',
              operator: { schema: 'pg_catalog', name: '=' },
              referencedType: 'integer',
              referencingType: 'integer'
            }
          ]
        },
        references: [INTEGER_EQUALS],
        unasked: null
      }
    ]);
  });

  // The finding code each move of a foreign key gives, the changes that give it, and whether the
  // code asks for the key's rows: only a key the statement checks (added valid, validated,
  // enforced, or replaced by a validated, enforced rule) does; one added or replaced NOT VALID or
  // NOT ENFORCED, made again, retyped, moved to NOT VALID or NOT ENFORCED, or added over columns the
  // change adds, checks no row already there
  test.each<[string, boolean, (held: SnapshotConstraint) => Change[]]>([
    [
      'constraint-added',
      true,
      (held) => [{ type: 'constraint-added', table: at('orders'), constraint: held }]
    ],
    [
      'constraint-validated',
      true,
      (held) => [
        {
          type: 'constraint-changed',
          table: at('orders'),
          before: { ...held, validated: false },
          after: held,
          fields: ['validated']
        }
      ]
    ],
    [
      'constraint-enforced',
      true,
      (held) => [
        {
          type: 'constraint-changed',
          table: at('orders'),
          before: { ...held, validated: false, enforced: false },
          after: held,
          fields: ['validated', 'enforced']
        }
      ]
    ],
    [
      'constraint-added-not-valid',
      false,
      (held) => [
        {
          type: 'constraint-added',
          table: at('orders'),
          constraint: { ...held, validated: false }
        }
      ]
    ],
    [
      'constraint-added-not-enforced',
      false,
      (held) => [
        {
          type: 'constraint-added',
          table: at('orders'),
          constraint: { ...held, validated: false, enforced: false }
        }
      ]
    ],
    [
      'constraint-added-on-new-columns',
      false,
      (held) => [
        {
          type: 'column-added',
          table: at('orders'),
          column: { ...column('customer_id'), attnum: 2 }
        },
        { type: 'constraint-added', table: at('orders'), constraint: held }
      ]
    ],
    [
      'constraint-made-again',
      false,
      (held) => [{ type: 'constraint-made-again', table: at('orders'), before: held, after: held }]
    ],
    [
      'constraint-retyped',
      false,
      (held) => [
        {
          type: 'constraint-changed',
          table: at('orders'),
          before: held,
          after: { ...held, definition: 'FOREIGN KEY (id) …' },
          fields: ['definition'],
          retyped: true
        }
      ]
    ],
    // A rule replaced by one that is validated and enforced checks every row: asked; by one that is
    // NOT VALID or NOT ENFORCED (its facts say so) checks none: not asked
    ['constraint-replaced', true, (held) => [replaced(held, { definition: 'FOREIGN KEY (id) …' })]],
    [
      'constraint-replaced',
      false,
      (held) => [replaced(held, { definition: 'FOREIGN KEY (id) …', validated: false })]
    ],
    [
      'constraint-replaced',
      false,
      (held) => [
        replaced(held, { definition: 'FOREIGN KEY (id) …', validated: false, enforced: false })
      ]
    ],
    [
      'constraint-not-valid',
      false,
      (held) => [
        {
          type: 'constraint-changed',
          table: at('orders'),
          before: held,
          after: { ...held, validated: false },
          fields: ['validated']
        }
      ]
    ],
    [
      'constraint-not-enforced',
      false,
      (held) => [
        {
          type: 'constraint-changed',
          table: at('orders'),
          before: held,
          after: { ...held, validated: false, enforced: false },
          fields: ['validated', 'enforced']
        }
      ]
    ]
  ])('a foreign key’s finding %s asks: %p', (code, asks, changesOf) => {
    const { head, held } = keyPointing();
    const changes = changesOf(held);

    // The changes give the finding the test is about, and the question is asked of that finding
    // alone, by its place among the findings
    const { place, asked, expected } = foreignKeyPlaces(changes, code, asks, DEPLOYED_KEYS, head);

    expect(place).toBeGreaterThanOrEqual(0);
    expect(asked).toEqual(expected);
  });

  test('asks nothing of a key on a table the change adds, or the deployed commit lacks', () => {
    const { head, change } = keyPointing();
    const added: Change = { type: 'table-added', table: at('orders'), tableKind: 'table' };

    expect(ask([added, change], DEPLOYED_KEYS, head)).toEqual([]);
    expect(ask([change], snapshotOf([]), head)).toEqual([]);
  });

  test('counts the rows with a key for a table the change adds, as it has no row to compare', () => {
    const { head, change } = keyPointing();
    const added: Change = { type: 'table-added', table: at('customers'), tableKind: 'table' };
    const deployed = snapshotOf([tableOf(1, 'orders', [columnOf('id'), columnOf('customer_id')])]);

    expect(ask([added, change], deployed, head)).toMatchObject([
      {
        referenced: { added: true, table: at('customers') },
        columns: ['customer_id'],
        unasked: null
      }
    ]);
  });

  test('asks for the tables and columns under the names the target has', () => {
    const renamedTable: Change = {
      type: 'table-renamed',
      before: at('clients'),
      after: at('customers')
    };
    const renamedColumn: Change = {
      type: 'column-renamed',
      table: at('orders'),
      attnum: 2,
      before: 'client_id',
      after: 'customer_id'
    };
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('client_id')]),
      tableOf(2, 'clients', [columnOf('id')])
    ]);
    const { head, change } = keyPointing();

    expect(ask([renamedTable, renamedColumn, change], deployed, head)).toMatchObject([
      { columns: ['client_id'], referenced: { added: false, table: at('clients') } }
    ]);
  });

  test('walks a referenced column the change renames back to the target’s name', () => {
    const renamed: Change = {
      type: 'column-renamed',
      table: at('customers'),
      attnum: 1,
      before: 'ident',
      after: 'id'
    };
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('customer_id')]),
      tableOf(2, 'customers', [columnOf('ident')])
    ]);
    const { head, change } = keyPointing();

    expect(ask([renamed, change], deployed, head)).toMatchObject([
      { referenced: { equalities: [{ column: 'ident' }] }, unasked: null }
    ]);
  });

  test('reads a table the gate does not compare as the target has it, by the head’s names', () => {
    const { head, change } = keyPointing({ pointsAt: 'users', schema: 'auth' });
    const deployed = snapshotOf([tableOf(1, 'orders', [columnOf('id'), columnOf('customer_id')])]);

    expect(ask([change], deployed, head)).toMatchObject([
      { referenced: { added: false, table: { namespace: 'auth', name: 'users' } }, unasked: null }
    ]);
  });

  test('says new_column for a column of the key the change adds and fills', () => {
    // A column filled by a default holds a value, which the key's rows are checked on
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: { ...column('customer_id'), attnum: 2, default: '0' }
    };
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id')]),
      tableOf(2, 'customers', [columnOf('id')])
    ]);
    const { head, change } = keyPointing();

    expect(ask([added, change], deployed, head).map(keyUnaskedOf)).toEqual([
      ['new_column', 'customer_id is new in this change']
    ]);
  });

  test('says new_column for a referenced column the target lacks', () => {
    const deployed = snapshotOf([
      tableOf(1, 'orders', [columnOf('id'), columnOf('customer_id')]),
      tableOf(2, 'customers', [columnOf('other')])
    ]);
    const { head, change } = keyPointing();

    expect(ask([change], deployed, head).map(keyUnaskedOf)).toEqual([
      ['new_column', 'id is new in this change']
    ]);
  });

  test('says not_same for a column of either table whose type the change changes', () => {
    const retyped = (table: string, name: string): Change => ({
      type: 'column-changed',
      table: at(table),
      column: { name },
      fields: { type: { before: 'integer', after: 'bigint' } }
    });
    const { head, change } = keyPointing();

    expect(
      ask([retyped('orders', 'customer_id'), change], DEPLOYED_KEYS, head).map(keyUnaskedOf)
    ).toEqual([['not_same', "orders.customer_id's type changes in this change"]]);
    expect(
      ask([retyped('customers', 'id'), change], DEPLOYED_KEYS, head).map(keyUnaskedOf)
    ).toEqual([['not_same', "customers.id's type changes in this change"]]);
  });

  test('says not_same for a key that matches partially, which no count follows', () => {
    const { head, change } = keyPointing({ match: 'partial' });

    expect(ask([change], DEPLOYED_KEYS, head).map(keyUnaskedOf)).toEqual([
      ['not_same', 'orders_customer_id_fkey matches partially, which no count follows']
    ]);
  });

  test('asks for a key MATCH FULL as such', () => {
    const { head, change } = keyPointing({ match: 'full' });

    expect(ask([change], DEPLOYED_KEYS, head)).toMatchObject([{ match: 'full', unasked: null }]);
  });

  test('says not_same for a key the head’s snapshot does not hold', () => {
    const { head, change } = keyPointing();
    const without = {
      ...head,
      tables: head.tables.map((table) => ({ ...table, constraints: [] }))
    };

    expect(ask([change], DEPLOYED_KEYS, without).map(keyUnaskedOf)).toEqual([
      ['not_same', "orders_customer_id_fkey is not in the head's snapshot"]
    ]);
  });

  test('says not_same for a key whose equality operator the snapshot has no row for', () => {
    const { head, change } = keyPointing({
      equality: [{ referenced: null, referencing: null, operator: null }]
    });

    expect(ask([change], DEPLOYED_KEYS, head).map(keyUnaskedOf)).toEqual([
      ['not_same', 'the equality of orders_customer_id_fkey could not be named']
    ]);
  });

  test.each<{ case: string; equality: PrintedEquality; references?: PrintedReference[] }>([
    {
      case: 'whose operator is none its references hold',
      equality: { ...INTEGER_EQUALITY, operator: { schema: 'public', name: '=' } }
    },
    {
      case: 'whose operator has the name of a function its references hold',
      equality: INTEGER_EQUALITY,
      references: [{ ...INTEGER_EQUALS, catalog: 'function' }]
    },
    {
      case: 'with no references',
      equality: INTEGER_EQUALITY,
      references: []
    },
    {
      case: 'whose left type is not the one its operator takes',
      equality: { ...INTEGER_EQUALITY, referenced: 'bigint' }
    },
    {
      case: 'whose right type is not the one its operator takes',
      equality: { ...INTEGER_EQUALITY, referencing: 'integer) OR (true' }
    },
    {
      case: 'whose types make the signature only when they are read as one',
      equality: { ...INTEGER_EQUALITY, referenced: 'integer,integer', referencing: null }
    },
    {
      case: 'with a type on one side alone',
      equality: { ...INTEGER_EQUALITY, referencing: null }
    }
  ])('says not_same for a key $case', ({ equality, references }) => {
    const { head, change } = keyPointing({ equality: [equality], references });

    expect(ask([change], DEPLOYED_KEYS, head).map(keyUnaskedOf)).toEqual([
      ['not_same', 'the equality of orders_customer_id_fkey could not be read']
    ]);
  });

  test('asks for a key whose operator’s schema is printed in quotes', () => {
    const operator = { schema: 'My ops', name: '==' };
    const { head, change } = keyPointing({
      equality: [{ referenced: 'bigint', referencing: 'integer', operator }],
      references: [
        INTEGER_EQUALS,
        { ...INTEGER_EQUALS, ...operator, signature: '"My ops".==(bigint,integer)' }
      ]
    });

    expect(ask([change], DEPLOYED_KEYS, head)).toMatchObject([{ unasked: null }]);
  });

  test('names the operator of a key as the snapshot names it, a pseudo-type’s too', () => {
    // The enum's operator takes no type on either side, so no type is matched, and the references
    // hold one more operator than the key's own
    const operator = { schema: 'ext', name: '==' };
    const { head, change } = keyPointing({
      equality: [{ referenced: null, referencing: null, operator }],
      references: [
        INTEGER_EQUALS,
        { ...INTEGER_EQUALS, ...operator, signature: 'ext.==(anyenum,anyenum)' }
      ]
    });

    expect(ask([change], DEPLOYED_KEYS, head)).toMatchObject([
      {
        referenced: {
          equalities: [
            {
              operator: { schema: 'ext', name: '==' },
              referencedType: null,
              referencingType: null
            }
          ]
        },
        unasked: null
      }
    ]);
  });

  test('says operator_class for a key over a period, whose ranges the gate does not compare', () => {
    // PostgreSQL 18's `PERIOD` matches by covering, where the equality it keeps is an overlap
    const { head, change } = keyPointing({ period: true });

    expect(ask([change], DEPLOYED_KEYS, head).map(keyUnaskedOf)).toEqual([
      [
        'operator_class',
        'orders.orders_customer_id_fkey is over a period, whose ranges the gate does not compare'
      ]
    ]);
  });
});

// Whether a question is about a foreign key
function isForeignKey(question: RowQuestion): boolean {
  return question.counted === 'orphan';
}

describe('questionsOf: an enum label removed (as of 2026-12-18)', () => {
  // The type ids of the head's database: the enum `mood` and its array, and the types made of it
  const MOOD = 500;
  const MOODS = 501;
  const DOMAIN = 510;
  const DOMAIN_OF_DOMAIN = 511;
  const DOMAIN_OF_ARRAY = 512;
  const ARRAY_OF_DOMAIN = 513;
  const RANGE = 520;
  const MULTIRANGE = 521;
  const COMPOSITE = 530;
  const OTHER = 540;

  // What a type of the head is, with the fields a test does not set at their plain values
  function facts(parts: Partial<TypeFacts>): TypeFacts {
    return {
      kind: 'base',
      length: -1,
      byValue: false,
      alignment: 4,
      element: null,
      baseType: null,
      subtype: null,
      rangeType: null,
      attributes: null,
      ...parts
    };
  }

  // The types of the head that reach `mood`, by their ids
  const TYPES = new Map<number, TypeFacts>([
    [MOODS, facts({ element: MOOD })],
    [DOMAIN, facts({ kind: 'domain', baseType: MOOD })],
    [DOMAIN_OF_DOMAIN, facts({ kind: 'domain', baseType: DOMAIN })],
    [DOMAIN_OF_ARRAY, facts({ kind: 'domain', baseType: MOODS })],
    [ARRAY_OF_DOMAIN, facts({ element: DOMAIN })],
    [RANGE, facts({ kind: 'range', subtype: MOOD })],
    [MULTIRANGE, facts({ kind: 'multirange', rangeType: RANGE })],
    [
      COMPOSITE,
      facts({
        kind: 'composite',
        attributes: [{ number: 1, name: 'm', type: MOOD, dropped: false, length: 4, alignment: 4 }]
      })
    ]
  ]);

  // The head: `orders` and `refunds` with the columns given, each a name and a type id, and `mood`
  // with the labels `sad` and `ok`
  function headOf(
    orders: readonly [name: string, type: number][],
    refunds: readonly [name: string, type: number][] = []
  ): Snapshot {
    const asColumns = (named: readonly [string, number][]) =>
      named.map(([name, typeOid]) => columnOf(name, 'mood', { typeOid }));
    const snapshot = snapshotOf(
      [
        tableOf(1, 'orders', asColumns(orders)),
        ...(refunds.length === 0 ? [] : [tableOf(2, 'refunds', asColumns(refunds))])
      ],
      [{ oid: MOOD, arrayOid: MOODS, namespace: 'public', name: 'mood', labels: [] }]
    );
    return { ...snapshot, identities: { ...snapshot.identities, types: TYPES } };
  }

  // The database the deployed commit made: `orders` and `refunds` with the columns named
  function deployedOf(orders: readonly string[], refunds: readonly string[] = []): Snapshot {
    return snapshotOf([
      tableOf(
        1,
        'orders',
        orders.map((name) => columnOf(name))
      ),
      ...(refunds.length === 0
        ? []
        : [
            tableOf(
              2,
              'refunds',
              refunds.map((name) => columnOf(name))
            )
          ])
    ]);
  }

  // The change that removes the label `sad` from `mood`
  const REMOVED: Change = {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'mood' },
    label: 'sad',
    index: 0
  };

  // The questions about a label of the changes given, with the one that removes `sad` first
  function labelsAsked(
    head: Snapshot,
    deployed: Snapshot,
    more: readonly Change[] = []
  ): LabelQuestion[] {
    return askAll([REMOVED, ...more], deployed, head).filter(isLabelQuestion);
  }

  test('asks the columns of the head that are of the type, an array of it or a domain over either', () => {
    const head = headOf([
      ['plain', MOOD],
      ['array', MOODS],
      ['domain', DOMAIN],
      ['domain_domain', DOMAIN_OF_DOMAIN],
      ['domain_array', DOMAIN_OF_ARRAY],
      ['array_domain', ARRAY_OF_DOMAIN],
      ['other', OTHER]
    ]);
    const deployed = deployedOf([
      'plain',
      'array',
      'domain',
      'domain_domain',
      'domain_array',
      'array_domain',
      'other'
    ]);

    expect(labelsAsked(head, deployed)).toEqual([
      {
        finding: 0,
        counted: 'label',
        enumType: { namespace: 'public', name: 'mood' },
        label: 'sad',
        nameInTarget: null,
        converted: [
          'plain',
          'array',
          'domain',
          'domain_domain',
          'domain_array',
          'array_domain'
        ].map((name) => ({ namespace: 'public', table: 'orders', column: name })),
        nested: []
      }
    ]);
  });

  test('asks the columns of every table of the head, in the head’s order', () => {
    const head = headOf([['status', MOOD]], [['tags', MOODS]]);
    const deployed = deployedOf(['status'], ['tags']);

    const [question] = labelsAsked(head, deployed);

    expect(question?.converted).toEqual([
      { namespace: 'public', table: 'orders', column: 'status' },
      { namespace: 'public', table: 'refunds', column: 'tags' }
    ]);
  });

  test('tells a column that holds the type inside a range, a multirange or a composite apart', () => {
    const head = headOf([
      ['span', RANGE],
      ['spans', MULTIRANGE],
      ['pair', COMPOSITE],
      ['status', MOOD]
    ]);
    const deployed = deployedOf(['span', 'spans', 'pair', 'status']);

    const [question] = labelsAsked(head, deployed);

    expect(question?.converted).toEqual([
      { namespace: 'public', table: 'orders', column: 'status' }
    ]);
    expect(question?.nested).toEqual([
      { namespace: 'public', table: 'orders', column: 'span', kind: 'range' },
      { namespace: 'public', table: 'orders', column: 'spans', kind: 'multirange' },
      { namespace: 'public', table: 'orders', column: 'pair', kind: 'composite' }
    ]);
  });

  test('leaves out a column the deployed commit’s database lacks, which the target does not have', () => {
    const head = headOf([
      ['status', MOOD],
      ['added', MOOD]
    ]);
    const deployed = deployedOf(['status']);

    const [question] = labelsAsked(head, deployed);

    expect(question?.converted.map(({ column }) => column)).toEqual(['status']);
  });

  test('leaves out a column the change adds, even under the name of one the target has', () => {
    const head = headOf([['status', MOOD]]);
    const deployed = deployedOf(['status']);
    const added: Change = {
      type: 'column-added',
      table: at('orders'),
      column: columnOf('status', 'mood', { typeOid: MOOD })
    };

    const [question] = labelsAsked(head, deployed, [added]);

    expect(question?.converted).toEqual([]);
  });

  test('leaves out a column the head gives another type, which nothing converts', () => {
    const head = headOf([['status', OTHER]]);
    const deployed = deployedOf(['status']);

    const [question] = labelsAsked(head, deployed);

    expect(question?.converted).toEqual([]);
  });

  test('leaves out a column the head no longer has, and a table the head no longer has', () => {
    const head = headOf([['status', MOOD]]);
    const deployed = deployedOf(['status', 'dropped'], ['tags']);

    const [question] = labelsAsked(head, deployed);

    expect(question?.converted.map(({ table, column }) => `${table}.${column}`)).toEqual([
      'orders.status'
    ]);
  });

  test('leaves out the columns of a table the change adds', () => {
    const head = headOf([['status', MOOD]]);
    const deployed = deployedOf(['other']);
    const added: Change = { type: 'table-added', table: at('orders'), tableKind: 'table' };

    const [question] = labelsAsked(head, deployed, [added]);

    expect(question?.converted).toEqual([]);
  });

  test('names a table the change renamed, and a column it renamed, as the target has them', () => {
    const head = headOf([['state', MOOD]]);
    const deployed = snapshotOf([tableOf(1, 'old_orders', [columnOf('status')])]);
    const changes: Change[] = [
      { type: 'table-renamed', before: at('old_orders'), after: at('orders') },
      { type: 'column-renamed', table: at('orders'), attnum: 1, before: 'status', after: 'state' }
    ];

    const [question] = labelsAsked(head, deployed, changes);

    expect(question?.converted).toEqual([
      { namespace: 'public', table: 'old_orders', column: 'status' }
    ]);
  });

  test('walks the type back to the name the target has when the change renames or moves it', () => {
    const head = headOf([['status', MOOD]]);
    const deployed = deployedOf(['status']);
    const renamed: Change = {
      type: 'enum-renamed',
      before: { namespace: 'public', name: 'feeling' },
      after: { namespace: 'public', name: 'mood' }
    };
    const moved: Change = {
      type: 'enum-moved',
      before: { namespace: 'old', name: 'feeling' },
      after: { namespace: 'public', name: 'mood' }
    };

    const [byRename] = labelsAsked(head, deployed, [renamed]);
    const [byMove] = labelsAsked(head, deployed, [moved]);

    expect(byRename).toMatchObject({
      enumType: { namespace: 'public', name: 'feeling' },
      nameInTarget: 'public.feeling'
    });
    expect(byMove).toMatchObject({
      enumType: { namespace: 'old', name: 'feeling' },
      nameInTarget: 'old.feeling'
    });
  });

  test('asks nothing of a type the head’s snapshot lacks, or of any other finding', () => {
    const lacking = { ...headOf([['status', MOOD]]), enums: [] };
    const other: Change = {
      type: 'enum-label-added',
      enumType: { namespace: 'public', name: 'mood' },
      label: 'new',
      index: 2,
      precededBy: 'ok'
    };

    expect(labelsAsked(lacking, deployedOf(['status']))).toEqual([]);
    expect(askAll([other], deployedOf(['status']), headOf([['status', MOOD]]))).toEqual([]);
  });

  test('gives the question the place of its finding among the findings', () => {
    const head = headOf([['status', MOOD]]);
    const deployed = deployedOf(['status']);
    const dropped: Change = {
      type: 'column-removed',
      table: at('orders'),
      column: columnOf('gone')
    };

    const places = askAll([dropped, REMOVED], deployed, head).map(({ finding }) => finding);

    expect(places.at(-1)).toBe(
      findingsOf([dropped, REMOVED]).findIndex(({ code }) => code === 'enum-label-removed')
    );
  });
});

// A column kept whose type changes, as the diff gives it, or what else the parts say
function retyped(
  table: TableName,
  name: string,
  before: string,
  after: string,
  parts: Partial<ColumnChanged> = {}
): ColumnChanged {
  return {
    type: 'column-changed',
    table,
    column: { name },
    fields: { type: { before, after } },
    notNull: false,
    ...parts
  };
}

describe('questionsOf: a narrower type (as of 2026-12-20)', () => {
  test('asks for the rows an integer type made narrower does not fit', () => {
    const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint')];

    expect(ask(changes)).toEqual([
      {
        finding: 0,
        table: at('orders'),
        column: 'paid_at',
        counted: 'not_fitting',
        narrowing: {
          kind: 'range',
          type: 'smallint',
          min: '-32768',
          max: '32767',
          rounds: false
        },
        sequence: null,
        checkedAgain: { again: [], overflows: [] },
        nameInTarget: null
      }
    ]);
  });

  test.each([
    ['bigint', 'integer', 'range'],
    ['text', 'integer', 'text'],
    ['character varying(50)', 'character varying(20)', 'length'],
    ['numeric(10,2)', 'numeric(8,2)', 'digits'],
    ['numeric(10,2)', 'bigint', 'range'],
    ['numeric(4,0)', 'smallint', 'range']
  ])('asks about %s made %s, a narrowing of kind %s', (before, after, kind) => {
    const asked = ask([retyped(at('orders'), 'paid_at', before, after)]);

    expect(asked).toMatchObject([{ counted: 'not_fitting', narrowing: { kind } }]);
  });

  test.each([
    ['integer', 'bigint'],
    ['character varying(20)', 'character varying(50)'],
    ['numeric(10,2)', 'numeric(12,2)'],
    ['integer', 'text'],
    ['timestamp without time zone', 'timestamp with time zone']
  ])(
    'asks nothing of %s made %s, which cannot fail on a value or is not known',
    (before, after) => {
      expect(ask([retyped(at('orders'), 'paid_at', before, after)])).toEqual([]);
    }
  );

  test('asks about a column renamed in the same change under its earlier name', () => {
    const changes: Change[] = [
      {
        type: 'column-renamed',
        table: at('orders'),
        attnum: 3,
        before: 'paid_at',
        after: 'settled_at'
      },
      retyped(at('orders'), 'settled_at', 'bigint', 'integer')
    ];

    expect(ask(changes)).toMatchObject([
      { column: 'paid_at', counted: 'not_fitting', nameInTarget: 'public.orders.paid_at' }
    ]);
  });

  test('asks about a table renamed in the same change under its earlier name', () => {
    const deployed = snapshotOf([tableOf(1, 'old_orders', [columnOf('paid_at')])]);
    const changes: Change[] = [
      { type: 'table-renamed', before: at('old_orders'), after: at('orders') },
      retyped(at('orders'), 'paid_at', 'bigint', 'integer')
    ];

    expect(ask(changes, deployed)).toMatchObject([
      { table: at('old_orders'), column: 'paid_at', nameInTarget: 'public.old_orders.paid_at' }
    ]);
  });

  test('asks nothing of a column the deployed commit’s table lacks', () => {
    expect(ask([retyped(at('orders'), 'region', 'bigint', 'integer')])).toEqual([]);
  });

  test('asks nothing of a table the change adds', () => {
    const changes: Change[] = [
      { type: 'table-added', table: at('events'), tableKind: 'table' },
      retyped(at('events'), 'paid_at', 'bigint', 'integer')
    ];

    expect(ask(changes)).toEqual([]);
  });

  test('asks nothing of a virtual generated column, whose change fails on no row', () => {
    const generation = { kind: 'virtual' as const, expression: '(paid_at + 1)', notNull: false };

    expect(ask([retyped(at('orders'), 'paid_at', 'bigint', 'integer', { generation })])).toEqual(
      []
    );
  });

  test('asks about a stored generated column, whose values the migration converts', () => {
    const generation = { kind: 'stored' as const, expression: '(paid_at + 1)', notNull: false };

    const asked = ask([retyped(at('orders'), 'paid_at', 'bigint', 'integer', { generation })]);

    expect(asked.map((question) => question.counted)).toEqual(['not_fitting']);
  });

  test('asks nothing of a stored generated column the same change gives another expression', () => {
    const generation = { kind: 'stored' as const, expression: '(paid_at + 2)', notNull: false };
    const fields = {
      type: { before: 'bigint', after: 'integer' },
      generated: { before: '(paid_at + 1)', after: '(paid_at + 2)' }
    };

    expect(
      ask([retyped(at('orders'), 'paid_at', 'bigint', 'integer', { generation, fields })])
    ).toEqual([]);
  });

  describe('the sequence of an identity column (as of 2026-12-20)', () => {
    // The head's `orders`, whose `paid_at` has the identity given (or none), the type it is made
    const headWith = (identity: 'always' | 'by default' | null, type = 'smallint'): Snapshot =>
      snapshotOf([
        tableOf(1, 'orders', [
          columnOf('shipped'),
          columnOf('shipped_at'),
          columnOf('paid_at', type, { identity })
        ])
      ]);

    // The range of a type, as a question carries it
    const SMALLINT = { min: '-32768', max: '32767' };

    test('reads the sequence of an identity column in the deployed commit and in the head', () => {
      const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint')];

      expect(ask(changes, DEPLOYED, headWith('always'))).toMatchObject([{ sequence: SMALLINT }]);
    });

    test('carries the range of the type the column is made, whatever the type it was', () => {
      const changes = [retyped(at('orders'), 'paid_at', 'bigint', 'integer')];

      expect(ask(changes, DEPLOYED, headWith('by default', 'integer'))).toMatchObject([
        { sequence: { min: '-2147483648', max: '2147483647' } }
      ]);
    });

    test('reads it when the change only moves the identity between ALWAYS and BY DEFAULT', () => {
      const fields = {
        type: { before: 'integer', after: 'smallint' },
        identity: { before: 'always' as const, after: 'by default' as const }
      };
      const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint', { fields })];

      expect(ask(changes, DEPLOYED, headWith('by default'))).toMatchObject([
        { sequence: SMALLINT }
      ]);
    });

    test('does not read the sequence of an identity the same change removes', () => {
      const fields = {
        type: { before: 'integer', after: 'smallint' },
        identity: { before: 'always' as const, after: null }
      };
      const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint', { fields })];

      expect(ask(changes, DEPLOYED, headWith(null))).toMatchObject([{ sequence: null }]);
    });

    test('does not read the sequence of an identity the same change adds', () => {
      const fields = {
        type: { before: 'integer', after: 'smallint' },
        identity: { before: null, after: 'always' as const }
      };
      const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint', { fields })];

      expect(ask(changes, DEPLOYED, headWith('always'))).toMatchObject([{ sequence: null }]);
    });

    test('does not read the sequence of a serial column, which is no identity column', () => {
      const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint')];

      expect(ask(changes, DEPLOYED, headWith(null))).toMatchObject([{ sequence: null }]);
    });

    test('does not read a sequence for a pair that is not an integer type made narrower', () => {
      const head = headWith('always', 'integer');
      const text = ask([retyped(at('orders'), 'paid_at', 'text', 'integer')], DEPLOYED, head);
      const numeric = retyped(at('orders'), 'paid_at', 'numeric(4,0)', 'smallint');
      const rounded = ask([numeric], DEPLOYED, headWith('always'));

      expect(text).toMatchObject([{ sequence: null }]);
      expect(rounded).toMatchObject([{ sequence: null }]);
    });

    test('does not read a sequence when the head holds no such table or column', () => {
      const changes = [retyped(at('orders'), 'paid_at', 'integer', 'smallint')];

      expect(ask(changes, DEPLOYED, snapshotOf([]))).toMatchObject([{ sequence: null }]);
    });

    test('finds the column by its later name when the change renames it', () => {
      const changes: Change[] = [
        {
          type: 'column-renamed',
          table: at('orders'),
          attnum: 3,
          before: 'paid_at',
          after: 'settled_at'
        },
        retyped(at('orders'), 'settled_at', 'integer', 'smallint')
      ];
      const head = snapshotOf([
        tableOf(1, 'orders', [
          columnOf('shipped'),
          columnOf('shipped_at'),
          columnOf('settled_at', 'smallint', { identity: 'always' })
        ])
      ]);

      expect(ask(changes, DEPLOYED, head)).toMatchObject([
        { column: 'paid_at', sequence: SMALLINT }
      ]);
    });
  });

  describe('what PostgreSQL tries again over the converted values (as of 2026-12-20)', () => {
    // The head's `orders`, whose `paid_at` is a unique key's column; `column` is its name there
    const held = constraintOf('orders_paid_key', 'UNIQUE (paid_at)', {
      kind: 'unique',
      columns: [3]
    });
    function headWithKey(column = 'paid_at'): Snapshot {
      return snapshotOf([
        tableOf(1, 'orders', [columnOf('shipped'), columnOf('shipped_at'), columnOf(column)], {
          constraints: [held],
          trees: { ...NO_TREES, constraints: treesOfConstraints([held]) }
        })
      ]);
    }

    test('carries the keys of the head over the column, named alone', () => {
      const changes = [retyped(at('orders'), 'paid_at', 'bigint', 'integer')];

      expect(ask(changes, DEPLOYED, headWithKey())).toMatchObject([
        { checkedAgain: { again: [{ name: 'orders_paid_key', table: null }], overflows: [] } }
      ]);
    });

    test('finds them by the head’s names when the change renames the column', () => {
      const changes: Change[] = [
        {
          type: 'column-renamed',
          table: at('orders'),
          attnum: 3,
          before: 'paid_at',
          after: 'settled_at'
        },
        retyped(at('orders'), 'settled_at', 'bigint', 'integer')
      ];

      expect(ask(changes, DEPLOYED, headWithKey('settled_at'))).toMatchObject([
        {
          column: 'paid_at',
          checkedAgain: { again: [{ name: 'orders_paid_key', table: null }] }
        }
      ]);
    });

    test('leaves out a key the same change adds, which has a finding and a line of its own', () => {
      const changes: Change[] = [
        retyped(at('orders'), 'paid_at', 'bigint', 'integer'),
        { type: 'constraint-added', table: at('orders'), constraint: held }
      ];

      const asked = ask(changes, DEPLOYED, headWithKey()).filter(
        ({ counted }) => counted === 'not_fitting'
      );

      expect(asked).toMatchObject([{ checkedAgain: { again: [], overflows: [] } }]);
    });

    test('carries none for a table or column the head lacks, and never reads a row', () => {
      const changes = [retyped(at('orders'), 'paid_at', 'bigint', 'integer')];

      expect(ask(changes, DEPLOYED, snapshotOf([]))).toMatchObject([
        { checkedAgain: { again: [], overflows: [] } }
      ]);
    });
  });

  test('asks beside a NOT NULL question of the same column, each with its own place', () => {
    const changes = [
      madeNotNull(at('orders'), 'paid_at', {
        fields: {
          type: { before: 'bigint', after: 'integer' },
          notNull: { before: false, after: true }
        },
        notNull: true
      })
    ];

    const asked = ask(changes);

    expect(asked.map((question) => question.counted).sort()).toEqual(['not_fitting', 'null']);
    expect(new Set(asked.map(({ finding }) => finding)).size).toBe(2);
  });
});
