// `questionsOf`: the finding each question is made of (NOT NULL added to a column kept, to a column
// added, and validated), the ones that make none (a generated column, a table the change adds, a
// column the deployed commit's database lacks, every other finding), the names walked back to the
// target's through a table renamed or moved and a column renamed, and the place each question
// gives its finding

import { describe, expect, test } from 'bun:test';

import type { Change, ColumnAdded, ColumnChanged, TableName } from '../diff/types.ts';
import { findingsOf } from '../findings/rules.ts';
import { at, column, gateRecordWith } from '../review/review.fixtures.ts';
import { columnOf, snapshotOf, tableOf } from '../review/sql.fixtures.ts';
import type { Snapshot, SnapshotColumn } from '../snapshot/types.ts';
import { questionsOf } from './questions.ts';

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

// The questions of the findings the changes make, as the run asks them: the findings from the
// rules, the changes as the diff gives them, and the deployed commit's database
function ask(changes: readonly Change[], deployed: Snapshot = DEPLOYED) {
  return questionsOf({ findings: findingsOf([...changes]), changes, deployed });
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

      expect(ask(changes).map(({ column: asked }) => asked)).toEqual(['paid_at']);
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

    expect(questionsOf({ findings: record.findings, changes, deployed: DEPLOYED })).toEqual(
      ask(changes)
    );
  });

  test('asks nothing when there are no findings', () => {
    expect(questionsOf({ findings: [], changes: [], deployed: DEPLOYED })).toEqual([]);
  });
});
