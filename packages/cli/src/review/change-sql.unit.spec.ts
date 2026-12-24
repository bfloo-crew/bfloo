// `changeSql`: the exact text of the SQL of each of the 30 kinds of change, written from the change
// and the two snapshots, and a comment line, never a wrong statement, for what cannot be written

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import { changeSql } from './change-sql.ts';
import { CANNOT_WRITE } from './constants.ts';
import { at, constraint, enumAt, indexOf } from './review.fixtures.ts';
import { columnOf, contextOf, enumOf, snapshotOf, tableOf } from './sql.fixtures.ts';
import type { SqlContext } from './types.ts';

// The table `trading.orders`, the one most of these changes are about
const ORDERS = at('orders', 'trading');

// The labels `new` and `open` as the earlier type has them, with the oids they have in the later
// type `['pending', 'new', 'open']`
const HELD_LABELS = [
  { oid: 101, label: 'new' },
  { oid: 102, label: 'open' }
];

// The SQL of a change, on a context that holds nothing unless the test gives one
function sqlOf(change: Change, context: SqlContext = contextOf()): string {
  return changeSql(change, context);
}

// The context of a change that ends in a table of `trading` with the columns given, which a
// change of a column or a new table is written from
function ordersWith(...columns: ReturnType<typeof columnOf>[]): SqlContext {
  return contextOf(snapshotOf([tableOf(1, 'orders', columns, { namespace: 'trading' })]));
}

describe('changeSql, enum types', () => {
  test('writes an enum type added with its labels in their order', () => {
    const change: Change = {
      type: 'enum-added',
      enumType: enumAt('side', 'ref'),
      labels: ['buy', 'sell']
    };

    expect(sqlOf(change)).toBe("CREATE TYPE ref.side AS ENUM ('buy', 'sell');");
  });

  test('doubles a single quote in a label', () => {
    const change: Change = { type: 'enum-added', enumType: enumAt('mood'), labels: ["don't"] };

    expect(sqlOf(change)).toBe("CREATE TYPE public.mood AS ENUM ('don''t');");
  });

  test('writes an enum type removed', () => {
    const change: Change = {
      type: 'enum-removed',
      enumType: enumAt('side', 'ref'),
      labels: ['buy']
    };

    expect(sqlOf(change)).toBe('DROP TYPE ref.side;');
  });

  test('writes an enum type renamed', () => {
    const change: Change = {
      type: 'enum-renamed',
      before: enumAt('side', 'ref'),
      after: enumAt('trade_side', 'ref')
    };

    expect(sqlOf(change)).toBe('ALTER TYPE ref.side RENAME TO trade_side;');
  });

  test('writes an enum type moved to another schema', () => {
    const change: Change = {
      type: 'enum-moved',
      before: enumAt('side', 'ref'),
      after: enumAt('side', 'market')
    };

    expect(sqlOf(change)).toBe('ALTER TYPE ref.side SET SCHEMA market;');
  });

  test('writes an enum type moved and renamed at once as a rename and then a move', () => {
    const change: Change = {
      type: 'enum-moved',
      before: enumAt('side', 'ref'),
      after: enumAt('trade_side', 'market')
    };

    expect(sqlOf(change)).toBe(
      'ALTER TYPE ref.side RENAME TO trade_side;\nALTER TYPE ref.trade_side SET SCHEMA market;'
    );
  });

  test('writes a label added after the label before it', () => {
    const change: Change = {
      type: 'enum-label-added',
      enumType: enumAt('order_status', 'ref'),
      label: 'partially_filled',
      index: 1,
      precededBy: 'open'
    };

    expect(sqlOf(change)).toBe(
      "ALTER TYPE ref.order_status ADD VALUE 'partially_filled' AFTER 'open';"
    );
  });

  test('writes a label added first before the label that follows it', () => {
    const change: Change = {
      type: 'enum-label-added',
      enumType: enumAt('order_status'),
      label: 'pending',
      index: 0,
      precededBy: null
    };
    const context = contextOf(
      snapshotOf([], [enumOf(1, 'order_status', ['pending', 'new', 'open'])]),
      snapshotOf([], [enumOf(1, 'order_status', ['new', 'open'], { labels: HELD_LABELS })])
    );

    expect(sqlOf(change, context)).toBe(
      "ALTER TYPE public.order_status ADD VALUE 'pending' BEFORE 'new';"
    );
  });

  test('writes labels added first before the first label the type already has', () => {
    const type = enumAt('order_status');
    const first: Change = {
      type: 'enum-label-added',
      enumType: type,
      label: 'x',
      index: 0,
      precededBy: null
    };
    const second: Change = {
      type: 'enum-label-added',
      enumType: type,
      label: 'y',
      index: 1,
      precededBy: 'x'
    };
    const context = contextOf(
      snapshotOf([], [enumOf(1, 'order_status', ['x', 'y', 'new', 'open'])]),
      snapshotOf(
        [],
        [
          enumOf(1, 'order_status', [], {
            labels: [
              { oid: 102, label: 'new' },
              { oid: 103, label: 'open' }
            ]
          })
        ]
      )
    );

    expect(sqlOf(first, context)).toBe(
      "ALTER TYPE public.order_status ADD VALUE 'x' BEFORE 'new';"
    );
    expect(sqlOf(second, context)).toBe("ALTER TYPE public.order_status ADD VALUE 'y' AFTER 'x';");
  });

  test('writes the only label of a type with no place', () => {
    const change: Change = {
      type: 'enum-label-added',
      enumType: enumAt('order_status'),
      label: 'open',
      index: 0,
      precededBy: null
    };
    const context = contextOf(
      snapshotOf([], [enumOf(1, 'order_status', ['open'])]),
      snapshotOf([], [enumOf(1, 'order_status', [])])
    );

    expect(sqlOf(change, context)).toBe("ALTER TYPE public.order_status ADD VALUE 'open';");
  });

  test('says it cannot write a label added first when the later type is not there', () => {
    const change: Change = {
      type: 'enum-label-added',
      enumType: enumAt('order_status'),
      label: 'pending',
      index: 0,
      precededBy: null
    };

    expect(sqlOf(change)).toBe(`${CANNOT_WRITE}the later schema holds no such enum type`);
  });

  test('writes a label with a backslash as an escape string, in every statement that holds one', () => {
    const labels = [String.raw`a\'c`];
    const written = String.raw`E'a\\''c'`;
    const added: Change = { type: 'enum-added', enumType: enumAt('mood'), labels };
    const renamed: Change = {
      type: 'enum-label-renamed',
      enumType: enumAt('mood'),
      oid: 7,
      before: String.raw`b\'`,
      after: labels[0] ?? ''
    };

    expect(sqlOf(added)).toBe(`CREATE TYPE public.mood AS ENUM (${written});`);
    expect(sqlOf(renamed)).toBe(
      String.raw`ALTER TYPE public.mood RENAME VALUE E'b\\''' TO ${written};`
    );
  });

  test('writes a label renamed', () => {
    const change: Change = {
      type: 'enum-label-renamed',
      enumType: enumAt('order_status', 'ref'),
      oid: 7,
      before: 'cancelled',
      after: 'canceled'
    };

    expect(sqlOf(change)).toBe(
      "ALTER TYPE ref.order_status RENAME VALUE 'cancelled' TO 'canceled';"
    );
  });

  test('writes a label removed as the type made again and its columns moved to it', () => {
    const change: Change = {
      type: 'enum-label-removed',
      enumType: enumAt('order_status'),
      label: 'cancelled',
      index: 2
    };
    const columns = [
      columnOf('id'),
      columnOf('status', 'public.order_status', { default: "'open'::public.order_status" }),
      columnOf('history', 'public.order_status[]')
    ];
    const orders = tableOf(1, 'orders', columns, { namespace: 'trading' });
    const context = contextOf(
      snapshotOf([orders], [enumOf(10, 'order_status', ['open', 'filled'])]),
      snapshotOf([orders], [enumOf(10, 'order_status', ['open', 'filled', 'cancelled'])])
    );

    expect(sqlOf(change, context)).toBe(
      [
        'ALTER TYPE public.order_status RENAME TO order_status_old;',
        "CREATE TYPE public.order_status AS ENUM ('open', 'filled');",
        "ALTER TABLE trading.orders ALTER COLUMN status DROP DEFAULT, ALTER COLUMN status TYPE public.order_status USING status::text::public.order_status, ALTER COLUMN status SET DEFAULT 'open'::public.order_status, ALTER COLUMN history TYPE public.order_status[] USING history::text[]::public.order_status[];",
        'DROP TYPE public.order_status_old;'
      ].join('\n')
    );
  });

  test('writes labels put in another order as the same rebuild, in the later order', () => {
    const change: Change = {
      type: 'enum-labels-reordered',
      enumType: enumAt('side', 'ref'),
      labels: { before: ['buy', 'sell'], after: ['sell', 'buy'] }
    };
    const orders = tableOf(1, 'trades', [columnOf('taker_side', 'ref.side')], {
      namespace: 'market'
    });
    const context = contextOf(
      snapshotOf([orders], [enumOf(10, 'side', ['sell', 'buy'], { namespace: 'ref' })]),
      snapshotOf([orders], [enumOf(10, 'side', ['buy', 'sell'], { namespace: 'ref' })])
    );

    expect(sqlOf(change, context)).toBe(
      [
        'ALTER TYPE ref.side RENAME TO side_old;',
        "CREATE TYPE ref.side AS ENUM ('sell', 'buy');",
        'ALTER TABLE market.trades ALTER COLUMN taker_side TYPE ref.side USING taker_side::text::ref.side;',
        'DROP TYPE ref.side_old;'
      ].join('\n')
    );
  });

  test('gives a default back after a rebuild only when it is the same later', () => {
    const change: Change = {
      type: 'enum-label-removed',
      enumType: enumAt('order_status'),
      label: 'legacy',
      index: 1
    };
    const earlier = tableOf(
      1,
      'orders',
      [columnOf('status', 'public.order_status', { default: "'legacy'::public.order_status" })],
      { namespace: 'trading' }
    );
    const later = tableOf(
      1,
      'orders',
      [columnOf('status', 'public.order_status', { default: "'new'::public.order_status" })],
      { namespace: 'trading' }
    );
    const context = contextOf(
      snapshotOf([later], [enumOf(10, 'order_status', ['new'])]),
      snapshotOf([earlier], [enumOf(10, 'order_status', ['new', 'legacy'])])
    );

    expect(sqlOf(change, context)).toBe(
      [
        'ALTER TYPE public.order_status RENAME TO order_status_old;',
        "CREATE TYPE public.order_status AS ENUM ('new');",
        'ALTER TABLE trading.orders ALTER COLUMN status DROP DEFAULT, ALTER COLUMN status TYPE public.order_status USING status::text::public.order_status;',
        'DROP TYPE public.order_status_old;'
      ].join('\n')
    );
  });

  test('leaves the columns of a partition to its parent in a rebuild', () => {
    const change: Change = {
      type: 'enum-labels-reordered',
      enumType: enumAt('side'),
      labels: { before: ['buy', 'sell'], after: ['sell', 'buy'] }
    };
    const parent = tableOf(1, 'trades', [columnOf('side', 'public.side')], {
      kind: 'partitioned',
      partitionKey: 'LIST (side)'
    });
    const part = tableOf(2, 'trades_buy', [columnOf('side', 'public.side')], {
      partitionOf: { oid: 1, namespace: 'public', name: 'trades', bound: "FOR VALUES IN ('buy')" }
    });
    const tables = [parent, part];
    const context = contextOf(
      snapshotOf(tables, [enumOf(10, 'side', ['sell', 'buy'])]),
      snapshotOf(tables, [enumOf(10, 'side', ['buy', 'sell'])])
    );

    expect(sqlOf(change, context)).toBe(
      [
        'ALTER TYPE public.side RENAME TO side_old;',
        "CREATE TYPE public.side AS ENUM ('sell', 'buy');",
        'ALTER TABLE public.trades ALTER COLUMN side TYPE public.side USING side::text::public.side;',
        'DROP TYPE public.side_old;'
      ].join('\n')
    );
  });
});

describe('changeSql, tables', () => {
  test('writes a table added with its columns, its keys and its indexes', () => {
    const table = tableOf(
      1,
      'positions',
      [
        columnOf('instrument_id', 'integer', { notNull: true }),
        columnOf('qty', 'numeric', { notNull: true })
      ],
      {
        constraints: [
          constraint('positions_pkey', 'PRIMARY KEY (instrument_id)', { kind: 'primary-key' })
        ],
        indexes: [
          indexOf(
            'positions_qty_idx',
            'CREATE INDEX positions_qty_idx ON public.positions USING btree (qty)'
          )
        ]
      }
    );
    const change: Change = { type: 'table-added', table: at('positions'), tableKind: 'table' };

    expect(sqlOf(change, contextOf(snapshotOf([table])))).toBe(
      [
        'CREATE TABLE public.positions (instrument_id integer NOT NULL, qty numeric NOT NULL);',
        'ALTER TABLE public.positions ADD CONSTRAINT positions_pkey PRIMARY KEY (instrument_id);',
        'CREATE INDEX positions_qty_idx ON public.positions USING btree (qty);'
      ].join('\n')
    );
  });

  test('writes a partitioned table added with the key it is split by', () => {
    const table = tableOf(
      1,
      'quotes',
      [columnOf('ts', 'timestamp with time zone', { notNull: true }), columnOf('bid', 'numeric')],
      { namespace: 'market', kind: 'partitioned', partitionKey: 'RANGE (ts)' }
    );
    const change: Change = {
      type: 'table-added',
      table: at('quotes', 'market'),
      tableKind: 'partitioned'
    };

    expect(sqlOf(change, contextOf(snapshotOf([table])))).toBe(
      'CREATE TABLE market.quotes (ts timestamp with time zone NOT NULL, bid numeric) PARTITION BY RANGE (ts);'
    );
  });

  test('writes a partition added as a partition of its parent with its bounds', () => {
    const parent = tableOf(1, 'ticks', [], {
      namespace: 'market',
      kind: 'partitioned',
      partitionKey: 'RANGE (ts)'
    });
    const partition = tableOf(2, 'ticks_2026_12', [columnOf('ts')], {
      namespace: 'market',
      partitionOf: {
        oid: 1,
        namespace: 'market',
        name: 'ticks',
        bound: "FOR VALUES FROM ('2026-12-01') TO ('2027-01-01')"
      }
    });
    const change: Change = {
      type: 'table-added',
      table: at('ticks_2026_12', 'market'),
      tableKind: 'table'
    };

    expect(sqlOf(change, contextOf(snapshotOf([parent, partition])))).toBe(
      "CREATE TABLE market.ticks_2026_12 PARTITION OF market.ticks FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');"
    );
  });

  test('says it cannot write a table the later snapshot does not hold', () => {
    const change: Change = { type: 'table-added', table: at('ghost'), tableKind: 'table' };

    expect(sqlOf(change)).toBe(`${CANNOT_WRITE}the later schema holds no such table`);
  });

  test('writes a table removed', () => {
    const change: Change = {
      type: 'table-removed',
      table: at('candles', 'market'),
      tableKind: 'table'
    };

    expect(sqlOf(change)).toBe('DROP TABLE market.candles;');
  });

  test('writes a table renamed', () => {
    const change: Change = {
      type: 'table-renamed',
      before: at('candles', 'market'),
      after: at('ohlc', 'market')
    };

    expect(sqlOf(change)).toBe('ALTER TABLE market.candles RENAME TO ohlc;');
  });

  test('writes a table moved to another schema', () => {
    const change: Change = {
      type: 'table-moved',
      before: at('candles', 'market'),
      after: at('candles', 'trading')
    };

    expect(sqlOf(change)).toBe('ALTER TABLE market.candles SET SCHEMA trading;');
  });

  test('writes a table moved and renamed at once as a rename and then a move', () => {
    const change: Change = {
      type: 'table-moved',
      before: at('candles', 'market'),
      after: at('ohlc', 'trading')
    };

    expect(sqlOf(change)).toBe(
      'ALTER TABLE market.candles RENAME TO ohlc;\nALTER TABLE market.ohlc SET SCHEMA trading;'
    );
  });

  test('says it cannot write a table that changes between plain and partitioned', () => {
    const change: Change = {
      type: 'table-kind-changed',
      table: at('candles', 'market'),
      tableKind: { before: 'table', after: 'partitioned' }
    };

    expect(sqlOf(change)).toBe(
      `${CANNOT_WRITE}PostgreSQL cannot make the table candles partitioned in place`
    );
  });

  test('says it cannot change the key of a partitioned table', () => {
    const change: Change = {
      type: 'partition-key-changed',
      table: at('candles', 'market'),
      partitionKey: { before: 'RANGE (ts)', after: 'LIST (id)' }
    };

    expect(sqlOf(change)).toBe(
      `${CANNOT_WRITE}PostgreSQL cannot change the key of the table candles to LIST (id) in place`
    );
  });

  test('writes a table attached as a partition with its bounds', () => {
    const change: Change = {
      type: 'partition-attached',
      table: at('ticks_2026_11', 'market'),
      parent: at('ticks', 'market'),
      bound: "FOR VALUES FROM ('2026-11-01') TO ('2026-12-01')"
    };

    expect(sqlOf(change)).toBe(
      "ALTER TABLE market.ticks ATTACH PARTITION market.ticks_2026_11 FOR VALUES FROM ('2026-11-01') TO ('2026-12-01');"
    );
  });

  test('writes a partition detached', () => {
    const change: Change = {
      type: 'partition-detached',
      table: at('ticks_2026_11', 'market'),
      parent: at('ticks', 'market')
    };

    expect(sqlOf(change)).toBe('ALTER TABLE market.ticks DETACH PARTITION market.ticks_2026_11;');
  });

  test('writes a partition given other bounds as a detach and an attach', () => {
    const change: Change = {
      type: 'partition-bound-changed',
      table: at('ticks_2026_11', 'market'),
      parent: at('ticks', 'market'),
      bound: {
        before: "FOR VALUES FROM ('2026-11-01') TO ('2026-12-01')",
        after: "FOR VALUES FROM ('2026-11-01') TO ('2026-11-16')"
      }
    };

    expect(sqlOf(change)).toBe(
      [
        'ALTER TABLE market.ticks DETACH PARTITION market.ticks_2026_11;',
        "ALTER TABLE market.ticks ATTACH PARTITION market.ticks_2026_11 FOR VALUES FROM ('2026-11-01') TO ('2026-11-16');"
      ].join('\n')
    );
  });
});

describe('changeSql, columns', () => {
  test('writes a nullable column added', () => {
    const change: Change = {
      type: 'column-added',
      table: ORDERS,
      column: columnOf('venue', 'text')
    };

    expect(sqlOf(change)).toBe('ALTER TABLE trading.orders ADD COLUMN venue text;');
  });

  test('writes a NOT NULL column added with its default', () => {
    const change: Change = {
      type: 'column-added',
      table: ORDERS,
      column: columnOf('active', 'boolean', { notNull: true, default: 'true' })
    };

    expect(sqlOf(change)).toBe(
      'ALTER TABLE trading.orders ADD COLUMN active boolean DEFAULT true NOT NULL;'
    );
  });

  test('writes a column removed', () => {
    const change: Change = {
      type: 'column-removed',
      table: ORDERS,
      column: columnOf('note', 'text')
    };

    expect(sqlOf(change)).toBe('ALTER TABLE trading.orders DROP COLUMN note;');
  });

  test('writes a column renamed', () => {
    const change: Change = {
      type: 'column-renamed',
      table: ORDERS,
      attnum: 3,
      before: 'note',
      after: 'memo'
    };

    expect(sqlOf(change)).toBe('ALTER TABLE trading.orders RENAME COLUMN note TO memo;');
  });

  test('writes the type of a column changed, with the cast', () => {
    const change: Change = {
      type: 'column-changed',
      table: ORDERS,
      column: { name: 'lot_count' },
      fields: { type: { before: 'integer', after: 'smallint' } }
    };

    expect(sqlOf(change, ordersWith(columnOf('lot_count', 'smallint')))).toBe(
      'ALTER TABLE trading.orders ALTER COLUMN lot_count TYPE smallint USING lot_count::smallint;'
    );
  });

  test('says it cannot write a column the later snapshot does not hold', () => {
    const change: Change = {
      type: 'column-changed',
      table: ORDERS,
      column: { name: 'lot_count' },
      fields: { type: { before: 'integer', after: 'smallint' } }
    };

    expect(sqlOf(change)).toBe(`${CANNOT_WRITE}the later schema holds no such column`);
  });

  test('says it cannot write a new default that draws from a sequence', () => {
    const change: Change = {
      type: 'column-changed',
      table: ORDERS,
      column: { name: 'id' },
      fields: { default: { before: null, after: "nextval('trading.ids'::regclass)" } }
    };
    const context = ordersWith(
      columnOf('id', 'integer', { default: "nextval('trading.ids'::regclass)" })
    );

    expect(sqlOf(change, context)).toBe(
      `${CANNOT_WRITE}the column id draws its default from a sequence the schema compared does not hold`
    );
  });

  describe('of a partition', () => {
    // A partition of `trading.orders` with the bounds given, the same on both sides unless the
    // earlier ones differ
    const parent = { oid: 1, namespace: 'trading', name: 'orders', bound: 'DEFAULT' };
    function partitionContext(earlierBound: string): SqlContext {
      const later = tableOf(2, 'orders_old', [columnOf('venue', 'text')], {
        namespace: 'trading',
        partitionOf: parent
      });
      const earlier = tableOf(2, 'orders_old', [], {
        namespace: 'trading',
        partitionOf: { ...parent, bound: earlierBound }
      });
      return contextOf(snapshotOf([later]), snapshotOf([earlier]));
    }
    const added: Change = {
      type: 'column-added',
      table: at('orders_old', 'trading'),
      column: columnOf('venue', 'text')
    };

    test('writes no statement for a column of a partition that stays attached', () => {
      expect(sqlOf(added, partitionContext('DEFAULT'))).toBe(
        "-- no statement: the column is the partitioned table's, and the change of the partitioned table makes it on this partition too"
      );
    });

    test('writes the column of a partition given other bounds, which is detached meanwhile', () => {
      expect(sqlOf(added, partitionContext('FOR VALUES IN (1)'))).toBe(
        'ALTER TABLE trading.orders_old ADD COLUMN venue text;'
      );
    });
  });
});

describe('changeSql, constraints', () => {
  test('writes a constraint added with its definition as printed', () => {
    const change: Change = {
      type: 'constraint-added',
      table: at('fills', 'trading'),
      constraint: constraint(
        'fills_order_id_fkey',
        'FOREIGN KEY (order_id) REFERENCES trading.orders(id)',
        { kind: 'foreign-key' }
      )
    };

    expect(sqlOf(change)).toBe(
      'ALTER TABLE trading.fills ADD CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id) REFERENCES trading.orders(id);'
    );
  });

  test('writes a constraint removed', () => {
    const change: Change = {
      type: 'constraint-removed',
      table: at('fills', 'trading'),
      constraint: constraint(
        'fills_order_id_fkey',
        'FOREIGN KEY (order_id) REFERENCES trading.orders(id)',
        {
          kind: 'foreign-key'
        }
      )
    };

    expect(sqlOf(change)).toBe('ALTER TABLE trading.fills DROP CONSTRAINT fills_order_id_fkey;');
  });

  test('writes a constraint renamed', () => {
    const change: Change = {
      type: 'constraint-renamed',
      table: ORDERS,
      oid: 4,
      before: 'orders_client_order_id_key',
      after: 'orders_client_order_uq'
    };

    expect(sqlOf(change)).toBe(
      'ALTER TABLE trading.orders RENAME CONSTRAINT orders_client_order_id_key TO orders_client_order_uq;'
    );
  });

  test('writes a constraint made again under another name in one statement', () => {
    const change: Change = {
      type: 'constraint-made-again',
      table: ORDERS,
      before: constraint('orders_client_order_id_key', 'UNIQUE (client_order_id)'),
      after: constraint('orders_client_order_uq', 'UNIQUE (client_order_id)')
    };

    expect(sqlOf(change)).toBe(
      'ALTER TABLE trading.orders DROP CONSTRAINT orders_client_order_id_key, ADD CONSTRAINT orders_client_order_uq UNIQUE (client_order_id);'
    );
  });

  test('writes a constraint changed as dropped and added again with the later definition', () => {
    const change: Change = {
      type: 'constraint-changed',
      table: at('fills', 'trading'),
      before: constraint(
        'fills_order_id_fkey',
        'FOREIGN KEY (order_id) REFERENCES trading.orders(id)',
        {
          kind: 'foreign-key'
        }
      ),
      after: constraint(
        'fills_order_id_fkey',
        'FOREIGN KEY (order_id) REFERENCES trading.orders(id) ON DELETE CASCADE',
        { kind: 'foreign-key' }
      ),
      fields: ['onDelete', 'definition']
    };

    expect(sqlOf(change)).toBe(
      'ALTER TABLE trading.fills DROP CONSTRAINT fills_order_id_fkey, ADD CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id) REFERENCES trading.orders(id) ON DELETE CASCADE;'
    );
  });
});

describe('changeSql, indexes', () => {
  const printed = 'CREATE UNIQUE INDEX candles_open_idx ON market.candles USING btree (open_time)';

  test('writes an index added as its definition', () => {
    const change: Change = {
      type: 'index-added',
      table: at('candles', 'market'),
      index: indexOf('candles_open_idx', printed, { unique: true })
    };

    expect(sqlOf(change)).toBe(`${printed};`);
  });

  test('writes an index removed in the schema of its table', () => {
    const change: Change = {
      type: 'index-removed',
      table: at('candles', 'market'),
      index: indexOf('candles_open_idx', printed)
    };

    expect(sqlOf(change)).toBe('DROP INDEX market.candles_open_idx;');
  });

  test('writes an index renamed', () => {
    const change: Change = {
      type: 'index-renamed',
      table: ORDERS,
      oid: 3,
      before: 'orders_created_at_idx',
      after: 'orders_created_idx'
    };

    expect(sqlOf(change)).toBe(
      'ALTER INDEX trading.orders_created_at_idx RENAME TO orders_created_idx;'
    );
  });

  test('writes an index changed as dropped and made again', () => {
    const change: Change = {
      type: 'index-changed',
      table: ORDERS,
      before: indexOf(
        'orders_created_at_idx',
        'CREATE INDEX orders_created_at_idx ON trading.orders USING btree (created_at)'
      ),
      after: indexOf(
        'orders_created_at_idx',
        'CREATE UNIQUE INDEX orders_created_at_idx ON trading.orders USING btree (created_at)',
        { unique: true }
      ),
      fields: ['unique', 'definition']
    };

    expect(sqlOf(change)).toBe(
      [
        'DROP INDEX trading.orders_created_at_idx;',
        'CREATE UNIQUE INDEX orders_created_at_idx ON trading.orders USING btree (created_at);'
      ].join('\n')
    );
  });
});

// The comment line of a rename that cannot be written because the name it gives is held by another
// object of the earlier schema, as the writers say it
function held(what: string, name: string): string {
  return `${CANNOT_WRITE}the name ${name} is held by another ${what} when this rename runs, which a drop or a rename of that ${what} frees only later`;
}

describe('changeSql, renames that another object of the same name would block', () => {
  // Tables `a` and `b` of `public` as they were, and as they are once the two swap names
  const swapped = contextOf(
    snapshotOf([tableOf(1, 'b'), tableOf(2, 'a')]),
    snapshotOf([tableOf(1, 'a'), tableOf(2, 'b')])
  );

  test('says it cannot write a table renamed to the name of a table that is dropped', () => {
    const change: Change = { type: 'table-renamed', before: at('a'), after: at('b') };
    const context = contextOf(
      snapshotOf([tableOf(1, 'b')]),
      snapshotOf([tableOf(1, 'a'), tableOf(2, 'b')])
    );

    expect(sqlOf(change, context)).toBe(held('table', 'b'));
  });

  test('says it cannot write either rename of two tables swapping names', () => {
    const first: Change = { type: 'table-renamed', before: at('a'), after: at('b') };
    const second: Change = { type: 'table-renamed', before: at('b'), after: at('a') };

    expect(sqlOf(first, swapped)).toBe(held('table', 'b'));
    expect(sqlOf(second, swapped)).toBe(held('table', 'a'));
  });

  test('says it cannot write the first rename of a chain, and writes the last', () => {
    const context = contextOf(
      snapshotOf([tableOf(1, 'b'), tableOf(2, 'c')]),
      snapshotOf([tableOf(1, 'a'), tableOf(2, 'b')])
    );
    const first: Change = { type: 'table-renamed', before: at('a'), after: at('b') };
    const last: Change = { type: 'table-renamed', before: at('b'), after: at('c') };

    expect(sqlOf(first, context)).toBe(held('table', 'b'));
    expect(sqlOf(last, context)).toBe('ALTER TABLE public.b RENAME TO c;');
  });

  test('writes a table renamed to a name that only another schema holds', () => {
    const change: Change = { type: 'table-renamed', before: at('a'), after: at('b') };
    const context = contextOf(
      snapshotOf([tableOf(1, 'b')]),
      snapshotOf([tableOf(1, 'a'), tableOf(2, 'b', [], { namespace: 'market' })])
    );

    expect(sqlOf(change, context)).toBe('ALTER TABLE public.a RENAME TO b;');
  });

  test('says it cannot write a table moved to a schema that holds a table of its name', () => {
    const change: Change = {
      type: 'table-moved',
      before: at('a', 'trading'),
      after: at('a', 'market')
    };
    const context = contextOf(
      snapshotOf([tableOf(1, 'a', [], { namespace: 'market' })]),
      snapshotOf([
        tableOf(1, 'a', [], { namespace: 'trading' }),
        tableOf(2, 'a', [], { namespace: 'market' })
      ])
    );

    expect(sqlOf(change, context)).toBe(held('table', 'a'));
  });

  test('says it cannot write a table moved and renamed to a name its own schema holds', () => {
    const change: Change = {
      type: 'table-moved',
      before: at('a', 'trading'),
      after: at('b', 'market')
    };
    const context = contextOf(
      snapshotOf([tableOf(1, 'b', [], { namespace: 'market' })]),
      snapshotOf([
        tableOf(1, 'a', [], { namespace: 'trading' }),
        tableOf(2, 'b', [], { namespace: 'trading' })
      ])
    );

    expect(sqlOf(change, context)).toBe(held('table', 'b'));
  });

  test('says it cannot write an enum type renamed to the name of one that is dropped', () => {
    const change: Change = { type: 'enum-renamed', before: enumAt('a'), after: enumAt('b') };
    const context = contextOf(
      snapshotOf([], [enumOf(1, 'b', ['x'])]),
      snapshotOf([], [enumOf(1, 'a', ['x']), enumOf(2, 'b', ['y'])])
    );

    expect(sqlOf(change, context)).toBe(held('enum type', 'b'));
  });

  test('says it cannot write an enum type moved to a schema that holds a type of its name', () => {
    const change: Change = {
      type: 'enum-moved',
      before: enumAt('a', 'ref'),
      after: enumAt('a', 'market')
    };
    const context = contextOf(
      snapshotOf([], [enumOf(1, 'a', ['x'], { namespace: 'market' })]),
      snapshotOf(
        [],
        [
          enumOf(1, 'a', ['x'], { namespace: 'ref' }),
          enumOf(2, 'a', ['y'], { namespace: 'market' })
        ]
      )
    );

    expect(sqlOf(change, context)).toBe(held('enum type', 'a'));
  });

  test('says it cannot write two columns swapping names', () => {
    const before = snapshotOf([
      tableOf(1, 'orders', [columnOf('a', 'text'), columnOf('b', 'text')], { namespace: 'trading' })
    ]);
    const after = snapshotOf([
      tableOf(1, 'orders', [columnOf('b', 'text'), columnOf('a', 'text')], { namespace: 'trading' })
    ]);
    const first: Change = {
      type: 'column-renamed',
      table: ORDERS,
      attnum: 1,
      before: 'a',
      after: 'b'
    };
    const second: Change = {
      type: 'column-renamed',
      table: ORDERS,
      attnum: 2,
      before: 'b',
      after: 'a'
    };

    expect(sqlOf(first, contextOf(after, before))).toBe(held('column', 'b'));
    expect(sqlOf(second, contextOf(after, before))).toBe(held('column', 'a'));
  });

  test('says it cannot write a column renamed to the name of a column that is dropped', () => {
    const before = snapshotOf([
      tableOf(1, 'orders', [columnOf('a', 'text'), columnOf('b', 'text')], { namespace: 'trading' })
    ]);
    const after = snapshotOf([
      tableOf(1, 'orders', [columnOf('b', 'text')], { namespace: 'trading' })
    ]);
    const change: Change = {
      type: 'column-renamed',
      table: ORDERS,
      attnum: 1,
      before: 'a',
      after: 'b'
    };

    expect(sqlOf(change, contextOf(after, before))).toBe(held('column', 'b'));
  });

  test('says it cannot write a constraint renamed to the name of another of its table', () => {
    const first = constraint('k1', 'UNIQUE (a)', { oid: 4 });
    const second = constraint('k2', 'UNIQUE (b)', { oid: 5 });
    const before = snapshotOf([
      tableOf(1, 'orders', [], { namespace: 'trading', constraints: [first, second] })
    ]);
    const change: Change = {
      type: 'constraint-renamed',
      table: ORDERS,
      oid: 4,
      before: 'k1',
      after: 'k2'
    };

    expect(sqlOf(change, contextOf(before, before))).toBe(held('constraint', 'k2'));
  });

  test('says it cannot write an index renamed to the name of another of its table', () => {
    const first = indexOf('i1', 'CREATE INDEX i1 ON trading.orders USING btree (a)', { oid: 4 });
    const second = indexOf('i2', 'CREATE INDEX i2 ON trading.orders USING btree (b)', { oid: 5 });
    const before = snapshotOf([
      tableOf(1, 'orders', [], { namespace: 'trading', indexes: [first, second] })
    ]);
    const change: Change = {
      type: 'index-renamed',
      table: ORDERS,
      oid: 5,
      before: 'i2',
      after: 'i1'
    };

    expect(sqlOf(change, contextOf(before, before))).toBe(held('index', 'i1'));
  });
});

describe('changeSql, a key a foreign key points at', () => {
  // `trading.orders` (oid 1) with a unique constraint over its column 1, and `trading.fills` (oid
  // 2) with a foreign key to the columns given of it
  const unique = constraint('orders_ref_key', 'UNIQUE (ref)', { oid: 7, columns: [1] });
  const deferrable = constraint('orders_ref_key', 'UNIQUE (ref) DEFERRABLE', {
    oid: 7,
    columns: [1],
    deferrable: true
  });
  const foreignKey = (columns: number[]) =>
    constraint('fills_order_fkey', 'FOREIGN KEY (order_ref) REFERENCES trading.orders(ref)', {
      oid: 8,
      kind: 'foreign-key',
      references: {
        tableOid: 1,
        namespace: 'trading',
        name: 'orders',
        columns,
        columnNames: columns.map((attnum) => `c${attnum}`),
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      }
    });
  function pointing(columns: number[]): SqlContext {
    const snapshot = snapshotOf([
      tableOf(1, 'orders', [], { namespace: 'trading', constraints: [unique] }),
      tableOf(2, 'fills', [], { namespace: 'trading', constraints: [foreignKey(columns)] })
    ]);
    return contextOf(snapshot, snapshot);
  }
  const changed: Change = {
    type: 'constraint-changed',
    table: ORDERS,
    before: unique,
    after: deferrable,
    fields: ['deferrable', 'definition']
  };
  const why = `${CANNOT_WRITE}the constraint orders_ref_key is pointed at by the foreign key fills_order_fkey of fills, and PostgreSQL does not let a key go while a foreign key points at it`;

  test('says it cannot write a unique constraint changed that a foreign key points at', () => {
    expect(sqlOf(changed, pointing([1]))).toBe(why);
  });

  test('says it cannot write a constraint made again that a foreign key points at', () => {
    const change: Change = {
      type: 'constraint-made-again',
      table: ORDERS,
      before: unique,
      after: { ...unique, oid: 9 }
    };

    expect(sqlOf(change, pointing([1]))).toBe(why);
  });

  test('writes the change of a key that a foreign key points at over other columns', () => {
    expect(sqlOf(changed, pointing([2]))).toBe(
      'ALTER TABLE trading.orders DROP CONSTRAINT orders_ref_key, ADD CONSTRAINT orders_ref_key UNIQUE (ref) DEFERRABLE;'
    );
  });
});

describe('changeSql, constraints of a partition that its parent has', () => {
  const said =
    "-- no statement: the constraint is the partitioned table's, and the change of the partitioned table makes it on this partition too";
  const parent = { oid: 1, namespace: 'trading', name: 'orders', bound: 'DEFAULT' };
  const PARTITION = at('orders_2026', 'trading');
  const rule = (name: string) => constraint(name, 'CHECK ((qty > 0))', { kind: 'check' });

  // A snapshot of `trading.orders` and its partition `orders_2026`, which hold the checks given
  // (the partition holds them as it inherits them)
  function snapshotWith(...names: string[]) {
    return snapshotOf([
      tableOf(1, 'orders', [], {
        namespace: 'trading',
        kind: 'partitioned',
        constraints: names.map(rule)
      }),
      tableOf(2, 'orders_2026', [], {
        namespace: 'trading',
        partitionOf: parent,
        constraints: names.map(rule)
      })
    ]);
  }

  test('writes no statement for a check added that the parent adds', () => {
    const change: Change = {
      type: 'constraint-added',
      table: PARTITION,
      constraint: rule('orders_qty_chk')
    };

    expect(sqlOf(change, contextOf(snapshotWith('orders_qty_chk'), snapshotWith()))).toBe(said);
  });

  test('writes the statement of a check the partition adds that its parent lacks', () => {
    const change: Change = {
      type: 'constraint-added',
      table: PARTITION,
      constraint: rule('orders_qty_chk')
    };
    const after = snapshotOf([
      tableOf(1, 'orders', [], { namespace: 'trading', kind: 'partitioned' }),
      tableOf(2, 'orders_2026', [], {
        namespace: 'trading',
        partitionOf: parent,
        constraints: [rule('orders_qty_chk')]
      })
    ]);

    expect(sqlOf(change, contextOf(after, snapshotWith()))).toBe(
      'ALTER TABLE trading.orders_2026 ADD CONSTRAINT orders_qty_chk CHECK ((qty > 0));'
    );
  });

  test('writes no statement for a check removed that the parent drops', () => {
    const change: Change = {
      type: 'constraint-removed',
      table: PARTITION,
      constraint: rule('orders_qty_chk')
    };

    expect(sqlOf(change, contextOf(snapshotWith(), snapshotWith('orders_qty_chk')))).toBe(said);
  });

  test('writes no statement for a check renamed that the parent renames', () => {
    const change: Change = {
      type: 'constraint-renamed',
      table: PARTITION,
      oid: 1,
      before: 'orders_qty_chk',
      after: 'orders_quantity_chk'
    };
    const context = contextOf(snapshotWith('orders_quantity_chk'), snapshotWith('orders_qty_chk'));

    expect(sqlOf(change, context)).toBe(said);
  });

  test('writes no statement for a check changed or made again that the parent makes again', () => {
    const changed: Change = {
      type: 'constraint-changed',
      table: PARTITION,
      before: rule('orders_qty_chk'),
      after: rule('orders_qty_chk'),
      fields: ['definition']
    };
    const again: Change = {
      type: 'constraint-made-again',
      table: PARTITION,
      before: rule('orders_qty_chk'),
      after: rule('orders_qty_chk')
    };
    const context = contextOf(snapshotWith('orders_qty_chk'), snapshotWith('orders_qty_chk'));

    expect(sqlOf(changed, context)).toBe(said);
    expect(sqlOf(again, context)).toBe(said);
  });
});
