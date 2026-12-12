// `rightsSql`, `withheldOf` and `rightsOf`: the one query that asks the catalog what the role may read of the
// tables the questions name, written with every name as a literal, a row for each column a
// question reads (each of a key's), and the answer read as what each question comes to, in the
// order the checks go (a table or column the target lacks, no right on any column, row security),
// and `readRights` given the session's answers; and, as of 2026-12-12, whether a table has
// children and the columns a drop's question reads

import { describe, expect, test } from 'bun:test';

import type { WatchedRead, WatchedSession } from '@bfloo/database/connection/watched';
import { plain } from '@bfloo/words';

import { columnsRead, readRights, type Right, rightsOf, rightsSql, withheldOf } from './rights.ts';
import {
  duplicates,
  everyRow,
  keyExpression,
  lostTable,
  lostValues,
  nulls,
  rightsRow as row,
  tableOf
} from './rows.fixtures.ts';

// What `rightsOf` says of one question, as a string for a problem's words
function shown(right: Right | undefined): unknown {
  return right?.found === 'failed' ? { found: 'failed', problem: plain(right.problem) } : right;
}

// What `rightsOf` says of a table the role may read: a plain table with no foreign descendant,
// unless the test says otherwise
function readable(
  tuples: number | null,
  parts: { relkind?: 'r' | 'p'; foreignBelow?: boolean; hasChildren?: boolean } = {}
): Right {
  return {
    found: 'readable',
    tuples,
    relkind: 'r',
    foreignBelow: false,
    hasChildren: false,
    ...parts
  };
}

describe('rightsSql', () => {
  test('asks the catalog for each question’s table, column, rights and size, by the finding', () => {
    const sql = rightsSql([
      nulls(0, tableOf('orders'), 'shipped_at'),
      everyRow(3, tableOf('invoices'))
    ]);

    expect(sql).toContain(
      "VALUES (0, 0, E'public', E'orders', E'shipped_at'), (3, 0, E'public', E'invoices', NULL::text)"
    );
    expect(sql).toContain("has_schema_privilege(n.oid, 'USAGE') AS can_use_schema");
    expect(sql).toContain("has_column_privilege(c.oid, a.attnum, 'SELECT')");
    expect(sql).toContain("has_any_column_privilege(c.oid, 'SELECT')");
    expect(sql).toContain('row_security_active(c.oid) AS row_security');
    expect(sql).toContain('c.reltuples::float8 AS tuples');
    expect(sql).toMatch(/ORDER BY asked\.finding, asked\.place$/);
  });

  test('asks one row for each column of a key, in the key’s order', () => {
    const sql = rightsSql([duplicates(2, tableOf('orders'), ['region', 'number'])]);

    expect(sql).toContain(
      "VALUES (2, 0, E'public', E'orders', E'region'), (2, 1, E'public', E'orders', E'number')"
    );
  });

  test('asks one row for each column an expression and a condition read after the key’s own, each once', () => {
    const question = duplicates(1, tableOf('orders'), ['number', keyExpression('lower(region)')], {
      reads: ['region', 'number', 'id'],
      predicate: 'id > 5'
    });

    expect(rightsSql([question])).toContain(
      "VALUES (1, 0, E'public', E'orders', E'number'), (1, 1, E'public', E'orders', E'region'), (1, 2, E'public', E'orders', E'id')"
    );
  });

  test('asks for one column of any, as a count of every row does, for a key that reads none', () => {
    const question = duplicates(1, tableOf('orders'), [keyExpression('(1 + 1)')]);

    expect(rightsSql([question])).toContain("VALUES (1, 0, E'public', E'orders', NULL");
  });

  test('finds a table by its name in the catalog, never by name in a function that fails for a name it lacks', () => {
    const sql = rightsSql([nulls(0, tableOf('orders'), 'shipped_at')]);

    expect(sql).toContain('LEFT JOIN pg_class c');
    expect(sql).toContain("c.relkind IN ('r', 'p')");
    expect(sql).not.toContain('to_regclass');
    expect(sql).not.toMatch(/has_table_privilege/);
  });

  test('writes every name as an escape string literal, a single quote doubled', () => {
    const sql = rightsSql([
      nulls(0, tableOf("O'Brien's", "x'); DROP TABLE users; --"), 'it\'s "odd"')
    ]);

    expect(sql).toContain(
      `VALUES (0, 0, E'x''); DROP TABLE users; --', E'O''Brien''s', E'it''s "odd"')`
    );
  });

  test('doubles a backslash in a name, which the server reads the same whatever its standard_conforming_strings', () => {
    const sql = rightsSql([nulls(0, tableOf('a\\b', 'c\\'), "d\\'")]);

    expect(sql).toContain(String.raw`VALUES (0, 0, E'c\\', E'a\\b', E'd\\''')`);
  });

  test('gives one row of values for each question, none held back', () => {
    const questions = [0, 1, 2, 3].map((finding) => nulls(finding, tableOf('t'), `c${finding}`));

    const values = rightsSql(questions).match(/\(\d, 0, E'public', E't', E'c\d'\)/g);

    expect(values).toHaveLength(4);
  });

  test('refuses no questions, which a caller never asks of the catalog', () => {
    expect(() => rightsSql([])).toThrow('at least one question');
  });

  test('asks the table’s kind, and whether a foreign table is among its descendants at any depth', () => {
    const sql = rightsSql([nulls(0, tableOf('orders'), 'shipped_at')]);

    expect(sql).toContain('c.relkind::text AS relkind');
    expect(sql).toContain('WITH RECURSIVE below (oid) AS (');
    expect(sql).toContain(
      'SELECT i.inhrelid FROM pg_inherits i JOIN below ON i.inhparent = below.oid'
    );
    expect(sql).toContain("WHERE d.relkind = 'f'");
    expect(sql).toContain(') AS foreign_below');
  });

  test('leaves out a partition whose detach is pending, as PostgreSQL leaves it out of the statement', () => {
    const sql = rightsSql([nulls(0, tableOf('orders'), 'shipped_at')]);

    expect(sql).toContain(
      'SELECT i.inhrelid FROM pg_inherits i JOIN below ON i.inhparent = below.oid\n      WHERE NOT i.inhdetachpending'
    );
  });

  test('still reads only the catalog, no table of the target', () => {
    const sql = rightsSql([nulls(0, tableOf('orders'), 'shipped_at')]);

    expect(sql).not.toMatch(/FROM (public\.)?orders/);
    expect([...sql.matchAll(/\bFROM (\w+)/g)].map(([, from]) => from)).toEqual([
      'pg_inherits',
      'below',
      'pg_inherits',
      'asked'
    ]);
  });
});

describe('withheldOf', () => {
  test.each([
    [{ canUseSchema: true, canRead: true, rowSecurity: false }, null],
    [{ canUseSchema: false, canRead: true, rowSecurity: false }, 'no_read_right'],
    [{ canUseSchema: true, canRead: false, rowSecurity: false }, 'no_read_right'],
    [{ canUseSchema: true, canRead: true, rowSecurity: true }, 'row_security'],
    [{ canUseSchema: false, canRead: false, rowSecurity: true }, 'no_read_right']
  ] as const)('says %o withholds %p, a right lacking before row security', (facts, expected) => {
    expect(withheldOf(facts)).toBe(expected);
  });
});

describe('rightsOf', () => {
  const questions = [nulls(0, tableOf('orders'), 'shipped_at')];

  test('says a table the role may read, with its estimated rows', () => {
    expect(shown(rightsOf(questions, [row(0)]).get(0))).toEqual(readable(120));
  });

  test('has no estimate for a table the server never analyzed, which it reports as −1', () => {
    const right = rightsOf(questions, [row(0, { tuples: -1 })]).get(0);

    expect(right).toEqual(readable(null));
  });

  test('takes an estimate of 0 for a table with no rows, never for an unknown one', () => {
    const right = rightsOf(questions, [row(0, { tuples: 0 })]).get(0);

    expect(right).toEqual(readable(0));
  });

  test('says no_read_right for a role that may not read the table or column', () => {
    const right = rightsOf(questions, [row(0, { can_read: false })]).get(0);

    expect(right).toEqual({ found: 'withheld', notCounted: 'no_read_right' });
  });

  test('says no_read_right for a role that may not use the schema, whatever it may read', () => {
    const right = rightsOf(questions, [row(0, { can_use_schema: false })]).get(0);

    expect(right).toEqual({ found: 'withheld', notCounted: 'no_read_right' });
  });

  test('says row_security for a role row security applies to', () => {
    const right = rightsOf(questions, [row(0, { row_security: true })]).get(0);

    expect(right).toEqual({ found: 'withheld', notCounted: 'row_security' });
  });

  test('says no_read_right before row_security, for a role with no right to read at all', () => {
    const right = rightsOf(questions, [row(0, { can_read: false, row_security: true })]).get(0);

    expect(right).toEqual({ found: 'withheld', notCounted: 'no_read_right' });
  });

  test('says failed, naming the table, for a table the target lacks', () => {
    const lacking = {
      table_found: false,
      column_found: false,
      can_use_schema: null,
      can_read: null,
      row_security: null,
      tuples: null
    };

    expect(shown(rightsOf(questions, [row(0, lacking)]).get(0))).toEqual({
      found: 'failed',
      problem: 'public.orders is not in the database'
    });
  });

  test('says failed, naming the column, for a column the target lacks, before any right', () => {
    const lacking = { column_found: false, can_read: null, row_security: true };

    expect(shown(rightsOf(questions, [row(0, lacking)]).get(0))).toEqual({
      found: 'failed',
      problem: 'public.orders has no column shipped_at'
    });
  });

  test('reads a question of every row as having a column, whatever the row says of one', () => {
    const everything = [everyRow(0, tableOf('orders'))];

    const right = rightsOf(everything, [row(0, { column_found: true, can_read: true })]).get(0);

    expect(right).toEqual(readable(120));
  });

  test('says a partitioned table, and a foreign table among its descendants, as the row says them', () => {
    const right = rightsOf(questions, [row(0, { relkind: 'p', foreign_below: true })]).get(0);

    expect(right).toEqual(readable(120, { relkind: 'p', foreignBelow: true }));
  });

  test('asks whether the table has any child, a pending detach included, from the catalog alone', () => {
    const sql = rightsSql([nulls(0, tableOf('orders'), 'shipped_at')]);

    expect(sql).toContain(
      'EXISTS (SELECT 1 FROM pg_inherits i WHERE i.inhparent = c.oid) AS has_children'
    );
  });

  test('says a table with a child as the row says it', () => {
    const right = rightsOf(questions, [row(0, { has_children: true })]).get(0);

    expect(right).toEqual(readable(120, { hasChildren: true }));
  });

  test('says failed for a row whose child flag is no boolean', () => {
    const right = rightsOf(questions, [row(0, { has_children: 'yes' })]).get(0);

    expect(right?.found).toBe('failed');
  });

  test('asks the same rights of a count of the rows that hold a value, as of a count of NULLs', () => {
    const column = lostValues(0, tableOf('orders'), 'nickname', []);
    const table = lostTable(1, tableOf('log'), []);

    expect(columnsRead(column)).toEqual(['nickname']);
    expect(columnsRead(table)).toEqual([null]);
    expect(rightsSql([column, table])).toContain(
      "VALUES (0, 0, E'public', E'orders', E'nickname'), (1, 0, E'public', E'log', NULL::text)"
    );
  });

  test('says failed for a row whose kind is no table the query reads or whose foreign flag is no boolean', () => {
    const odd = [
      row(0, { relkind: 'f' }),
      row(1, { relkind: null }),
      row(2, { foreign_below: 'no' }),
      row(3, { foreign_below: null })
    ];
    const four = [0, 1, 2, 3].map((finding) => nulls(finding, tableOf('t'), 'x'));

    const rights = rightsOf(four, odd);

    expect([0, 1, 2, 3].map((finding) => rights.get(finding)?.found)).toEqual([
      'failed',
      'failed',
      'failed',
      'failed'
    ]);
  });

  test('says each question by its own row, whatever order the rows of different questions come in', () => {
    const many = [
      nulls(0, tableOf('a'), 'x'),
      nulls(1, tableOf('b'), 'y'),
      nulls(2, tableOf('c'), 'z')
    ];

    const rights = rightsOf(many, [
      row(2, { row_security: true }),
      row(0, { tuples: 5 }),
      row(1, { can_read: false })
    ]);

    expect([0, 1, 2].map((finding) => rights.get(finding))).toEqual([
      readable(5),
      { found: 'withheld', notCounted: 'no_read_right' },
      { found: 'withheld', notCounted: 'row_security' }
    ]);
  });

  test('says failed for a question with no row, and for a row that is not what the query gives', () => {
    const three = [
      nulls(0, tableOf('a'), 'x'),
      nulls(1, tableOf('b'), 'y'),
      nulls(2, tableOf('c'), 'z')
    ];

    const rights = rightsOf(three, [
      row(1, { can_read: 'yes' }),
      row(2, { tuples: '12' }),
      { finding: 'two' }
    ]);

    expect([0, 1, 2].map((finding) => shown(rights.get(finding)))).toEqual([
      {
        found: 'failed',
        problem: "the server's answer to what the role may read was not understood"
      },
      {
        found: 'failed',
        problem: "the server's answer to what the role may read was not understood"
      },
      {
        found: 'failed',
        problem: "the server's answer to what the role may read was not understood"
      }
    ]);
  });
});

describe('rightsOf, a key of several columns', () => {
  const key = [duplicates(0, tableOf('orders'), ['region', 'number'])];

  test('says readable when the role may read every column of the key', () => {
    expect(rightsOf(key, [row(0), row(0)]).get(0)).toEqual(readable(120));
  });

  test('says no_read_right when the role may read some of the key’s columns only', () => {
    const right = rightsOf(key, [row(0), row(0, { can_read: false })]).get(0);

    expect(right).toEqual({ found: 'withheld', notCounted: 'no_read_right' });
  });

  test('says failed, naming the first column the target lacks', () => {
    const lacking = { column_found: false, can_read: null };

    expect(shown(rightsOf(key, [row(0), row(0, lacking)]).get(0))).toEqual({
      found: 'failed',
      problem: 'public.orders has no column number'
    });
  });

  test('says row_security for a key whose table row security applies to', () => {
    const right = rightsOf(key, [row(0, { row_security: true }), row(0, { row_security: true })]);

    expect(right.get(0)).toEqual({ found: 'withheld', notCounted: 'row_security' });
  });

  test('says failed when the rows are fewer than the key’s columns', () => {
    expect(shown(rightsOf(key, [row(0)]).get(0))).toEqual({
      found: 'failed',
      problem: "the server's answer to what the role may read was not understood"
    });
  });
});

describe('readRights', () => {
  // A session whose reads give what the test says, and that records the statements it was given
  function sessionGiving(answer: WatchedRead): { session: WatchedSession; asked: string[] } {
    const asked: string[] = [];
    return {
      asked,
      session: {
        read: async (sql) => {
          asked.push(sql);
          return answer;
        },
        close: async () => {}
      }
    };
  }

  test('asks the catalog once, and reads its rows as what each question comes to', async () => {
    const questions = [nulls(0, tableOf('orders'), 'shipped_at')];
    const { session, asked } = sessionGiving({ rows: [row(0)] });

    const answered = await readRights(session, questions, {
      statementMillis: 1000,
      lockMillis: 1000
    });

    expect(asked).toEqual([rightsSql(questions)]);
    expect(answered).toEqual({
      rights: new Map([[0, readable(120)]])
    });
  });

  test('gives back a read that gave no rows, for the caller to turn into a reason', async () => {
    const questions = [nulls(0, tableOf('orders'), 'shipped_at')];
    const { session } = sessionGiving({ gaveWay: true });

    const answered = await readRights(session, questions, {
      statementMillis: 1000,
      lockMillis: 1000
    });

    expect(answered).toEqual({ unanswered: { gaveWay: true } });
  });
});
