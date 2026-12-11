// `tableScanSql`, `rowsQuery` and `answerColumn`: the one statement that reads a table for all its
// questions, the query to copy for NULLs and for every row, the column each answer is read from,
// and the names written as PostgreSQL's SQL takes them, odd ones quoted

import { describe, expect, test } from 'bun:test';

import { at } from '../review/review.fixtures.ts';
import { answerColumn, rowsQuery, tableScanSql } from './sql.ts';
import type { RowQuestion } from './types.ts';

// A question about the NULLs of a column of a table, for the finding at a place
function nulls(finding: number, table: RowQuestion['table'], column: string): RowQuestion {
  return { finding, table, column, counted: 'null', nameInTarget: null };
}

// A question about every row of a table, for the finding at a place
function everyRow(finding: number, table: RowQuestion['table']): RowQuestion {
  return { finding, table, column: null, counted: 'all', nameInTarget: null };
}

describe('tableScanSql', () => {
  test('reads a table once for the rows it holds and the NULLs of one column', () => {
    const sql = tableScanSql(at('orders'), [nulls(0, at('orders'), 'shipped_at')]);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q0 FROM public.orders'
    );
  });

  test('reads a table once for all its questions: one count of NULLs for each', () => {
    const sql = tableScanSql(at('orders'), [
      nulls(0, at('orders'), 'shipped_at'),
      nulls(3, at('orders'), 'paid_at')
    ]);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q3 FROM public.orders'
    );
  });

  test('adds nothing for a question about every row, whose answer is the table’s rows', () => {
    const sql = tableScanSql(at('orders'), [everyRow(1, at('orders'))]);

    expect(sql).toBe('SELECT count(*) AS table_rows FROM public.orders');
  });

  test('adds a count of NULLs only for the questions that ask for them, among every row’s', () => {
    const sql = tableScanSql(at('orders'), [
      everyRow(0, at('orders')),
      nulls(2, at('orders'), 'paid_at')
    ]);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q2 FROM public.orders'
    );
  });

  test('writes a table in another schema with its schema', () => {
    const table = at('orders', 'archive');

    expect(tableScanSql(table, [nulls(0, table, 'paid_at')])).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q0 FROM archive.orders'
    );
  });

  test('quotes a name that needs it: capitals, spaces, a keyword, a quote mark', () => {
    const table = at('Order Items', 'Sales');
    const sql = tableScanSql(table, [
      nulls(0, table, 'Shipped At'),
      nulls(1, table, 'order'),
      nulls(2, table, 'say "hi"')
    ]);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE "Shipped At" IS NOT DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE "order" IS NOT DISTINCT FROM NULL) AS q1, count(*) FILTER (WHERE "say ""hi""" IS NOT DISTINCT FROM NULL) AS q2 FROM "Sales"."Order Items"'
    );
  });

  test('keeps a name with SQL in it inside one quoted name, so it runs as a name and nothing else', () => {
    const table = at('orders; DROP TABLE users; --');
    const sql = tableScanSql(table, [nulls(0, table, "x'; DELETE FROM orders; --")]);

    expect(sql).toBe(
      `SELECT count(*) AS table_rows, count(*) FILTER (WHERE "x'; DELETE FROM orders; --" IS NOT DISTINCT FROM NULL) AS q0 FROM public."orders; DROP TABLE users; --"`
    );
  });
});

describe('rowsQuery', () => {
  test('lists the rows that hold NULL in the column, a hundred at most', () => {
    expect(rowsQuery(nulls(0, at('orders'), 'shipped'))).toBe(
      'SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;'
    );
  });

  test('lists the rows of the table when every row is counted', () => {
    expect(rowsQuery(everyRow(0, at('orders')))).toBe('SELECT * FROM public.orders LIMIT 100;');
  });

  test('writes the names the target has, quoted where they need it', () => {
    const table = at('Order Items', 'Sales');

    expect(rowsQuery(nulls(0, table, 'order'))).toBe(
      'SELECT * FROM "Sales"."Order Items" WHERE "order" IS NOT DISTINCT FROM NULL LIMIT 100;'
    );
  });

  test('is one statement, whatever the names say', () => {
    const table = at('orders');

    expect(rowsQuery(nulls(0, table, "x'; DELETE FROM orders; --"))).toBe(
      `SELECT * FROM public.orders WHERE "x'; DELETE FROM orders; --" IS NOT DISTINCT FROM NULL LIMIT 100;`
    );
  });
});

describe('answerColumn', () => {
  test('names the column that answers a count of NULLs after its finding', () => {
    expect(answerColumn(nulls(7, at('orders'), 'paid_at'))).toBe('q7');
  });

  test('names the table’s rows as the column that answers a count of every row', () => {
    expect(answerColumn(everyRow(7, at('orders')))).toBe('table_rows');
  });

  test('names a column of a scan as the scan writes it', () => {
    const question = nulls(3, at('orders'), 'paid_at');

    expect(tableScanSql(at('orders'), [question])).toContain(`AS ${answerColumn(question)} FROM`);
  });
});
