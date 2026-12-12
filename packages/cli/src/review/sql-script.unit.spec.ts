// `sqlScript`, `sqlScriptLines` and `recordScript`: the statements of many changes in an order that
// runs, where the diff's order does not: a foreign key dropped before the table it points at, a
// table made before the keys and partitions that need it, an enum type dropped after the column
// that used it, each line with the change that wrote it

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import { CANNOT_WRITE } from './constants.ts';
import { at, constraint, emptySnapshots, enumAt, recordOf } from './review.fixtures.ts';
import { recordScript, sqlScript, sqlScriptLines } from './sql-script.ts';
import { columnOf, contextOf, enumOf, snapshotOf, tableOf } from './sql.fixtures.ts';

// A foreign key from a table to `a`
const POINTS_AT_A = constraint('z_a_fkey', 'FOREIGN KEY (a_id) REFERENCES public.a(id)', {
  kind: 'foreign-key',
  references: {
    tableOid: 1,
    namespace: 'public',
    name: 'a',
    columns: [1],
    columnNames: ['id'],
    onUpdate: 'no action',
    onDelete: 'no action',
    onDeleteColumns: [],
    onDeleteColumnNames: [],
    match: 'simple'
  }
});

describe('sqlScript', () => {
  test('drops a foreign key before the table it points at, though the table sorts first', () => {
    const changes: Change[] = [
      { type: 'table-removed', table: at('a'), tableKind: 'table' },
      { type: 'constraint-removed', table: at('z'), constraint: POINTS_AT_A }
    ];

    expect(sqlScript(changes, contextOf())).toEqual([
      'ALTER TABLE public.z DROP CONSTRAINT z_a_fkey;',
      'DROP TABLE public.a;'
    ]);
  });

  test('drops a table before the table it has a foreign key to', () => {
    const a = tableOf(1, 'a', [columnOf('id')]);
    const b = tableOf(2, 'b', [columnOf('a_id')], { constraints: [POINTS_AT_A] });
    const changes: Change[] = [
      { type: 'table-removed', table: at('a'), tableKind: 'table' },
      { type: 'table-removed', table: at('b'), tableKind: 'table' }
    ];

    expect(sqlScript(changes, contextOf(snapshotOf(), snapshotOf([a, b])))).toEqual([
      'DROP TABLE public.b;',
      'DROP TABLE public.a;'
    ]);
  });

  test('drops the partitions of a table before the table', () => {
    const parent = tableOf(1, 'events', [columnOf('id')], { kind: 'partitioned' });
    const partition = tableOf(2, 'events_2026', [columnOf('id')], {
      partitionOf: { oid: 1, namespace: 'public', name: 'events', bound: 'DEFAULT' }
    });
    const changes: Change[] = [
      { type: 'table-removed', table: at('events'), tableKind: 'partitioned' },
      { type: 'table-removed', table: at('events_2026'), tableKind: 'table' }
    ];

    expect(sqlScript(changes, contextOf(snapshotOf(), snapshotOf([parent, partition])))).toEqual([
      'DROP TABLE public.events_2026;',
      'DROP TABLE public.events;'
    ]);
  });

  test('makes a partitioned table before its partition, though the partition sorts first', () => {
    const parent = tableOf(1, 'z_events', [columnOf('id')], {
      kind: 'partitioned',
      partitionKey: 'RANGE (id)'
    });
    const partition = tableOf(2, 'a_events', [columnOf('id')], {
      partitionOf: { oid: 1, namespace: 'public', name: 'z_events', bound: 'DEFAULT' }
    });
    const changes: Change[] = [
      { type: 'table-added', table: at('a_events'), tableKind: 'table' },
      { type: 'table-added', table: at('z_events'), tableKind: 'partitioned' }
    ];

    expect(sqlScript(changes, contextOf(snapshotOf([parent, partition])))).toEqual([
      'CREATE TABLE public.z_events (id integer) PARTITION BY RANGE (id);',
      'CREATE TABLE public.a_events PARTITION OF public.z_events DEFAULT;'
    ]);
  });

  test('adds the foreign key of a new table after every new table', () => {
    const a = tableOf(1, 'a', [columnOf('b_id')], {
      constraints: [
        constraint('a_b_fkey', 'FOREIGN KEY (b_id) REFERENCES public.b(id)', {
          kind: 'foreign-key'
        })
      ]
    });
    const b = tableOf(2, 'b', [columnOf('id')], {
      constraints: [constraint('b_pkey', 'PRIMARY KEY (id)', { kind: 'primary-key' })]
    });
    const changes: Change[] = [
      { type: 'table-added', table: at('a'), tableKind: 'table' },
      { type: 'table-added', table: at('b'), tableKind: 'table' }
    ];

    expect(sqlScript(changes, contextOf(snapshotOf([a, b])))).toEqual([
      'CREATE TABLE public.a (b_id integer);',
      'CREATE TABLE public.b (id integer);',
      'ALTER TABLE public.b ADD CONSTRAINT b_pkey PRIMARY KEY (id);',
      'ALTER TABLE public.a ADD CONSTRAINT a_b_fkey FOREIGN KEY (b_id) REFERENCES public.b(id);'
    ]);
  });

  test('makes an enum type before the column that uses it and drops one after the last', () => {
    const changes: Change[] = [
      {
        type: 'column-added',
        table: at('jobs'),
        column: columnOf('state', 'public.status')
      },
      { type: 'enum-removed', enumType: enumAt('old'), labels: ['x'] },
      { type: 'enum-added', enumType: enumAt('status'), labels: ['open'] },
      { type: 'column-removed', table: at('jobs'), column: columnOf('phase', 'public.old') }
    ];

    expect(sqlScript(changes, contextOf())).toEqual([
      "CREATE TYPE public.status AS ENUM ('open');",
      'ALTER TABLE public.jobs ADD COLUMN state public.status;',
      'ALTER TABLE public.jobs DROP COLUMN phase;',
      'DROP TYPE public.old;'
    ]);
  });

  test('runs a rename before what names the object by its later name', () => {
    const changes: Change[] = [
      { type: 'constraint-removed', table: at('ohlc'), constraint: constraint('c', 'UNIQUE (a)') },
      { type: 'table-renamed', before: at('candles'), after: at('ohlc') }
    ];

    expect(sqlScript(changes, contextOf())).toEqual([
      'ALTER TABLE public.candles RENAME TO ohlc;',
      'ALTER TABLE public.ohlc DROP CONSTRAINT c;'
    ]);
  });

  test('keeps the changes’ order within a phase and a comment line in its phase', () => {
    const changes: Change[] = [
      {
        type: 'table-kind-changed',
        table: at('a'),
        tableKind: { before: 'table', after: 'partitioned' }
      },
      { type: 'table-removed', table: at('b'), tableKind: 'table' },
      { type: 'table-removed', table: at('c'), tableKind: 'table' }
    ];

    expect(sqlScript(changes, contextOf())).toEqual([
      'DROP TABLE public.b;',
      'DROP TABLE public.c;',
      `${CANNOT_WRITE}PostgreSQL cannot make the table a partitioned in place`
    ]);
  });

  test('moves the columns of an enum type made again after the type has its later name', () => {
    const jobs = tableOf(1, 'jobs', [columnOf('state', 'public.status')]);
    const changes: Change[] = [
      { type: 'enum-label-removed', enumType: enumAt('status'), label: 'gone', index: 1 },
      {
        type: 'enum-label-added',
        enumType: enumAt('status'),
        label: 'new',
        index: 1,
        precededBy: 'open'
      }
    ];
    const context = contextOf(
      snapshotOf([jobs], [enumOf(10, 'status', ['open', 'new'])]),
      snapshotOf([jobs], [enumOf(10, 'status', ['open', 'gone'])])
    );

    expect(sqlScript(changes, context)).toEqual([
      "ALTER TYPE public.status ADD VALUE 'new' AFTER 'open';",
      'ALTER TYPE public.status RENAME TO status_old;',
      "CREATE TYPE public.status AS ENUM ('open', 'new');",
      'ALTER TABLE public.jobs ALTER COLUMN state TYPE public.status USING state::text::public.status;',
      'DROP TYPE public.status_old;'
    ]);
  });

  test('makes a type again once, however many of its labels are dropped', () => {
    const jobs = tableOf(1, 'jobs', [columnOf('state', 'public.status')]);
    const changes: Change[] = [
      { type: 'enum-label-removed', enumType: enumAt('status'), label: 'b', index: 1 },
      { type: 'enum-label-removed', enumType: enumAt('status'), label: 'c', index: 2 }
    ];
    const context = contextOf(
      snapshotOf([jobs], [enumOf(10, 'status', ['a'])]),
      snapshotOf([jobs], [enumOf(10, 'status', ['a', 'b', 'c'])])
    );

    expect(sqlScript(changes, context)).toEqual([
      'ALTER TYPE public.status RENAME TO status_old;',
      "CREATE TYPE public.status AS ENUM ('a');",
      'ALTER TABLE public.jobs ALTER COLUMN state TYPE public.status USING state::text::public.status;',
      'DROP TYPE public.status_old;'
    ]);
  });

  test('drops the old type of a rebuild after a column the later snapshot lacks', () => {
    const state = columnOf('state', 'public.status');
    const changes: Change[] = [
      { type: 'enum-label-removed', enumType: enumAt('status'), label: 'b', index: 1 },
      { type: 'column-removed', table: at('jobs'), column: state }
    ];
    const context = contextOf(
      snapshotOf([tableOf(1, 'jobs', [])], [enumOf(10, 'status', ['a'])]),
      snapshotOf([tableOf(1, 'jobs', [state])], [enumOf(10, 'status', ['a', 'b'])])
    );

    expect(sqlScript(changes, context)).toEqual([
      'ALTER TYPE public.status RENAME TO status_old;',
      "CREATE TYPE public.status AS ENUM ('a');",
      'ALTER TABLE public.jobs DROP COLUMN state;',
      'DROP TYPE public.status_old;'
    ]);
  });

  test('drops a foreign key before the key it depends on, whatever the tables are named', () => {
    const changes: Change[] = [
      {
        type: 'constraint-removed',
        table: at('a'),
        constraint: constraint('a_pkey', 'PRIMARY KEY (id)', { kind: 'primary-key' })
      },
      { type: 'constraint-removed', table: at('z'), constraint: POINTS_AT_A }
    ];

    expect(sqlScript(changes, contextOf())).toEqual([
      'ALTER TABLE public.z DROP CONSTRAINT z_a_fkey;',
      'ALTER TABLE public.a DROP CONSTRAINT a_pkey;'
    ]);
  });

  test('says it cannot write the drop of tables that point at each other', () => {
    const pointingAt = (oid: number) =>
      constraint('fk', 'FOREIGN KEY (o) REFERENCES public.o(id)', {
        kind: 'foreign-key',
        references: {
          tableOid: oid,
          namespace: 'public',
          name: 'o',
          columns: [1],
          columnNames: ['id'],
          onUpdate: 'no action',
          onDelete: 'no action',
          onDeleteColumns: [],
          onDeleteColumnNames: [],
          match: 'simple'
        }
      });
    const one = tableOf(1, 'one', [], { constraints: [pointingAt(2)] });
    const two = tableOf(2, 'two', [], { constraints: [pointingAt(1)] });
    const changes: Change[] = [
      { type: 'table-removed', table: at('one'), tableKind: 'table' },
      { type: 'table-removed', table: at('two'), tableKind: 'table' }
    ];

    expect(sqlScript(changes, contextOf(snapshotOf(), snapshotOf([one, two])))).toEqual([
      `${CANNOT_WRITE}the table one and tables dropped with it point at each other with foreign keys`,
      `${CANNOT_WRITE}the table two and tables dropped with it point at each other with foreign keys`
    ]);
  });
});

describe('sqlScriptLines', () => {
  test('gives each line the place of the change that wrote it, in the order the script runs', () => {
    const changes: Change[] = [
      { type: 'table-removed', table: at('a'), tableKind: 'table' },
      { type: 'constraint-removed', table: at('z'), constraint: POINTS_AT_A }
    ];

    expect(sqlScriptLines(changes, contextOf())).toEqual([
      { sql: 'ALTER TABLE public.z DROP CONSTRAINT z_a_fkey;', change: 1 },
      { sql: 'DROP TABLE public.a;', change: 0 }
    ]);
  });

  test('says the lines of sqlScript, the same ones without who wrote them', () => {
    const changes: Change[] = [
      { type: 'table-removed', table: at('a'), tableKind: 'table' },
      { type: 'constraint-removed', table: at('z'), constraint: POINTS_AT_A }
    ];

    expect(sqlScriptLines(changes, contextOf()).map((line) => line.sql)).toEqual(
      sqlScript(changes, contextOf())
    );
  });

  test('puts a type made again under the first change that writes it, however many labels are dropped', () => {
    const jobs = tableOf(1, 'jobs', [columnOf('state', 'public.status')]);
    const changes: Change[] = [
      { type: 'enum-label-removed', enumType: enumAt('status'), label: 'b', index: 1 },
      { type: 'enum-label-removed', enumType: enumAt('status'), label: 'c', index: 2 }
    ];
    const context = contextOf(
      snapshotOf([jobs], [enumOf(10, 'status', ['a'])]),
      snapshotOf([jobs], [enumOf(10, 'status', ['a', 'b', 'c'])])
    );

    expect(new Set(sqlScriptLines(changes, context).map((line) => line.change))).toEqual(
      new Set([0])
    );
  });

  test('is empty for no change', () => {
    expect(sqlScriptLines([], contextOf())).toEqual([]);
  });
});

describe('recordScript', () => {
  test('writes the script of a record’s changes, each line pointing into the record’s changes', () => {
    const record = recordOf({
      changes: [
        { type: 'table-removed', table: at('a'), tableKind: 'table' },
        { type: 'constraint-removed', table: at('z'), constraint: POINTS_AT_A }
      ]
    });

    expect(recordScript(record, emptySnapshots())).toEqual([
      { sql: 'ALTER TABLE public.z DROP CONSTRAINT z_a_fkey;', change: 1 },
      { sql: 'DROP TABLE public.a;', change: 0 }
    ]);
  });

  test('reads the PostgreSQL major from the record’s server version, as the record’s SQL does', () => {
    // A stored column's expression is changed in place from PostgreSQL 17, made again before it
    const changes: Change[] = [
      {
        type: 'column-changed',
        table: at('orders', 'trading'),
        column: { name: 'note' },
        fields: { generated: { before: 'id * 2', after: 'id * 3' } },
        generation: { kind: 'stored', expression: 'id * 3', notNull: false }
      }
    ];
    const later = columnOf('note', 'integer', { generated: 'id * 3', generatedKind: 'stored' });
    const orders = tableOf(1, 'orders', [columnOf('id'), later], { namespace: 'trading' });
    const snapshots = { before: snapshotOf(), after: snapshotOf([orders]) };

    expect(recordScript(recordOf({ changes, engineVersion: '17.4' }), snapshots)).toEqual([
      {
        sql: 'ALTER TABLE trading.orders ALTER COLUMN note SET EXPRESSION AS (id * 3);',
        change: 0
      }
    ]);
    expect(
      recordScript(recordOf({ changes, engineVersion: '16.4' }), snapshots).length
    ).toBeGreaterThan(1);
  });

  test('is empty for a record with no change', () => {
    expect(recordScript(recordOf(), emptySnapshots())).toEqual([]);
  });
});
