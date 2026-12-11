// `tableScanSql`, `duplicateScanSql`, `rowsQuery` and `answerColumn`: the one statement that reads
// a table for all its questions of NULLs and rows, the one that groups a table by a key (each
// column cast to its class's input type and under its collation, the NULL keys apart unless the
// key counts them as equal), the query to copy for NULLs, for every row and for duplicates, the
// column each answer is read from, and the names written as PostgreSQL's SQL takes them, odd ones
// quoted

import { describe, expect, test } from 'bun:test';

import { at } from '../review/review.fixtures.ts';
import { duplicates, everyRow, groupedAs, nulls } from './rows.fixtures.ts';
import { answerColumn, duplicateScanSql, rowsQuery, tableScanSql } from './sql.ts';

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

describe('duplicateScanSql', () => {
  test('groups the table by the key cast to its class’s type under its collation, the NULL keys apart', () => {
    const sql = duplicateScanSql(groupedAs(duplicates(0, at('orders'), ['number'])));

    expect(sql).toBe(
      'SELECT coalesce(sum(n), 0) AS table_rows, count(*) FILTER (WHERE n > 1 AND NOT null_key) AS "values", coalesce(sum(n) FILTER (WHERE n > 1 AND NOT null_key), 0) AS count FROM (SELECT count(*) AS n, (number IS NOT DISTINCT FROM NULL) AS null_key FROM public.orders GROUP BY number::text COLLATE pg_catalog."default", (number IS NOT DISTINCT FROM NULL)) AS bfloo_groups'
    );
  });

  test('takes a row with a NULL in any key column as a NULL key', () => {
    const sql = duplicateScanSql(groupedAs(duplicates(0, at('orders'), ['a', 'b'])));

    expect(sql).toContain(
      '(a IS NOT DISTINCT FROM NULL OR b IS NOT DISTINCT FROM NULL) AS null_key FROM public.orders GROUP BY a::text COLLATE pg_catalog."default", b::text COLLATE pg_catalog."default", (a IS NOT DISTINCT FROM NULL OR b IS NOT DISTINCT FROM NULL)'
    );
  });

  test('counts a NULL key as one value like any other under NULLS NOT DISTINCT', () => {
    const question = duplicates(0, at('orders'), ['a', 'b'], { nullsNotDistinct: true });

    expect(duplicateScanSql(groupedAs(question))).toBe(
      'SELECT coalesce(sum(n), 0) AS table_rows, count(*) FILTER (WHERE n > 1) AS "values", coalesce(sum(n) FILTER (WHERE n > 1), 0) AS count FROM (SELECT count(*) AS n FROM public.orders GROUP BY a::text COLLATE pg_catalog."default", b::text COLLATE pg_catalog."default") AS bfloo_groups'
    );
  });

  test('writes no cast for a polymorphic class and no collation for a type with none', () => {
    const question = groupedAs(duplicates(0, at('orders'), ['tags', 'code']), [
      { column: 'tags', inputType: null, collation: null },
      { column: 'code', inputType: 'public.citext', collation: 'public.ci' }
    ]);

    expect(duplicateScanSql(question)).toContain(
      'GROUP BY tags, code::public.citext COLLATE public.ci,'
    );
  });

  test('quotes a name that needs it, and keeps SQL in a name inside it', () => {
    const table = at('Order Items', 'Sales');
    const question = groupedAs(duplicates(0, table, ['order', "x'; DELETE FROM t; --"]));

    const sql = duplicateScanSql(question);

    expect(sql).toContain('FROM "Sales"."Order Items" GROUP BY "order"::text');
    expect(sql).toContain(`"x'; DELETE FROM t; --"::text COLLATE`);
  });
});

describe('rowsQuery', () => {
  test('lists the rows that share a value of a key, grouped together, the NULL keys left out', () => {
    const question = groupedAs(duplicates(0, at('customers'), ['email', 'region']), [
      { column: 'email', inputType: 'text', collation: 'public.ci' },
      { column: 'region', inputType: 'integer', collation: null }
    ]);

    expect(rowsQuery(question)).toBe(
      'SELECT * FROM (SELECT *, count(*) OVER (PARTITION BY email::text COLLATE public.ci, region::integer) AS bfloo_shared FROM public.customers WHERE email IS DISTINCT FROM NULL AND region IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY email::text COLLATE public.ci, region::integer LIMIT 100;'
    );
  });

  test('keeps the rows with a NULL key for a key that counts NULLs as equal', () => {
    const question = groupedAs(duplicates(0, at('codes'), ['code'], { nullsNotDistinct: true }), [
      { column: 'code', inputType: 'text', collation: null }
    ]);

    expect(rowsQuery(question)).toBe(
      'SELECT * FROM (SELECT *, count(*) OVER (PARTITION BY code::text) AS bfloo_shared FROM public.codes) shared WHERE bfloo_shared > 1 ORDER BY code::text LIMIT 100;'
    );
  });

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
