// The SQL of a table added where it is more than its columns: the keys in the order PostgreSQL
// needs them, a NOT NULL that is NOT VALID, the checks a partition gets from its parent, an index
// that is not valid, and a column that cannot be written

import { describe, expect, test } from 'bun:test';

import type { TableAdded } from '../diff/types.ts';
import type { SnapshotTable } from '../snapshot/types.ts';
import { changeSql } from './change-sql.ts';
import { CANNOT_WRITE } from './constants.ts';
import { at, constraint, indexOf } from './review.fixtures.ts';
import { columnOf, contextOf, snapshotOf, tableOf } from './sql.fixtures.ts';

// The change that adds a table of `public`
function addedOf(name: string, tableKind: TableAdded['tableKind'] = 'table'): TableAdded {
  return { type: 'table-added', table: at(name), tableKind };
}

// The SQL of a table added, written from the snapshot that holds the tables given
function sqlOf(change: TableAdded, ...tables: SnapshotTable[]): string {
  return changeSql(change, contextOf(snapshotOf(tables)));
}

describe('the SQL of a table added', () => {
  test('puts a foreign key after every other key and index, however they are named', () => {
    const table = tableOf(1, 'fills', [columnOf('id'), columnOf('order_id')], {
      constraints: [
        constraint('fills_order_id_fkey', 'FOREIGN KEY (order_id) REFERENCES public.orders(id)', {
          kind: 'foreign-key'
        }),
        constraint('fills_pkey', 'PRIMARY KEY (id)', { kind: 'primary-key' })
      ],
      indexes: [indexOf('fills_idx', 'CREATE INDEX fills_idx ON public.fills USING btree (id)')]
    });

    expect(sqlOf(addedOf('fills'), table).split('\n')).toEqual([
      'CREATE TABLE public.fills (id integer, order_id integer);',
      'ALTER TABLE public.fills ADD CONSTRAINT fills_pkey PRIMARY KEY (id);',
      'CREATE INDEX fills_idx ON public.fills USING btree (id);',
      'ALTER TABLE public.fills ADD CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);'
    ]);
  });

  test('adds a NOT NULL that is NOT VALID after the table', () => {
    const table = tableOf(1, 'orders', [
      columnOf('venue', 'text', { notNull: true, notNullValidated: false })
    ]);

    expect(sqlOf(addedOf('orders'), table).split('\n')).toEqual([
      'CREATE TABLE public.orders (venue text);',
      'ALTER TABLE public.orders ADD NOT NULL venue NOT VALID;'
    ]);
  });

  test('writes a column serial makes as serial', () => {
    const table = tableOf(1, 'orders', [
      columnOf('id', 'integer', {
        notNull: true,
        default: "nextval('public.orders_id_seq'::regclass)"
      })
    ]);

    expect(sqlOf(addedOf('orders'), table)).toBe('CREATE TABLE public.orders (id serial);');
  });

  test('says it cannot write a table with a column that draws from another sequence', () => {
    const table = tableOf(1, 'orders', [
      columnOf('id', 'integer', { notNull: true, default: "nextval('public.ids'::regclass)" })
    ]);

    expect(sqlOf(addedOf('orders'), table)).toBe(
      `${CANNOT_WRITE}the column id draws its default from a sequence the schema compared does not hold`
    );
  });

  test('leaves out the checks a partition gets from its parent', () => {
    const check = constraint('ticks_price_check', 'CHECK ((price > 0))', { kind: 'check' });
    const own = constraint('ticks_2026_12_ts_check', 'CHECK ((ts > 0))', { kind: 'check' });
    const parent = tableOf(1, 'ticks', [columnOf('price'), columnOf('ts')], {
      kind: 'partitioned',
      partitionKey: 'RANGE (ts)',
      constraints: [check]
    });
    const partition = tableOf(2, 'ticks_2026_12', [columnOf('price'), columnOf('ts')], {
      partitionOf: { oid: 1, namespace: 'public', name: 'ticks', bound: 'DEFAULT' },
      constraints: [check, own]
    });

    expect(sqlOf(addedOf('ticks_2026_12'), parent, partition).split('\n')).toEqual([
      'CREATE TABLE public.ticks_2026_12 PARTITION OF public.ticks DEFAULT;',
      'ALTER TABLE public.ticks_2026_12 ADD CONSTRAINT ticks_2026_12_ts_check CHECK ((ts > 0));'
    ]);
  });

  test('writes a partition that is itself partitioned with its own key', () => {
    const parent = tableOf(1, 'ticks', [columnOf('ts')], {
      kind: 'partitioned',
      partitionKey: 'RANGE (ts)'
    });
    const partition = tableOf(2, 'ticks_2026', [columnOf('ts')], {
      kind: 'partitioned',
      partitionKey: 'LIST (region)',
      partitionOf: {
        oid: 1,
        namespace: 'public',
        name: 'ticks',
        bound: "FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')"
      }
    });

    expect(sqlOf(addedOf('ticks_2026', 'partitioned'), parent, partition)).toBe(
      "CREATE TABLE public.ticks_2026 PARTITION OF public.ticks FOR VALUES FROM ('2026-01-01') TO ('2027-01-01') PARTITION BY LIST (region);"
    );
  });

  test('says it cannot make an index that is not valid, and writes the rest', () => {
    const table = tableOf(1, 'orders', [columnOf('id')], {
      indexes: [
        indexOf('orders_id_idx', 'CREATE INDEX orders_id_idx ON public.orders USING btree (id)', {
          valid: false
        })
      ]
    });

    expect(sqlOf(addedOf('orders'), table).split('\n')).toEqual([
      'CREATE TABLE public.orders (id integer);',
      `${CANNOT_WRITE}the index orders_id_idx on orders is INVALID, which CREATE INDEX cannot make`
    ]);
  });

  test('writes an index of a partitioned table that is not valid yet as its definition', () => {
    const definition = 'CREATE INDEX ticks_ts_idx ON ONLY public.ticks USING btree (ts)';
    const table = tableOf(1, 'ticks', [columnOf('ts')], {
      kind: 'partitioned',
      partitionKey: 'RANGE (ts)',
      indexes: [indexOf('ticks_ts_idx', definition, { valid: false })]
    });

    expect(sqlOf(addedOf('ticks', 'partitioned'), table).split('\n')).toEqual([
      'CREATE TABLE public.ticks (ts integer) PARTITION BY RANGE (ts);',
      `${definition};`
    ]);
  });
});
