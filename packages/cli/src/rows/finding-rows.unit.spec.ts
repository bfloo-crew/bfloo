// `countedRows`, `notCountedRows` and `allNotCounted`: what a finding's `rows` holds for a count
// (the values shared, for duplicates) and for each way there is none, the query only for a count
// above 0, and the names the question gives; and, as of 2026-12-12, the records of the values a
// drop loses and of a dropped table

import { describe, expect, test } from 'bun:test';

import { allNotCounted, countedRows, notCountedRows } from './finding-rows.ts';
import {
  duplicates,
  everyRow,
  groupedAs,
  lostTable,
  lostValues,
  nulls,
  readAs,
  tableOf
} from './rows.fixtures.ts';
import { rowsQuery } from './sql.ts';

describe('countedRows', () => {
  test('holds the count, the table’s rows and the query to copy for NULLs found', () => {
    const rows = countedRows(
      nulls(0, tableOf('orders'), 'shipped_at'),
      { count: 12, tableRows: 48_310, values: null },
      true
    );

    expect(rows).toEqual({
      counted: 'null',
      count: 12,
      tableRows: 48_310,
      values: null,
      nameInTarget: null,
      query: 'SELECT * FROM public.orders WHERE shipped_at IS NOT DISTINCT FROM NULL LIMIT 100;',
      notCounted: null
    });
  });

  test('holds no query when no row was counted, as there is none to look at', () => {
    const rows = countedRows(
      nulls(0, tableOf('orders'), 'shipped_at'),
      { count: 0, tableRows: 48_310, values: null },
      true
    );

    expect(rows).toMatchObject({ count: 0, tableRows: 48_310, query: null, notCounted: null });
  });

  test('holds no query for a count above 0 when the caller says there may be none', () => {
    const rows = countedRows(
      nulls(0, tableOf('orders'), 'shipped_at'),
      { count: 12, tableRows: 48_310, values: null },
      false
    );

    expect(rows).toMatchObject({ count: 12, tableRows: 48_310, query: null, notCounted: null });
  });

  test('holds the counts and the query of the rows that hold a value in a dropped column', () => {
    const question = readAs(lostValues(2, tableOf('orders'), 'nickname', []), {
      kind: 'own',
      children: false
    });

    const rows = countedRows(question, { count: 48_102, tableRows: 48_310, values: null }, true);

    expect(rows).toEqual({
      counted: 'value',
      count: 48_102,
      tableRows: 48_310,
      values: null,
      nameInTarget: null,
      query: 'SELECT * FROM ONLY public.orders WHERE nickname IS DISTINCT FROM NULL LIMIT 100;',
      notCounted: null
    });
  });

  test('holds the query of the rows a dropped table loses, FROM ONLY a plain one and through a partitioned one', () => {
    const plain = readAs(lostTable(0, tableOf('audit_log'), []), { kind: 'own', children: true });
    const partitioned = readAs(lostTable(1, tableOf('events'), []), {
      kind: 'partitions',
      foreign: false
    });
    const counts = { count: 3, tableRows: 3, values: null };

    expect([
      countedRows(plain, counts, true).query,
      countedRows(partitioned, counts, true).query
    ]).toEqual([
      'SELECT * FROM ONLY public.audit_log LIMIT 100;',
      'SELECT * FROM public.events LIMIT 100;'
    ]);
    expect(countedRows(plain, counts, true)).toMatchObject({ counted: 'all' });
  });

  test('holds no query for a dropped table whose count is 0, nor for one the caller says has none', () => {
    const question = readAs(lostTable(0, tableOf('events'), []), {
      kind: 'partitions',
      foreign: true
    });

    const none = { count: 0, tableRows: 0, values: null };

    expect(countedRows(question, none, true).query).toBeNull();
    expect(countedRows(question, { count: 4, tableRows: 4, values: null }, false).query).toBeNull();
  });

  test('holds the query of every row for a count of a table’s rows', () => {
    const rows = countedRows(
      everyRow(1, tableOf('appointments')),
      { count: 3120, tableRows: 3120, values: null },
      true
    );

    expect(rows).toMatchObject({
      counted: 'all',
      count: 3120,
      tableRows: 3120,
      query: 'SELECT * FROM public.appointments LIMIT 100;'
    });
  });

  test('holds the target’s name a question gives for what the change renames', () => {
    const rows = countedRows(
      nulls(0, tableOf('orders'), 'shipped', 'public.orders.shipped'),
      { count: 1, tableRows: 2, values: null },
      true
    );

    expect(rows.nameInTarget).toBe('public.orders.shipped');
  });

  test('holds the values shared and the query of the rows that share them for duplicates found', () => {
    const question = groupedAs(
      duplicates(2, tableOf('orders'), ['number'], { nameInTarget: 'public.bills' })
    );

    const rows = countedRows(question, { count: 7, tableRows: 48_310, values: 3 }, true);

    expect(rows).toEqual({
      counted: 'duplicate',
      count: 7,
      tableRows: 48_310,
      values: 3,
      nameInTarget: 'public.bills',
      query: rowsQuery(question),
      notCounted: null
    });
  });

  test('holds no query when no value is held by two rows', () => {
    const question = groupedAs(duplicates(2, tableOf('orders'), ['number']));

    const none = { count: 0, tableRows: 10, values: 0 };

    expect(countedRows(question, none, true)).toMatchObject({ values: 0, query: null });
  });
});

describe('notCountedRows', () => {
  test('holds the reason and no number, no table size and no query', () => {
    const rows = notCountedRows(nulls(0, tableOf('orders'), 'shipped_at'), 'locked');

    expect(rows).toEqual({
      counted: 'null',
      count: null,
      tableRows: null,
      values: null,
      nameInTarget: null,
      query: null,
      notCounted: 'locked'
    });
  });

  test('keeps what the count would have been of, and the target’s name for it', () => {
    const rows = notCountedRows(everyRow(1, tableOf('orders'), 'public.orders'), 'drift');

    expect(rows).toMatchObject({
      counted: 'all',
      nameInTarget: 'public.orders',
      notCounted: 'drift'
    });
  });
});

describe('allNotCounted', () => {
  test('gives every question the same reason, by its finding, in the questions’ order', () => {
    const questions = [
      nulls(4, tableOf('orders'), 'shipped_at'),
      everyRow(1, tableOf('invoices')),
      nulls(9, tableOf('orders'), 'paid_at')
    ];

    const all = allNotCounted(questions, 'no_watch');

    expect([...all.keys()]).toEqual([4, 1, 9]);
    expect([...all.values()].map(({ notCounted }) => notCounted)).toEqual([
      'no_watch',
      'no_watch',
      'no_watch'
    ]);
  });

  test('gives none for no question', () => {
    expect(allNotCounted([], 'drift').size).toBe(0);
  });
});
