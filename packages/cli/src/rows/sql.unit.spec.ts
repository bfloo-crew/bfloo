// `tableScanSql`, `duplicateScanSql`, `rowsQuery` and `answerColumn`: the one statement that reads
// a table for all its questions of NULLs and rows, the one that groups a table by a key (each
// column cast to its class's input type and under its collation, the NULL keys apart unless the
// key counts them as equal), the query to copy for NULLs, for every row and for duplicates, the
// column each answer is read from, and the names written as PostgreSQL's SQL takes them, odd ones
// quoted; and, as of 2026-12-12, the filter for the values a dropped column holds, `FROM ONLY` for
// a drop and the query to copy for one; and the one for the rows a foreign key refuses (as of
// 2026-12-12): its key set for MATCH SIMPLE and FULL, each pair compared by its own operator and
// cast by the types printed, the referenced collation, `ONLY` by each table's kind, a table the
// change adds, and the query to copy; and, as of 2026-12-18, the scan of a table for the rows that
// hold an enum label (one question, two, two columns, an array's text cast, a label that needs
// escaping, `FROM ONLY`) and the query to copy for it; and, as of 2026-12-20, the scan and the query
// of a narrower type, whose tests run under the pinned path

import { describe, expect, test } from 'bun:test';

import type { Narrowing } from '../findings/type-changes.ts';
import { at } from '../review/review.fixtures.ts';
import { PIN_SEARCH_PATH } from './constants.ts';
import {
  checkedAs,
  checking,
  duplicates,
  equalityOf,
  everyRow,
  groupedAs,
  keyExpression,
  labelled,
  lostTable,
  lostValues,
  notFitting,
  nulls,
  pointedAs,
  pointing,
  readAs
} from './rows.fixtures.ts';
import {
  answerColumn,
  changedColumn,
  checkScanSql,
  duplicateScanSql,
  labelColumn,
  labelRowsQuery,
  labelScanSql,
  orphanScanSql,
  rowsQuery,
  tableScanSql
} from './sql.ts';
import type { KeySource, ReadyForeignKeyQuestion } from './types.ts';

// How the catalog says a plain table with no inheritance child is read: its own rows
const OWN = { kind: 'own', children: false } as const;

// A key place that is a column, as a grouped key holds it
function column(name: string): KeySource {
  return { kind: 'column', column: name };
}

describe('tableScanSql', () => {
  test('reads a table once for the rows it holds and the NULLs of one column', () => {
    const sql = tableScanSql(at('orders'), [nulls(0, at('orders'), 'shipped_at')], false);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q0 FROM public.orders'
    );
  });

  test('reads a table once for all its questions: one count of NULLs for each', () => {
    const sql = tableScanSql(
      at('orders'),
      [nulls(0, at('orders'), 'shipped_at'), nulls(3, at('orders'), 'paid_at')],
      false
    );

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q3 FROM public.orders'
    );
  });

  test('adds nothing for a question about every row, whose answer is the table’s rows', () => {
    const sql = tableScanSql(at('orders'), [everyRow(1, at('orders'))], false);

    expect(sql).toBe('SELECT count(*) AS table_rows FROM public.orders');
  });

  test('adds a count of NULLs only for the questions that ask for them, among every row’s', () => {
    const sql = tableScanSql(
      at('orders'),
      [everyRow(0, at('orders')), nulls(2, at('orders'), 'paid_at')],
      false
    );

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q2 FROM public.orders'
    );
  });

  test('reads the table’s own rows with ONLY, for a leaf of a table counted leaf by leaf', () => {
    const sql = tableScanSql(at('fp1'), [nulls(0, at('fp'), 'v'), everyRow(1, at('fp'))], true);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE v IS NOT DISTINCT FROM NULL) AS q0 FROM ONLY public.fp1'
    );
  });

  test('reads through the table, partitions and children included, when ONLY is false', () => {
    const question = nulls(0, at('fp'), 'v');

    expect(tableScanSql(at('fp'), [question], false)).toEndWith('FROM public.fp');
  });

  test('counts the rows that hold a value in a dropped column, as the column holds them, beside the NULLs', () => {
    const sql = tableScanSql(
      at('orders'),
      [
        readAs(lostValues(0, at('orders'), 'nickname', []), OWN),
        nulls(1, at('orders'), 'shipped_at'),
        readAs(lostTable(2, at('orders'), []), OWN)
      ],
      false
    );

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE nickname IS DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q1 FROM public.orders'
    );
  });

  test('reads a plain table with children FROM ONLY for a drop, so the children’s rows are not its own', () => {
    const question = readAs(lostTable(0, at('ip'), []), { kind: 'own', children: true });

    expect(tableScanSql(at('ip'), [question], true)).toBe(
      'SELECT count(*) AS table_rows FROM ONLY public.ip'
    );
  });

  test('writes a table in another schema with its schema', () => {
    const table = at('orders', 'archive');

    expect(tableScanSql(table, [nulls(0, table, 'paid_at')], false)).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q0 FROM archive.orders'
    );
  });

  test('quotes a name that needs it: capitals, spaces, a keyword, a quote mark', () => {
    const table = at('Order Items', 'Sales');
    const sql = tableScanSql(
      table,
      [nulls(0, table, 'Shipped At'), nulls(1, table, 'order'), nulls(2, table, 'say "hi"')],
      false
    );

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE "Shipped At" IS NOT DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE "order" IS NOT DISTINCT FROM NULL) AS q1, count(*) FILTER (WHERE "say ""hi""" IS NOT DISTINCT FROM NULL) AS q2 FROM "Sales"."Order Items"'
    );
  });

  test('keeps a name with SQL in it inside one quoted name, so it runs as a name and nothing else', () => {
    const table = at('orders; DROP TABLE users; --');
    const sql = tableScanSql(table, [nulls(0, table, "x'; DELETE FROM orders; --")], false);

    expect(sql).toBe(
      `SELECT count(*) AS table_rows, count(*) FILTER (WHERE "x'; DELETE FROM orders; --" IS NOT DISTINCT FROM NULL) AS q0 FROM public."orders; DROP TABLE users; --"`
    );
  });
});

describe('duplicateScanSql', () => {
  test('groups the table by the key cast to its class’s type under its collation, the NULL keys apart', () => {
    const sql = duplicateScanSql(groupedAs(duplicates(0, at('orders'), ['number'])));

    expect(sql).toBe(
      'SET LOCAL search_path = pg_catalog, pg_temp;\nSELECT coalesce(sum(n), 0) AS table_rows, count(*) FILTER (WHERE n > 1 AND NOT null_key) AS "values", coalesce(sum(n) FILTER (WHERE n > 1 AND NOT null_key), 0) AS count FROM (SELECT count(*) AS n, (number IS NOT DISTINCT FROM NULL) AS null_key FROM public.orders GROUP BY number::text COLLATE pg_catalog."default", (number IS NOT DISTINCT FROM NULL)) AS bfloo_groups'
    );
  });

  test('reads FROM ONLY a plain table, which a unique key on it covers alone, whatever children it has', () => {
    const question = groupedAs(duplicates(0, at('ip'), ['email']), undefined, true);

    expect(duplicateScanSql(question)).toContain(
      ' FROM ONLY public.ip GROUP BY email::text COLLATE pg_catalog."default"'
    );
  });

  test('reads through a partitioned table, whose key covers every partition', () => {
    const question = groupedAs(duplicates(0, at('p'), ['email']), undefined, false);

    const sql = duplicateScanSql(question);

    expect(sql).toContain(' FROM public.p GROUP BY ');
    expect(sql).not.toContain('ONLY');
  });

  test('starts every scan by pinning the search path for its transaction, plain keys too', () => {
    const sql = duplicateScanSql(groupedAs(duplicates(0, at('orders'), ['number'])));

    expect(sql.startsWith('SET LOCAL search_path = pg_catalog, pg_temp;\n')).toBe(true);
  });

  test('groups an expression as its print in parentheses, cast and collated, and tests it for NULL as grouped', () => {
    const question = duplicates(0, at('customers'), [keyExpression('lower(email)')]);

    expect(duplicateScanSql(groupedAs(question))).toBe(
      'SET LOCAL search_path = pg_catalog, pg_temp;\nSELECT coalesce(sum(n), 0) AS table_rows, count(*) FILTER (WHERE n > 1 AND NOT null_key) AS "values", coalesce(sum(n) FILTER (WHERE n > 1 AND NOT null_key), 0) AS count FROM (SELECT count(*) AS n, (((lower(email))::text COLLATE pg_catalog."default") IS NOT DISTINCT FROM NULL) AS null_key FROM public.customers GROUP BY (lower(email))::text COLLATE pg_catalog."default", (((lower(email))::text COLLATE pg_catalog."default") IS NOT DISTINCT FROM NULL)) AS bfloo_groups'
    );
  });

  test('mixes a column and an expression in one key, each tested for NULL in its own form', () => {
    const question = duplicates(0, at('customers'), ['region', keyExpression('lower(email)')]);

    expect(duplicateScanSql(groupedAs(question))).toContain(
      '(region IS NOT DISTINCT FROM NULL OR ((lower(email))::text COLLATE pg_catalog."default") IS NOT DISTINCT FROM NULL) AS null_key'
    );
  });

  test('guards each key with the condition, and groups the rows the index takes apart from the rest', () => {
    const question = duplicates(0, at('users'), ['handle'], { predicate: 'deleted_at IS NULL' });

    expect(duplicateScanSql(groupedAs(question))).toBe(
      'SET LOCAL search_path = pg_catalog, pg_temp;\nSELECT coalesce(sum(n), 0) AS table_rows, count(*) FILTER (WHERE n > 1 AND in_index AND NOT null_key) AS "values", coalesce(sum(n) FILTER (WHERE n > 1 AND in_index AND NOT null_key), 0) AS count FROM (SELECT count(*) AS n, (deleted_at IS NULL) IS TRUE AS in_index, ((CASE WHEN (deleted_at IS NULL) THEN handle::text COLLATE pg_catalog."default" END) IS NOT DISTINCT FROM NULL) AS null_key FROM public.users GROUP BY CASE WHEN (deleted_at IS NULL) THEN handle::text COLLATE pg_catalog."default" END, (deleted_at IS NULL) IS TRUE, ((CASE WHEN (deleted_at IS NULL) THEN handle::text COLLATE pg_catalog."default" END) IS NOT DISTINCT FROM NULL)) AS bfloo_groups'
    );
  });

  test('evaluates an expression only on the rows the condition takes, as the index does', () => {
    const question = duplicates(0, at('users'), [keyExpression('(code)::integer')], {
      predicate: "kind = 'numeric'::text"
    });

    expect(duplicateScanSql(groupedAs(question))).toContain(
      `GROUP BY CASE WHEN (kind = 'numeric'::text) THEN ((code)::integer)::text COLLATE pg_catalog."default" END,`
    );
  });

  test('counts a partial key whose NULLs count as equal by the condition alone', () => {
    const question = duplicates(0, at('users'), ['handle'], {
      predicate: 'deleted_at IS NULL',
      nullsNotDistinct: true
    });

    const sql = duplicateScanSql(groupedAs(question));

    expect(sql).toContain('FILTER (WHERE n > 1 AND in_index) AS "values"');
    expect(sql).not.toContain('null_key');
  });

  test('keeps the table’s rows whole: the sum of every group, those the index leaves out too', () => {
    const question = duplicates(0, at('users'), ['handle'], { predicate: 'deleted_at IS NULL' });

    expect(duplicateScanSql(groupedAs(question))).toContain('coalesce(sum(n), 0) AS table_rows');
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
      'SET LOCAL search_path = pg_catalog, pg_temp;\nSELECT coalesce(sum(n), 0) AS table_rows, count(*) FILTER (WHERE n > 1) AS "values", coalesce(sum(n) FILTER (WHERE n > 1), 0) AS count FROM (SELECT count(*) AS n FROM public.orders GROUP BY a::text COLLATE pg_catalog."default", b::text COLLATE pg_catalog."default") AS bfloo_groups'
    );
  });

  test('writes no cast for a polymorphic class and no collation for a type with none', () => {
    const question = groupedAs(duplicates(0, at('orders'), ['tags', 'code']), [
      { source: column('tags'), inputType: null, collation: null },
      { source: column('code'), inputType: 'public.citext', collation: 'public.ci' }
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
      { source: column('email'), inputType: 'text', collation: 'public.ci' },
      { source: column('region'), inputType: 'integer', collation: null }
    ]);

    expect(rowsQuery(question)).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY email::text COLLATE public.ci, region::integer) AS bfloo_shared FROM public.customers WHERE email IS DISTINCT FROM NULL AND region IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY email::text COLLATE public.ci, region::integer LIMIT 100;\nCOMMIT;'
    );
  });

  test('lists the rows FROM ONLY a plain table, as the scan reads them, and through a partitioned one', () => {
    const only = groupedAs(duplicates(0, at('ip'), ['email']), undefined, true);
    const through = groupedAs(duplicates(0, at('p'), ['email']), undefined, false);

    expect(rowsQuery(only)).toContain(
      ' FROM ONLY public.ip WHERE email IS DISTINCT FROM NULL) shared'
    );
    expect(rowsQuery(through)).toContain(
      ' FROM public.p WHERE email IS DISTINCT FROM NULL) shared'
    );
  });

  test('lists a count of NULLs and of every row through the table, even for a table counted leaf by leaf', () => {
    expect(rowsQuery(nulls(0, at('fp'), 'v'))).not.toContain('ONLY');
    expect(rowsQuery(everyRow(0, at('fp')))).not.toContain('ONLY');
  });

  test('keeps the rows with a NULL key for a key that counts NULLs as equal', () => {
    const question = groupedAs(duplicates(0, at('codes'), ['code'], { nullsNotDistinct: true }), [
      { source: column('code'), inputType: 'text', collation: null }
    ]);

    expect(rowsQuery(question)).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY code::text) AS bfloo_shared FROM public.codes) shared WHERE bfloo_shared > 1 ORDER BY code::text LIMIT 100;\nCOMMIT;'
    );
  });

  test('writes an expression as its print in parentheses, and opens with the search path the print was made under', () => {
    const question = groupedAs(duplicates(0, at('customers'), [keyExpression('lower(email)')]), [
      {
        source: { kind: 'expression', expression: 'lower(email)' },
        inputType: 'text',
        collation: 'public.ci'
      }
    ]);

    expect(rowsQuery(question)).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY (lower(email))::text COLLATE public.ci) AS bfloo_shared FROM public.customers WHERE ((lower(email))::text COLLATE public.ci) IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY (lower(email))::text COLLATE public.ci LIMIT 100;\nCOMMIT;'
    );
  });

  test('lists only the rows a condition takes, and tests the key for NULL in the CASE form', () => {
    const question = groupedAs(
      duplicates(0, at('users'), ['handle'], { predicate: 'deleted_at IS NULL' }),
      [{ source: column('handle'), inputType: 'text', collation: null }]
    );

    expect(rowsQuery(question)).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY CASE WHEN (deleted_at IS NULL) THEN handle::text END) AS bfloo_shared FROM public.users WHERE (deleted_at IS NULL) IS TRUE AND (CASE WHEN (deleted_at IS NULL) THEN handle::text END) IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY CASE WHEN (deleted_at IS NULL) THEN handle::text END LIMIT 100;\nCOMMIT;'
    );
  });

  test('keeps the NULL keys of a partial key that counts them as equal, the condition alone in the WHERE', () => {
    const question = groupedAs(
      duplicates(0, at('users'), ['handle'], {
        predicate: 'deleted_at IS NULL',
        nullsNotDistinct: true
      }),
      [{ source: column('handle'), inputType: 'text', collation: null }]
    );

    expect(rowsQuery(question)).toContain(
      'FROM public.users WHERE (deleted_at IS NULL) IS TRUE) shared'
    );
  });

  test('runs in a read-only transaction under the search path for a plain key too', () => {
    const question = groupedAs(duplicates(0, at('customers'), ['email']));

    expect(
      rowsQuery(question).startsWith(
        'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM (SELECT *, count(*)'
      )
    ).toBe(true);
    expect(rowsQuery(question).endsWith(' LIMIT 100;\nCOMMIT;')).toBe(true);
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

  test('lists the rows that hold a value in a dropped column FROM ONLY a plain table', () => {
    const question = readAs(lostValues(0, at('orders'), 'nickname', []), OWN);

    expect(rowsQuery(question)).toBe(
      'SELECT * FROM ONLY public.orders WHERE nickname IS DISTINCT FROM NULL LIMIT 100;'
    );
  });

  test('lists the rows of a dropped plain table FROM ONLY it', () => {
    const question = readAs(lostTable(0, at('audit_log'), []), OWN);

    expect(rowsQuery(question)).toBe('SELECT * FROM ONLY public.audit_log LIMIT 100;');
  });

  test('lists the rows of a dropped partitioned table through it, with the column’s WHERE for a column', () => {
    const partitions = { kind: 'partitions', foreign: false } as const;

    expect(rowsQuery(readAs(lostTable(0, at('events'), []), partitions))).toBe(
      'SELECT * FROM public.events LIMIT 100;'
    );
    expect(rowsQuery(readAs(lostValues(1, at('events'), 'kind', []), partitions))).toBe(
      'SELECT * FROM public.events WHERE kind IS DISTINCT FROM NULL LIMIT 100;'
    );
  });

  test('writes the names of a drop as SQL takes them, quoted where they need it', () => {
    const question = readAs(lostValues(0, at('Order Items', 'Sales'), 'order', []), OWN);

    expect(rowsQuery(question)).toBe(
      'SELECT * FROM ONLY "Sales"."Order Items" WHERE "order" IS DISTINCT FROM NULL LIMIT 100;'
    );
  });
});

describe('checkScanSql', () => {
  test('counts the rows and the rows whose check is false, under the pinned path and the head’s name', () => {
    const sql = checkScanSql(at('products'), false, {
      expression: 'price > 0::numeric',
      alias: 'products'
    });

    expect(sql).toBe(
      'SET LOCAL search_path = pg_catalog, pg_temp;\n' +
        'SELECT count(*) AS table_rows, count(*) FILTER (WHERE (price > 0::numeric) IS FALSE) AS count FROM public.products AS products'
    );
  });

  test('reads FROM ONLY a table for a NO INHERIT check or a leaf', () => {
    const sql = checkScanSql(at('products_a'), true, { expression: 'x > 0', alias: 'products' });

    expect(sql).toEndWith('FROM ONLY public.products_a AS products');
  });

  test('reads a table under the alias a whole-row reference prints, quoted when odd', () => {
    const sql = checkScanSql(at('Order Items', 'Sales'), false, {
      expression: '("Order Items".*) IS NOT NULL',
      alias: 'Order Items'
    });

    expect(sql).toContain('FROM "Sales"."Order Items" AS "Order Items"');
  });
});

describe('rowsQuery, a check', () => {
  test('lists the rows that break the check, in a read-only transaction under the pinned path', () => {
    const question = checkedAs(checking(0, at('products'), 'price > 0'), 'through');

    expect(rowsQuery(question)).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\n' +
        'SELECT * FROM public.products AS products WHERE (price > 0) IS FALSE LIMIT 100;\nCOMMIT;'
    );
  });

  test('reads a table renamed by its earlier name AS the head’s name, which the print has for it', () => {
    const question = checkedAs(
      checking(0, at('old_products'), '(products.*) IS NOT NULL', { alias: 'products' })
    );

    expect(rowsQuery(question)).toContain(
      'SELECT * FROM public.old_products AS products WHERE ((products.*) IS NOT NULL) IS FALSE'
    );
  });

  test('lists the rows of the table alone for a NO INHERIT check', () => {
    const question = checkedAs(checking(0, at('products'), 'price > 0'), 'only');

    expect(rowsQuery(question)).toContain('FROM ONLY public.products AS products');
  });
});

// The question of a foreign key of `orders.customer_id` to `customers.id`, as bigint by
// `pg_catalog.=`, read through neither table's children, with the parts the test sets
function pointer(
  parts: Partial<ReadyForeignKeyQuestion> = {},
  columns: string[] = ['customer_id']
): ReadyForeignKeyQuestion {
  return pointedAs(pointing(0, at('orders'), columns, at('customers')), parts);
}

describe('orphanScanSql, a foreign key (as of 2026-12-12)', () => {
  test('counts the rows and the rows whose key is set and matches no row, under the pinned path', () => {
    expect(orphanScanSql(pointer())).toBe(
      'SET LOCAL search_path = pg_catalog, pg_temp;\n' +
        'SELECT count(*) AS table_rows, count(*) FILTER (WHERE f.customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ONLY public.customers AS r WHERE r.id::bigint OPERATOR(pg_catalog.=) f.customer_id::bigint)) AS count FROM ONLY public.orders AS f'
    );
  });

  test('says a key set when no column is NULL for MATCH SIMPLE, and when some is not for MATCH FULL', () => {
    const question = pointing(0, at('orders'), ['a', 'b'], at('customers'));

    const simple = orphanScanSql(pointedAs(question));
    const full = orphanScanSql(pointedAs({ ...question, match: 'full' }));

    expect(simple).toContain('WHERE f.a IS NOT NULL AND f.b IS NOT NULL AND NOT EXISTS');
    expect(full).toContain('WHERE (f.a IS NOT NULL OR f.b IS NOT NULL) AND NOT EXISTS');
  });

  test('never tests a key with ROW(...) IS DISTINCT FROM NULL, which is true for a half-NULL row', () => {
    const question = pointing(0, at('orders'), ['a', 'b'], at('customers'));

    expect(orphanScanSql(pointedAs(question))).not.toContain('DISTINCT');
    expect(orphanScanSql(pointedAs(question))).not.toContain('ROW(');
  });

  test('compares each column pair by its own operator, named with its schema, in the key’s order', () => {
    const question = pointing(0, at('orders'), ['a', 'b'], at('customers'), {
      referenced: {
        added: false,
        table: at('customers'),
        compared: true,
        equalities: [
          equalityOf('x', { operator: { schema: 'ext', name: '=' }, referencedType: 'ext.citext' }),
          equalityOf('y')
        ]
      }
    });

    expect(orphanScanSql(pointedAs(question))).toContain(
      'r.x::ext.citext OPERATOR(ext.=) f.a::bigint AND r.y::bigint OPERATOR(pg_catalog.=) f.b::bigint'
    );
  });

  test('casts a side by the type given, and no side whose type is none, as a pseudo-type has', () => {
    const question = pointing(0, at('orders'), ['kind'], at('kinds'), {
      referenced: {
        added: false,
        table: at('kinds'),
        compared: true,
        equalities: [equalityOf('id', { referencedType: null, referencingType: null })]
      }
    });

    expect(orphanScanSql(pointedAs(question))).toContain(
      'WHERE r.id OPERATOR(pg_catalog.=) f.kind)'
    );
  });

  test.each([
    ['character', 'pg_catalog.bpchar'],
    ['bit', 'pg_catalog."bit"']
  ])(
    'casts the type %s the snapshot prints without its length as %s, which keeps every character',
    (printed, cast) => {
      const question = pointing(0, at('orders'), ['code'], at('codes'), {
        referenced: {
          added: false,
          table: at('codes'),
          compared: true,
          equalities: [equalityOf('code', { referencedType: printed, referencingType: printed })]
        }
      });

      expect(orphanScanSql(pointedAs(question))).toContain(
        `r.code::${cast} OPERATOR(pg_catalog.=) f.code::${cast}`
      );
    }
  );

  test('keeps a type printed with its length, which is as long as it says', () => {
    const question = pointing(0, at('orders'), ['code'], at('codes'), {
      referenced: {
        added: false,
        table: at('codes'),
        compared: true,
        equalities: [
          equalityOf('code', {
            referencedType: 'character(3)',
            referencingType: 'character varying(8)'
          })
        ]
      }
    });

    expect(orphanScanSql(pointedAs(question))).toContain('r.code::character(3) OPERATOR');
    expect(orphanScanSql(pointedAs(question))).toContain('f.code::character varying(8)');
  });

  test('compares under the referenced column’s collation where the two columns’ differ', () => {
    const sql = orphanScanSql(pointer({ collations: ['pg_catalog."C"'] }));

    expect(sql).toContain('f.customer_id::bigint COLLATE pg_catalog."C")');
  });

  test('writes no collation where the columns share one', () => {
    expect(orphanScanSql(pointer())).not.toContain('COLLATE');
  });

  test('reads each table ONLY when it is a plain table, and through it when it is partitioned', () => {
    const own = orphanScanSql(pointer());
    const referencing = orphanScanSql(pointer({ referencingOnly: false }));
    const referenced = orphanScanSql(pointer({ referencedOnly: false }));

    expect(own).toContain('FROM ONLY public.customers AS r');
    expect(own).toEndWith('FROM ONLY public.orders AS f');
    expect(referencing).toContain('FROM ONLY public.customers AS r');
    expect(referencing).toEndWith('FROM public.orders AS f');
    expect(referenced).toContain('FROM public.customers AS r');
    expect(referenced).toEndWith('FROM ONLY public.orders AS f');
  });

  test('counts the rows whose key is set for a table the change adds, with no table to read', () => {
    const question = pointedAs(
      pointing(0, at('orders'), ['shop_id'], at('shops'), {
        referenced: { added: true, table: at('shops') }
      })
    );

    expect(orphanScanSql(question)).toBe(
      'SET LOCAL search_path = pg_catalog, pg_temp;\n' +
        'SELECT count(*) AS table_rows, count(*) FILTER (WHERE f.shop_id IS NOT NULL) AS count FROM ONLY public.orders AS f'
    );
  });

  test('writes odd names quoted, with their schemas', () => {
    const question = pointedAs(
      pointing(0, at('Order Items', 'Sales'), ['Customer Id'], at('Customers', 'Crm'))
    );

    expect(orphanScanSql(question)).toContain(
      'r.id::bigint OPERATOR(pg_catalog.=) f."Customer Id"::bigint'
    );
    expect(orphanScanSql(question)).toContain('FROM ONLY "Crm"."Customers" AS r');
    expect(orphanScanSql(question)).toEndWith('FROM ONLY "Sales"."Order Items" AS f');
  });
});

describe('rowsQuery, a foreign key (as of 2026-12-12)', () => {
  test('lists the rows that match no row, in a read-only transaction under the pinned path', () => {
    expect(rowsQuery(pointer())).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\n' +
        'SELECT f.* FROM ONLY public.orders AS f WHERE f.customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ONLY public.customers AS r WHERE r.id::bigint OPERATOR(pg_catalog.=) f.customer_id::bigint) LIMIT 100;\nCOMMIT;'
    );
  });

  test('lists the rows that have a key for a table the change adds', () => {
    const question = pointedAs(
      pointing(0, at('orders'), ['shop_id'], at('shops'), {
        referenced: { added: true, table: at('shops') }
      })
    );

    expect(rowsQuery(question)).toContain(
      'SELECT f.* FROM ONLY public.orders AS f WHERE f.shop_id IS NOT NULL LIMIT 100;'
    );
  });
});

// What a pair narrows to, as the questions of a narrower type hold it (as of 2026-12-20)
const BIGINT_TO_INTEGER: Narrowing = {
  kind: 'range',
  type: 'integer',
  min: '-2147483648',
  max: '2147483647',
  rounds: false
};
// A numeric made smallint, which rounds
const NUMERIC_TO_SMALLINT: Narrowing = {
  kind: 'range',
  type: 'smallint',
  min: '-32768',
  max: '32767',
  rounds: true
};

describe('tableScanSql, a narrower type (as of 2026-12-20)', () => {
  test('counts the rows that fail and, where the pair changes a value, those it changes, under the pinned path', () => {
    const question = notFitting(3, at('orders'), 'amount', NUMERIC_TO_SMALLINT);

    expect(tableScanSql(at('orders'), [question], false)).toBe(
      `${PIN_SEARCH_PATH}\nSELECT count(*) AS table_rows,` +
        ' count(*) FILTER (WHERE round(amount) NOT BETWEEN -32768 AND 32767) AS q3,' +
        ' count(*) FILTER (WHERE (amount <> round(amount)) AND NOT (round(amount) NOT BETWEEN -32768 AND 32767)) AS q3_changed' +
        ' FROM public.orders'
    );
  });

  test('has no column of changed rows for a pair that changes no value', () => {
    const question = notFitting(3, at('orders'), 'qty', BIGINT_TO_INTEGER);

    const sql = tableScanSql(at('orders'), [question], false);

    expect(sql).toContain('qty NOT BETWEEN -2147483648 AND 2147483647) AS q3 FROM');
    expect(sql).not.toContain('_changed');
  });

  test('reads a table once for a question of NULLs and one of a narrower type', () => {
    const sql = tableScanSql(
      at('orders'),
      [nulls(0, at('orders'), 'shipped_at'), notFitting(1, at('orders'), 'qty', BIGINT_TO_INTEGER)],
      false
    );

    expect(sql.match(/SELECT count\(\*\) AS table_rows/g)).toHaveLength(1);
    expect(sql).toContain('shipped_at IS NOT DISTINCT FROM NULL) AS q0');
    expect(sql).toContain('AS q1 FROM public.orders');
  });

  test('reads the table’s own rows only for a leaf, under the same path', () => {
    const question = notFitting(1, at('fp1'), 'qty', BIGINT_TO_INTEGER);

    expect(tableScanSql(at('fp1'), [question], true)).toEndWith('FROM ONLY public.fp1');
  });

  test('keeps a scan with no question of a narrower type as it was, with no pinned path', () => {
    const sql = tableScanSql(at('orders'), [nulls(0, at('orders'), 'shipped_at')], false);

    expect(sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q0 FROM public.orders'
    );
  });
});

describe('rowsQuery, a narrower type (as of 2026-12-20)', () => {
  test('lists the rows that fail, through the table, in a read-only transaction under the pinned path', () => {
    const question = notFitting(3, at('orders'), 'qty', BIGINT_TO_INTEGER);

    expect(rowsQuery(question)).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\n' +
        'SELECT * FROM public.orders WHERE qty NOT BETWEEN -2147483648 AND 2147483647 LIMIT 100;\n' +
        'COMMIT;'
    );
  });

  test('lists the rows it changes when none fails', () => {
    const question = notFitting(3, at('orders'), 'amount', NUMERIC_TO_SMALLINT);

    const query = rowsQuery(question, false);

    expect(query).toContain(
      'WHERE (amount <> round(amount)) AND NOT (round(amount) NOT BETWEEN -32768 AND 32767) LIMIT 100;'
    );
  });

  test.each([
    BIGINT_TO_INTEGER,
    { kind: 'text', type: 'integer' },
    { kind: 'length', limit: 50 },
    { kind: 'digits', precision: 8, scale: 2 }
  ] as const)('always has a WHERE, never the rows of the whole table, for %j', (narrowing) => {
    expect(rowsQuery(notFitting(0, at('orders'), 'v', narrowing))).toContain(' WHERE ');
  });

  test('refuses to list the rows changed for a pair that changes none, which no count asks for', () => {
    const question = notFitting(3, at('orders'), 'qty', BIGINT_TO_INTEGER);

    expect(() => rowsQuery(question, false)).toThrow('changes no value');
  });
});

describe('changedColumn', () => {
  test('names the column of the rows changed after the finding, beside the one of those that fail', () => {
    const question = notFitting(7, at('orders'), 'amount', NUMERIC_TO_SMALLINT);

    expect(answerColumn(question)).toBe('q7');
    expect(changedColumn(question)).toBe('q7_changed');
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

    expect(tableScanSql(at('orders'), [question], false)).toContain(
      `AS ${answerColumn(question)} FROM`
    );
  });

  test('names the column that answers a count of the rows that hold a value after its finding', () => {
    expect(answerColumn(readAs(lostValues(5, at('orders'), 'nickname', []), OWN))).toBe('q5');
  });

  test('names the table’s rows as the column that answers the count of a dropped table', () => {
    expect(answerColumn(readAs(lostTable(5, at('orders'), []), OWN))).toBe('table_rows');
  });
});

describe('labelScanSql', () => {
  const orders = at('orders');
  const read = (finding: number, label: string, columns: { column: string; array: boolean }[]) => ({
    question: labelled(finding, 'order_status', label, []),
    columns
  });

  test('counts the table’s rows, the rows that hold the label in any column and in each, FROM ONLY', () => {
    const sql = labelScanSql(orders, [
      read(3, 'cancelled', [
        { column: 'status', array: false },
        { column: 'tags', array: true }
      ])
    ]);

    expect(sql).toBe(
      "SELECT count(*) AS table_rows, count(*) FILTER (WHERE status::pg_catalog.text = E'cancelled' OR E'cancelled' = ANY (tags::pg_catalog.text[])) AS q3, " +
        "count(*) FILTER (WHERE status::pg_catalog.text = E'cancelled') AS q3_0, " +
        "count(*) FILTER (WHERE E'cancelled' = ANY (tags::pg_catalog.text[])) AS q3_1 FROM ONLY public.orders"
    );
  });

  test('reads two questions of a table in one statement, each with its own columns', () => {
    const sql = labelScanSql(orders, [
      read(1, 'void', [{ column: 'status', array: false }]),
      read(2, 'lost', [{ column: 'state', array: false }])
    ]);

    expect(sql).toContain('AS q1, count(*) FILTER');
    expect(sql).toContain("state::pg_catalog.text = E'lost') AS q2");
    expect(sql.match(/FROM ONLY/g)).toHaveLength(1);
  });

  test('writes a label that needs escaping and a column that needs quotes', () => {
    const sql = labelScanSql(orders, [
      read(0, "it's Odd", [{ column: 'Odd Status', array: false }])
    ]);

    expect(sql).toContain(`"Odd Status"::pg_catalog.text = E'it''s Odd'`);
  });

  test('names the columns after the finding and the place', () => {
    expect([labelColumn(4), labelColumn(4, 2)]).toEqual(['q4', 'q4_2']);
  });
});

describe('labelRowsQuery', () => {
  test('lists the rows of each table that holds the label, one statement each, joined by a space', () => {
    const question = labelled(0, 'order_status', 'cancelled', []);

    const query = labelRowsQuery([
      {
        table: at('orders'),
        read: { question, columns: [{ column: 'status', array: false }] }
      },
      {
        table: at('refunds'),
        read: { question, columns: [{ column: 'tags', array: true }] }
      }
    ]);

    expect(query).toBe(
      "SELECT * FROM ONLY public.orders WHERE status::pg_catalog.text = E'cancelled' LIMIT 100; " +
        "SELECT * FROM ONLY public.refunds WHERE E'cancelled' = ANY (tags::pg_catalog.text[]) LIMIT 100;"
    );
  });
});
