// `leavesSql`, `leavesOf` and `readLeaves`: the one query that asks the catalog for the local
// tables below a table with a foreign partition or child, written with every name as a literal,
// the rows it gives read as the leaves of each question in the order the checks go (a right the
// role lacks, then row security), an answer that is not understood, and the read given the
// session's answers; and, as of 2026-12-12, the partitions a drop detaches first and the ones
// whose detach is pending, which only a dropped table counts

import { describe, expect, test } from 'bun:test';

import type { WatchedRead, WatchedSession } from '@bfloo/database/connection/watched';
import { plain } from '@bfloo/words';

import { type Leaves, leavesOf, leavesSql, readLeaves } from './leaves.ts';
import {
  checkedAs,
  checking,
  everyRow,
  lostTable,
  lostValues,
  nulls,
  readAs,
  leafRow as row,
  tableOf
} from './rows.fixtures.ts';

// How the catalog says a partitioned table with no foreign partition is read
const PARTITIONS = { kind: 'partitions', foreign: false } as const;

// What `leavesOf` says of one question, with a problem's words as text
function shown(leaves: Leaves | undefined): unknown {
  return leaves?.found === 'failed' ? { found: 'failed', problem: plain(leaves.problem) } : leaves;
}

describe('leavesSql', () => {
  test('asks for each question’s table as literals, by the finding, and its columns apart', () => {
    const sql = leavesSql([nulls(0, tableOf('fp'), 'v'), everyRow(3, tableOf('other', 'archive'))]);

    expect(sql).toContain("VALUES (0, E'public', E'fp', false), (3, E'archive', E'other', false)");
    expect(sql).toContain("columns (finding, column_name) AS (\n  VALUES (0, E'v')\n)");
  });

  test('asks for every column a check reads, each by its finding, and none for a check that reads none', () => {
    const sql = leavesSql([
      checkedAs(
        checking(0, tableOf('events'), 'at > kind', { reads: ['kind', 'at'] }),
        'partitions'
      ),
      checkedAs(checking(1, tableOf('events'), 'true'), 'partitions')
    ]);

    expect(sql).toContain(
      "VALUES (0, E'public', E'events', false), (1, E'public', E'events', false)"
    );
    expect(sql).toContain("VALUES (0, E'kind'), (0, E'at')");
    expect(sql).not.toContain("(1, E'kind')");
  });

  test('says a leaf may be read when the role may read each column a question reads, any one when it reads none', () => {
    const question = checking(0, tableOf('events'), 'at > kind', { reads: ['kind', 'at'] });
    const sql = leavesSql([checkedAs(question, 'partitions')]);

    expect(sql).toContain(
      'WHEN NOT EXISTS (SELECT 1 FROM columns k WHERE k.finding = tree.finding)'
    );
    expect(sql).toContain("THEN has_any_column_privilege(l.oid, 'SELECT')");
    expect(sql).toContain("bool_and(has_column_privilege(l.oid, a.attnum, 'SELECT'))");
    expect(sql).toContain('WHEN bool_or(a.attnum IS NULL) THEN NULL');
  });

  test('has a row of NULLs for the columns when no question reads one, which no question matches', () => {
    const sql = leavesSql([everyRow(0, tableOf('fp'))]);

    expect(sql).toContain('VALUES (NULL::int, NULL::text)');
  });

  test('takes in a partition whose detach is pending only for a question about a dropped table', () => {
    const sql = leavesSql([
      nulls(0, tableOf('fp'), 'v'),
      everyRow(1, tableOf('fp')),
      readAs(lostTable(2, tableOf('events'), []), PARTITIONS),
      readAs(lostValues(3, tableOf('events'), 'kind', []), PARTITIONS)
    ]);

    expect(sql).toContain(
      "VALUES (0, E'public', E'fp', false), (1, E'public', E'fp', false), (2, E'public', E'events', true), (3, E'public', E'events', false)"
    );
    expect(sql).toContain('WHERE (tree.with_pending OR NOT i.inhdetachpending)');
  });

  test('asks whether a leaf’s detach, or that of a partition above it, is pending', () => {
    const sql = leavesSql([readAs(lostTable(0, tableOf('events'), []), PARTITIONS)]);

    expect(sql).toContain('tree.detach_pending OR i.inhdetachpending');
    expect(sql).toContain('tree.detach_pending\nFROM tree');
  });

  test('names the partitions the change detaches, which the walk does not enter', () => {
    const sql = leavesSql([
      readAs(
        lostTable(4, tableOf('events'), [tableOf('events_old'), tableOf('x', 'archive')]),
        PARTITIONS
      ),
      nulls(5, tableOf('fp'), 'v')
    ]);

    expect(sql).toContain("VALUES (4, E'public', E'events_old'), (4, E'archive', E'x')");
    expect(sql).toContain('WHERE d.finding = tree.finding AND dc.oid = i.inhrelid');
  });

  test('has a row of NULLs for the detached when no question names one, which no table matches', () => {
    const sql = leavesSql([nulls(0, tableOf('fp'), 'v')]);

    expect(sql).toContain('VALUES (NULL::int, NULL::text, NULL::text)');
  });

  test('walks pg_inherits down from each table, at any depth, and keeps the plain tables of the walk', () => {
    const sql = leavesSql([nulls(0, tableOf('fp'), 'v')]);

    expect(sql).toContain('WITH RECURSIVE asked');
    expect(sql).toContain("c.relkind IN ('r', 'p')");
    expect(sql).toContain('JOIN pg_inherits i ON i.inhparent = tree.oid');
    expect(sql).toContain("JOIN pg_class l ON l.oid = tree.oid AND l.relkind = 'r'");
  });

  test('leaves out a partition whose detach is pending, as PostgreSQL leaves it out of the statement', () => {
    const sql = leavesSql([nulls(0, tableOf('fp'), 'v')]);

    expect(sql).toContain(
      'JOIN pg_inherits i ON i.inhparent = tree.oid\n  WHERE (tree.with_pending OR NOT i.inhdetachpending)'
    );
  });

  test('asks the rights the count’s own statement needs: the columns, or any column for a count of rows', () => {
    const sql = leavesSql([nulls(0, tableOf('fp'), 'v')]);

    expect(sql).toContain("has_schema_privilege(ln.oid, 'USAGE') AS can_use_schema");
    expect(sql).toContain("has_column_privilege(l.oid, a.attnum, 'SELECT')");
    expect(sql).toContain("has_any_column_privilege(l.oid, 'SELECT')");
    expect(sql).toContain('row_security_active(l.oid) AS row_security');
    expect(sql).toContain('l.reltuples::float8 AS tuples');
    expect(sql).toMatch(/ORDER BY tree\.finding, ln\.nspname, l\.relname$/);
  });

  test('reads no table of the target, only the catalog', () => {
    const sql = leavesSql([nulls(0, tableOf('fp'), 'v')]);

    expect([...sql.matchAll(/\bFROM (\w+)/g)].map(([, from]) => from)).toEqual([
      'asked',
      'tree',
      'detached',
      'columns',
      'columns',
      'tree'
    ]);
    expect(sql).not.toContain('to_regclass');
  });

  test('writes every name as an escape string literal, a single quote doubled', () => {
    const sql = leavesSql([nulls(0, tableOf("O'Brien", "x'); DROP TABLE users; --"), "it's")]);

    expect(sql).toContain(`VALUES (0, E'x''); DROP TABLE users; --', E'O''Brien', false)`);
    expect(sql).toContain(`VALUES (0, E'it''s')`);
  });

  test('refuses no questions, which a caller never asks of the catalog', () => {
    expect(() => leavesSql([])).toThrow('at least one question');
  });
});

describe('leavesOf', () => {
  const questions = [nulls(0, tableOf('fp'), 'v'), everyRow(1, tableOf('ip'))];

  test('says the leaves of each question by its finding, in the order the rows came', () => {
    const leaves = leavesOf(questions, [
      row(0, 'fp1', { tuples: 10 }),
      row(0, 'fp2', { leaf_namespace: 'archive', tuples: -1 }),
      row(1, 'ic')
    ]);

    expect(leaves.get(0)).toEqual({
      found: 'leaves',
      leaves: [
        { table: { namespace: 'public', name: 'fp1' }, withheld: null, tuples: 10, pending: false },
        {
          table: { namespace: 'archive', name: 'fp2' },
          withheld: null,
          tuples: null,
          pending: false
        }
      ]
    });
    expect(leaves.get(1)).toEqual({
      found: 'leaves',
      leaves: [
        { table: { namespace: 'public', name: 'ic' }, withheld: null, tuples: 120, pending: false }
      ]
    });
  });

  test('says a leaf whose detach is pending, or that of a partition above it, as the row says it', () => {
    const leaves = leavesOf(questions, [row(0, 'p', { detach_pending: true }), row(0, 'q')]);

    expect(leaves.get(0)).toMatchObject({ leaves: [{ pending: true }, { pending: false }] });
  });

  test('says no leaf for a question none of whose rows came, as every partition is foreign', () => {
    const leaves = leavesOf(questions, [row(1, 'ic')]);

    expect(leaves.get(0)).toEqual({ found: 'leaves', leaves: [] });
  });

  test('withholds a leaf the role may not read the column of or use the schema of', () => {
    const leaves = leavesOf(questions, [
      row(0, 'a', { can_read: false }),
      row(0, 'b', { can_use_schema: false })
    ]);

    expect(leaves.get(0)).toMatchObject({
      leaves: [{ withheld: 'no_read_right' }, { withheld: 'no_read_right' }]
    });
  });

  test('withholds a leaf row security applies to, after a right the role lacks', () => {
    const leaves = leavesOf(questions, [
      row(0, 'a', { row_security: true }),
      row(0, 'b', { row_security: true, can_read: false })
    ]);

    expect(leaves.get(0)).toMatchObject({
      leaves: [{ withheld: 'row_security' }, { withheld: 'no_read_right' }]
    });
  });

  test('takes an estimate of 0 as it is, and −1, the server’s never analyzed, as none', () => {
    const leaves = leavesOf(questions, [row(0, 'a', { tuples: 0 }), row(0, 'b', { tuples: -1 })]);

    expect(leaves.get(0)).toMatchObject({ leaves: [{ tuples: 0 }, { tuples: null }] });
  });

  test.each([
    ['a finding that is no number', { finding: 'zero' }],
    ['a right that is no boolean', { can_read: 'yes' }],
    ['no right at all, a column the leaf lacks', { can_read: null }],
    ['a schema that is no text', { leaf_namespace: 4 }],
    ['an estimate that is no number', { tuples: '12' }],
    ['a pending detach that is no boolean', { detach_pending: 'no' }]
  ])(
    'says failed for every question when a row has %s, as a leaf left out would make a count too small',
    (_what, odd) => {
      const leaves = leavesOf(questions, [row(0, 'a'), row(1, 'b', odd)]);

      expect([0, 1].map((finding) => shown(leaves.get(finding)))).toEqual([
        {
          found: 'failed',
          problem: "the server's answer to what the role may read was not understood"
        },
        {
          found: 'failed',
          problem: "the server's answer to what the role may read was not understood"
        }
      ]);
    }
  );
});

describe('readLeaves', () => {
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

  test('asks the catalog once, and reads its rows as the leaves of each question', async () => {
    const questions = [nulls(0, tableOf('fp'), 'v')];
    const { session, asked } = sessionGiving({ rows: [row(0, 'fp1')] });

    const answered = await readLeaves(session, questions, {
      statementMillis: 1000,
      lockMillis: 1000
    });

    expect(asked).toEqual([leavesSql(questions)]);
    expect(answered).toEqual({
      leaves: new Map([
        [
          0,
          {
            found: 'leaves',
            leaves: [
              {
                table: { namespace: 'public', name: 'fp1' },
                withheld: null,
                tuples: 120,
                pending: false
              }
            ]
          }
        ]
      ])
    });
  });

  test('gives back a read that gave no rows, for the caller to turn into a reason', async () => {
    const { session } = sessionGiving({ gaveWay: true });

    const answered = await readLeaves(session, [nulls(0, tableOf('fp'), 'v')], {
      statementMillis: 1000,
      lockMillis: 1000
    });

    expect(answered).toEqual({ unanswered: { gaveWay: true } });
  });
});
