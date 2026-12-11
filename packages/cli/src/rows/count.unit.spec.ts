// `countRows` and its parts, against a scripted session and a clock the test moves: the limits of
// each read from the time left, the tables scanned one each and the smallest first, no read once
// the time is spent, what each answer of the session comes to (each code, a read that gave way, a
// failure that ends the session), what the role may not read left unscanned, a second connection
// that could not be opened, the session closed on every path, and the numbers read from the
// scan's row

import { describe, expect, test } from 'bun:test';

import type { Settings } from '@bfloo/database/connection/settings';
import type {
  openWatchedSession,
  ReadLimits,
  WatchedRead
} from '@bfloo/database/connection/watched';
import { plain } from '@bfloo/words';

import type { FindingRows, NotCountedReason } from '../review/types.ts';
import { ROWS_LOCK_TIMEOUT_MILLIS, WATCH_INTERVAL_MILLIS } from './constants.ts';
import { countRows, limitsOf, type Scan, scansOf } from './count.ts';
import {
  duplicates,
  everyRow,
  groupedAs,
  keyColumn,
  keyExpression,
  namedKeyPart,
  nulls,
  rightsRow,
  tableOf
} from './rows.fixtures.ts';
import type { RowQuestion } from './types.ts';

// How the target is reached in these specs: no connection is made, so only its shape matters
const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'bfloo_gate',
  password: 'secret',
  tls: { mode: 'disable', chosen: false },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1000, query: 1000 }
};

// What a scripted session does: what each read answers and how long it takes on the test's clock
interface Script {
  // The answer to the rights query (a row for each question, by default: every right)
  rights?: (sql: string) => WatchedRead;
  // The answer to the check of how the target compares the keys (a row for each key column, by
  // default: every class and collation there and the same)
  same?: (sql: string) => WatchedRead;
  // The answer to a scan of a table, by the table's name; a count of 1 for every question, in a
  // table of 10 rows, by default
  scan?: (table: string, sql: string) => WatchedRead;
  // The answer to a scan of a key's duplicates, by the table's name; 1 value held by 2 of 10 rows
  // by default
  duplicates?: (table: string, sql: string) => WatchedRead;
  // The milliseconds a read takes, by what it reads (`rights`, `same`, or a table's name); 0 by
  // default
  takes?: Record<string, number>;
  // The milliseconds opening takes
  opening?: number;
  // What opening gives instead of a session
  opened?: Awaited<ReturnType<typeof openWatchedSession>>;
}

// What a script saw: each read with its limits, how often the session was opened and closed, and
// how the open was called
interface Seen {
  reads: { sql: string; limits: ReadLimits }[];
  opens: { settings: Settings; options: { watchEveryMillis: number } }[];
  closes: number;
}

// The answer to a rights query when no test says otherwise: every right, for every question's row
function allowed(sql: string): WatchedRead {
  const findings = [...sql.matchAll(/\((\d+), \d+, E'/g)].map(([, finding]) => Number(finding));
  return { rows: findings.map((finding) => rightsRow(finding)) };
}

// The answer to the check of the keys when no test says otherwise: every key column of `text_ops`
// and the default collation, as the target has them
function alike(sql: string): WatchedRead {
  const places = [...sql.matchAll(/\((\d+), (\d+), (?:E'|NULL)/g)].map(([, finding, place]) => [
    Number(finding),
    Number(place)
  ]);
  return { rows: places.map(([finding, place]) => sameRow(finding ?? 0, {}, place)) };
}

// A row of the check of the keys, for a key place the target compares as the head does
function sameRow(
  finding: number,
  parts: Record<string, unknown> = {},
  place = 0
): Record<string, unknown> {
  return {
    kind: 'key',
    finding,
    place,
    object_found: null,
    same_candidates: null,
    class_found: true,
    input_type: 'text',
    same_equality: true,
    collation_found: true,
    collation: 'pg_catalog."default"',
    ...parts
  };
}

// The answer to a scan of a key when no test says otherwise: 1 value held by 2 of 10 rows, as the
// server gives sums and counts, as text
function oneShared(): WatchedRead {
  return { rows: [{ table_rows: '10', values: '1', count: '2' }] };
}

// The answer to a scan when no test says otherwise: a table of 10 rows, 1 of which holds NULL
// in each column asked about
function tenRows(_table: string, sql: string): WatchedRead {
  const columns = [...sql.matchAll(/AS (q\d+)/g)].map(([, name]) => [name, '1']);
  return { rows: [{ table_rows: '10', ...Object.fromEntries(columns) }] };
}

// The scans of a script that answer as `tenRows` does, but for one table, whose scan answers what
// the test says
function exceptAt(table: string, answer: WatchedRead): NonNullable<Script['scan']> {
  return (name, sql) => (name === table ? answer : tenRows(name, sql));
}

// A run of `countRows` on a script: its answer and what it saw. The clock starts at 0 and moves
// only as the script says
async function counted(
  questions: RowQuestion[],
  script: Script = {},
  limitSeconds = 60
): Promise<{ counted: Awaited<ReturnType<typeof countRows>>; seen: Seen }> {
  const clock = { now: 0 };
  const seen: Seen = { reads: [], opens: [], closes: 0 };
  const open: typeof openWatchedSession = async (settings, options) => {
    seen.opens.push({ settings, options });
    clock.now += script.opening ?? 0;
    if (script.opened !== undefined) return script.opened;
    return {
      session: {
        read: async (sql, limits) => {
          // 1. The read, which the clock moves by what the script says it takes
          seen.reads.push({ sql, limits });
          const table = /FROM public\.(\w+)$/.exec(sql)?.[1];
          const keyed = /FROM public\.(\w+) GROUP BY/.exec(sql)?.[1];
          const catalog = sql.startsWith('SET LOCAL') ? 'same' : 'rights';
          clock.now += script.takes?.[table ?? keyed ?? catalog] ?? 0;

          // 2. A scan of a table or of a key, or else the check of the keys or the rights query
          if (table !== undefined) return (script.scan ?? tenRows)(table, sql);
          if (keyed !== undefined) return (script.duplicates ?? oneShared)(keyed, sql);
          return catalog === 'same' ? (script.same ?? alike)(sql) : (script.rights ?? allowed)(sql);
        },
        close: async () => {
          seen.closes += 1;
        }
      }
    };
  };

  const result = await countRows({
    settings: SETTINGS,
    environment: 'production',
    questions,
    limitSeconds,
    now: () => clock.now,
    open
  });
  return { counted: result, seen };
}

// The reasons the counts gave, by finding, null for one counted
function reasons(
  result: Awaited<ReturnType<typeof countRows>>
): [number, NotCountedReason | null][] {
  return [...result.rows].map(([finding, rows]) => [finding, rows.notCounted]);
}

// The findings of the questions a scan answers
function findingsOf(scan: Scan): number[] {
  return scan.kind === 'table'
    ? scan.questions.map(({ finding }) => finding)
    : [scan.question.finding];
}

// The tables the scans read, in order, a table's scan or a key's
function scanned(seen: Seen): string[] {
  return seen.reads.flatMap(({ sql }) => /FROM public\.(\w+)(?:$| GROUP BY)/.exec(sql)?.[1] ?? []);
}

describe('limitsOf', () => {
  test('gives the statement the time left, rounded up to a whole millisecond', () => {
    expect(limitsOf(60_000).statementMillis).toBe(60_000);
    expect(limitsOf(1500.2).statementMillis).toBe(1501);
  });

  test('gives at least 1 millisecond, when little or no time is left', () => {
    expect([0.2, 1, 0, -50].map((left) => limitsOf(left).statementMillis)).toEqual([1, 1, 1, 1]);
  });

  test('gives at most what PostgreSQL takes, for any time', () => {
    expect(limitsOf(1e12).statementMillis).toBe(2_147_483_647);
  });

  test('lets a read wait for a lock only as long as the lock limit, whatever time is left', () => {
    expect([limitsOf(100), limitsOf(3_600_000)].map(({ lockMillis }) => lockMillis)).toEqual([
      ROWS_LOCK_TIMEOUT_MILLIS,
      ROWS_LOCK_TIMEOUT_MILLIS
    ]);
  });
});

describe('scansOf', () => {
  test('makes one scan for a table, holding all the questions about it, in their order', () => {
    const scans = scansOf([
      { question: nulls(0, tableOf('orders'), 'a'), tuples: 10 },
      { question: nulls(1, tableOf('invoices'), 'b'), tuples: 5 },
      { question: nulls(2, tableOf('orders'), 'c'), tuples: 10 }
    ]);

    expect(scans.map((scan) => [scan.table.name, findingsOf(scan)])).toEqual([
      ['invoices', [1]],
      ['orders', [0, 2]]
    ]);
  });

  test('makes one scan for each key, apart from its table’s scan, ordered with the tables', () => {
    const scans = scansOf([
      { question: nulls(0, tableOf('orders'), 'a'), tuples: 10 },
      { question: groupedAs(duplicates(1, tableOf('orders'), ['b'])), tuples: 10 },
      { question: groupedAs(duplicates(2, tableOf('orders'), ['c'])), tuples: 10 },
      { question: groupedAs(duplicates(3, tableOf('tags'), ['d'])), tuples: 2 }
    ]);

    expect(scans.map((scan) => [scan.kind, scan.table.name, findingsOf(scan)])).toEqual([
      ['duplicate', 'tags', [3]],
      ['table', 'orders', [0]],
      ['duplicate', 'orders', [1]],
      ['duplicate', 'orders', [2]]
    ]);
  });

  test('puts the smallest table first, by the server’s estimate of its rows', () => {
    const scans = scansOf([
      { question: nulls(0, tableOf('large'), 'a'), tuples: 1_000_000 },
      { question: nulls(1, tableOf('small'), 'a'), tuples: 10 },
      { question: nulls(2, tableOf('empty'), 'a'), tuples: 0 },
      { question: nulls(3, tableOf('medium'), 'a'), tuples: 5000 }
    ]);

    expect(scans.map(({ table }) => table.name)).toEqual(['empty', 'small', 'medium', 'large']);
  });

  test('puts a table with no estimate after every table that has one, as it may be the largest', () => {
    const scans = scansOf([
      { question: nulls(0, tableOf('unknown'), 'a'), tuples: null },
      { question: nulls(1, tableOf('large'), 'a'), tuples: 1_000_000 },
      { question: nulls(2, tableOf('also_unknown'), 'a'), tuples: null },
      { question: nulls(3, tableOf('small'), 'a'), tuples: 1 }
    ]);

    expect(scans.map(({ table }) => table.name)).toEqual([
      'small',
      'large',
      'unknown',
      'also_unknown'
    ]);
  });

  test('keeps the order of the first question for tables of the same size', () => {
    const scans = scansOf([
      { question: nulls(0, tableOf('b'), 'a'), tuples: 7 },
      { question: nulls(1, tableOf('a'), 'a'), tuples: 7 },
      { question: nulls(2, tableOf('c'), 'a'), tuples: 7 }
    ]);

    expect(scans.map(({ table }) => table.name)).toEqual(['b', 'a', 'c']);
  });

  test('tells two tables of one name in two schemas apart', () => {
    const scans = scansOf([
      { question: nulls(0, tableOf('orders', 'a'), 'x'), tuples: 1 },
      { question: nulls(1, tableOf('orders', 'b'), 'x'), tuples: 1 }
    ]);

    expect(scans).toHaveLength(2);
  });

  test('makes no scan for no question', () => {
    expect(scansOf([])).toEqual([]);
  });
});

describe('countRows, the session', () => {
  test('connects and opens nothing for no question', async () => {
    const { counted: result, seen } = await counted([]);

    expect(result).toEqual({ rows: new Map(), problems: new Map() });
    expect(seen.opens).toEqual([]);
  });

  test('opens one watched session on the settings, watching every WATCH_INTERVAL_MILLIS', async () => {
    const { seen } = await counted([nulls(0, tableOf('orders'), 'a')]);

    expect(seen.opens).toEqual([
      { settings: SETTINGS, options: { watchEveryMillis: WATCH_INTERVAL_MILLIS } }
    ]);
  });

  test('closes the session once the counts are done', async () => {
    const { seen } = await counted([nulls(0, tableOf('orders'), 'a')]);

    expect(seen.closes).toBe(1);
  });

  test('closes the session when a read throws, which is a bug, and passes the bug on', async () => {
    const seen: Seen = { reads: [], opens: [], closes: 0 };
    const open: typeof openWatchedSession = async () => ({
      session: {
        read: async () => {
          throw new Error('a bug');
        },
        close: async () => {
          seen.closes += 1;
        }
      }
    });

    const run = countRows({
      settings: SETTINGS,
      environment: 'production',
      questions: [nulls(0, tableOf('orders'), 'a')],
      limitSeconds: 60,
      open
    });

    await expect(run).rejects.toThrow('a bug');
    expect(seen.closes).toBe(1);
  });

  test('says no_watch for every question, and reads nothing, when the second connection can’t be opened', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('orders'), 'a'), everyRow(3, tableOf('invoices'))],
      { opened: { problem: { what: ['too many connections'] }, connection: 'watch' } }
    );

    expect(reasons(result)).toEqual([
      [0, 'no_watch'],
      [3, 'no_watch']
    ]);
    expect(result.problems.size).toBe(0);
    expect(seen.reads).toEqual([]);
  });

  test('says failed, with the server’s words, for every question when the reading connection can’t be opened', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'a'), everyRow(3, tableOf('invoices'))],
      { opened: { problem: { what: ['db:5432 refused the connection'] }, connection: 'read' } }
    );

    expect(reasons(result)).toEqual([
      [0, 'failed'],
      [3, 'failed']
    ]);
    expect([...result.problems].map(([finding, words]) => [finding, plain(words)])).toEqual([
      [0, 'db:5432 refused the connection'],
      [3, 'db:5432 refused the connection']
    ]);
  });
});

describe('countRows, the scans', () => {
  test('reads the rights first, then one scan for each table with all its questions', async () => {
    const { seen } = await counted([
      nulls(0, tableOf('orders'), 'shipped_at'),
      everyRow(1, tableOf('invoices')),
      nulls(2, tableOf('orders'), 'paid_at')
    ]);

    expect(seen.reads.map(({ sql }) => sql.split('\n')[0])).toEqual([
      'WITH asked (finding, place, namespace, name, column_name) AS (',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE paid_at IS NOT DISTINCT FROM NULL) AS q2 FROM public.orders',
      'SELECT count(*) AS table_rows FROM public.invoices'
    ]);
  });

  test('gives each question its count and the table’s rows from the scan’s row', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'shipped_at'), everyRow(1, tableOf('orders'))],
      {
        scan: () => ({ rows: [{ table_rows: '48310', q0: '12' }] })
      }
    );

    expect([...result.rows.values()].map(({ count, tableRows }) => [count, tableRows])).toEqual([
      [12, 48_310],
      [48_310, 48_310]
    ]);
    expect(result.problems.size).toBe(0);
  });

  test('gives the query to copy only for a count above 0', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'shipped_at'), nulls(1, tableOf('orders'), 'paid_at')],
      { scan: () => ({ rows: [{ table_rows: '5', q0: '0', q1: '2' }] }) }
    );

    expect([...result.rows.values()].map(({ query }) => query)).toEqual([
      null,
      'SELECT * FROM public.orders WHERE paid_at IS NOT DISTINCT FROM NULL LIMIT 100;'
    ]);
  });

  test('gives every question a result, by its finding, in the questions’ order', async () => {
    const { counted: result } = await counted([
      nulls(7, tableOf('orders'), 'a'),
      nulls(2, tableOf('invoices'), 'a'),
      nulls(5, tableOf('orders'), 'b')
    ]);

    expect([...result.rows.keys()]).toEqual([7, 2, 5]);
  });

  test('scans the smallest table first, by the estimate the rights query gave', async () => {
    const sizes: Record<number, number> = { 0: 900, 1: 20, 2: 400 };

    const { seen } = await counted(
      [
        nulls(0, tableOf('large'), 'a'),
        nulls(1, tableOf('small'), 'a'),
        nulls(2, tableOf('medium'), 'a')
      ],
      {
        rights: () => ({
          rows: [0, 1, 2].map((finding) => rightsRow(finding, { tuples: sizes[finding] }))
        })
      }
    );

    expect(scanned(seen)).toEqual(['small', 'medium', 'large']);
  });

  test('scans a table with no estimate after the others', async () => {
    const { seen } = await counted(
      [nulls(0, tableOf('unknown'), 'a'), nulls(1, tableOf('known'), 'a')],
      // The server reports a table it never analyzed as −1 rows
      { rights: () => ({ rows: [rightsRow(0, { tuples: -1 }), rightsRow(1, { tuples: 5000 })] }) }
    );

    expect(scanned(seen)).toEqual(['known', 'unknown']);
  });

  test('reads no scan for what the role may not read, what row security hides, or the target lacks', async () => {
    const { counted: result, seen } = await counted(
      [
        nulls(0, tableOf('private'), 'a'),
        nulls(1, tableOf('filtered'), 'a'),
        nulls(2, tableOf('gone'), 'a'),
        nulls(3, tableOf('open'), 'a')
      ],
      {
        rights: () => ({
          rows: [
            rightsRow(0, { can_read: false }),
            rightsRow(1, { row_security: true }),
            rightsRow(2, { table_found: false, can_read: null, row_security: null }),
            rightsRow(3)
          ]
        })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'no_read_right'],
      [1, 'row_security'],
      [2, 'failed'],
      [3, null]
    ]);
    expect(scanned(seen)).toEqual(['open']);
    expect([...result.problems].map(([finding, words]) => [finding, plain(words)])).toEqual([
      [2, 'public.gone is not in the database']
    ]);
  });

  test('says failed, in words, for a scan whose row holds no count the record can hold', async () => {
    const { counted: result } = await counted(
      [
        nulls(0, tableOf('a'), 'x'),
        nulls(1, tableOf('b'), 'x'),
        nulls(2, tableOf('c'), 'x'),
        nulls(3, tableOf('d'), 'x')
      ],
      {
        scan: (table) =>
          ({
            a: { rows: [] },
            b: { rows: [{ table_rows: '10', q1: 'many' }] },
            c: { rows: [{ table_rows: '10', q2: '9007199254740993' }] },
            d: { rows: [{ table_rows: '-1', q3: '0' }] }
          })[table] ?? { rows: [] }
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'failed'],
      [1, 'failed'],
      [2, 'failed'],
      [3, 'failed']
    ]);
    expect(plain(result.problems.get(1) ?? [])).toBe(
      "the server's answer was not a count the record can hold"
    );
  });
});

describe('countRows, what an answer comes to', () => {
  // The scan of every table answers the same, for these tests
  function scanning(answer: WatchedRead): Script {
    return { scan: () => answer };
  }

  test.each([
    ['55P03', 'locked'],
    ['40001', 'replica_conflict']
  ] as const)(
    'says a scan that failed with %s is %s, with no words of the server’s',
    async (code, reason) => {
      const { counted: result } = await counted(
        [nulls(0, tableOf('orders'), 'a')],
        scanning({ problem: { what: ['the server’s words'], code }, code })
      );

      expect(reasons(result)).toEqual([[0, reason]]);
      expect(result.problems.size).toBe(0);
    }
  );

  test('says failed, with words of its own, for a scan cancelled while time was left, which its limit never ends', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'a')],
      scanning({ problem: { what: ['canceling statement due to user request'] }, code: '57014' })
    );

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe('another session cancelled the count');
  });

  test('says gave_way for a scan the watcher cancelled', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'a')],
      scanning({ gaveWay: true })
    );

    expect(reasons(result)).toEqual([[0, 'gave_way']]);
    expect(result.problems.size).toBe(0);
  });

  test('says failed, with the server’s words, for any other code', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'a')],
      scanning({
        problem: { what: ['permission denied for table orders'], code: '42501' },
        code: '42501'
      })
    );

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe('permission denied for table orders');
  });

  test('goes on to the next table after a scan that gave no count, with a code of the server’s', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('first'), 'a'), nulls(1, tableOf('second'), 'a')],
      {
        rights: () => ({ rows: [rightsRow(0, { tuples: 1 }), rightsRow(1, { tuples: 2 })] }),
        scan: exceptAt('first', { problem: { what: ['locked up'], code: '55P03' }, code: '55P03' })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'locked'],
      [1, null]
    ]);
    expect(scanned(seen)).toEqual(['first', 'second']);
  });

  test('reads no more after a failure with no code of the server’s, and says the same words for the rest', async () => {
    const { counted: result, seen } = await counted(
      [
        nulls(0, tableOf('first'), 'a'),
        nulls(1, tableOf('second'), 'a'),
        nulls(2, tableOf('third'), 'a')
      ],
      {
        rights: () => ({
          rows: [
            rightsRow(0, { tuples: 1 }),
            rightsRow(1, { tuples: 2 }),
            rightsRow(2, { tuples: 3 })
          ]
        }),
        scan: () => ({
          problem: { what: ['db:5432 closed the connection partway'] },
          code: undefined
        })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'failed'],
      [1, 'failed'],
      [2, 'failed']
    ]);
    expect([...result.problems.values()].map((words) => plain(words))).toEqual([
      'db:5432 closed the connection partway',
      'db:5432 closed the connection partway',
      'db:5432 closed the connection partway'
    ]);
    expect(scanned(seen)).toEqual(['first']);
  });

  test('gives every question the reason of a rights query that gave no rows', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('orders'), 'a'), everyRow(1, tableOf('invoices'))],
      { rights: () => ({ gaveWay: true }) }
    );

    expect(reasons(result)).toEqual([
      [0, 'gave_way'],
      [1, 'gave_way']
    ]);
    expect(seen.reads).toHaveLength(1);
  });

  test('says failed, with the server’s words, for every question when the rights query fails', async () => {
    const { counted: result } = await counted([nulls(0, tableOf('orders'), 'a')], {
      rights: () => ({ problem: { what: ['permission denied for pg_class'] }, code: '42501' })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe('permission denied for pg_class');
  });
});

describe('countRows, the time', () => {
  // Three tables of one question each, whose estimated rows are given by finding
  const THREE = [
    nulls(0, tableOf('a'), 'x'),
    nulls(1, tableOf('b'), 'x'),
    nulls(2, tableOf('c'), 'x')
  ];
  const SIZED = {
    rights: () => ({
      rows: [rightsRow(0, { tuples: 1 }), rightsRow(1, { tuples: 2 }), rightsRow(2, { tuples: 3 })]
    })
  };

  test('gives each read the time left of the limit, and the lock limit', async () => {
    const { seen } = await counted(
      THREE,
      { ...SIZED, takes: { rights: 1000, a: 2500, b: 500 } },
      10
    );

    expect(seen.reads.map(({ limits }) => limits)).toEqual([
      { statementMillis: 10_000, lockMillis: ROWS_LOCK_TIMEOUT_MILLIS },
      { statementMillis: 9000, lockMillis: ROWS_LOCK_TIMEOUT_MILLIS },
      { statementMillis: 6500, lockMillis: ROWS_LOCK_TIMEOUT_MILLIS },
      { statementMillis: 6000, lockMillis: ROWS_LOCK_TIMEOUT_MILLIS }
    ]);
  });

  test('counts the time of opening the session in the limit', async () => {
    const { seen } = await counted(THREE, { ...SIZED, opening: 4000 }, 10);

    expect(seen.reads[0]?.limits.statementMillis).toBe(6000);
  });

  test('says time_limit for the tables left when the time is spent, and reads none of them', async () => {
    const { counted: result, seen } = await counted(
      THREE,
      { ...SIZED, takes: { rights: 100, a: 9900 } },
      10
    );

    expect(reasons(result)).toEqual([
      [0, null],
      [1, 'time_limit'],
      [2, 'time_limit']
    ]);
    expect(scanned(seen)).toEqual(['a']);
    expect(result.problems.size).toBe(0);
  });

  test('says time_limit for every question, and reads nothing, when opening used all the time', async () => {
    const { counted: result, seen } = await counted(THREE, { opening: 10_000 }, 10);

    expect(reasons(result)).toEqual([
      [0, 'time_limit'],
      [1, 'time_limit'],
      [2, 'time_limit']
    ]);
    expect(seen.reads).toEqual([]);
    expect(seen.closes).toBe(1);
  });

  test('says time_limit for every question when the rights query used all the time', async () => {
    const { counted: result, seen } = await counted(
      THREE,
      { ...SIZED, takes: { rights: 10_000 } },
      10
    );

    expect(reasons(result)).toEqual([
      [0, 'time_limit'],
      [1, 'time_limit'],
      [2, 'time_limit']
    ]);
    expect(seen.reads).toHaveLength(1);
  });

  test('reads a scan for a time left however short, and leaves the server to end it', async () => {
    const { seen } = await counted(THREE, { ...SIZED, takes: { rights: 9999.5 } }, 10);

    expect(seen.reads[1]?.limits.statementMillis).toBe(1);
  });

  test('says time_limit for a scan the server ended at its limit, and the rest as the time is spent', async () => {
    const { counted: result } = await counted(
      THREE,
      {
        ...SIZED,
        takes: { rights: 100, b: 9900 },
        scan: exceptAt('b', { problem: { what: ['didn’t answer in time'] }, code: '57014' })
      },
      10
    );

    expect(reasons(result)).toEqual([
      [0, null],
      [1, 'time_limit'],
      [2, 'time_limit']
    ]);
  });
});

describe('countRows, the duplicates of a key', () => {
  test('reads the rights, then how the target compares the keys, then one scan for each key', async () => {
    const { seen } = await counted([
      duplicates(0, tableOf('orders'), ['number']),
      nulls(1, tableOf('orders'), 'shipped_at'),
      duplicates(2, tableOf('orders'), ['code', 'region'])
    ]);

    expect(seen.reads.map(({ sql }) => sql.split('\n')[0])).toEqual([
      'WITH asked (finding, place, namespace, name, column_name) AS (',
      'SET LOCAL search_path = pg_catalog, pg_temp;',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q1 FROM public.orders',
      'SET LOCAL search_path = pg_catalog, pg_temp;',
      'SET LOCAL search_path = pg_catalog, pg_temp;'
    ]);
    // Each scan of a key pins the path first, then groups the key
    expect(seen.reads.at(-2)?.sql).toContain('GROUP BY number::text COLLATE pg_catalog."default"');
    expect(seen.reads.at(-1)?.sql).toContain(
      'GROUP BY code::text COLLATE pg_catalog."default", region::text COLLATE pg_catalog."default"'
    );
  });

  test('asks the rights of each key column, one row each', async () => {
    const { seen } = await counted([duplicates(4, tableOf('orders'), ['code', 'region'])]);

    expect(seen.reads[0]?.sql).toContain(
      "(4, 0, E'public', E'orders', E'code'), (4, 1, E'public', E'orders', E'region')"
    );
  });

  test('gives the values, the rows that share them and the table’s rows, with the query to copy', async () => {
    const { counted: result } = await counted([duplicates(0, tableOf('orders'), ['number'])], {
      duplicates: () => ({ rows: [{ table_rows: '48310', values: '3', count: '7' }] })
    });

    expect(result.rows.get(0)).toEqual({
      counted: 'duplicate',
      count: 7,
      tableRows: 48_310,
      values: 3,
      nameInTarget: null,
      query:
        'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY number::text COLLATE pg_catalog."default") AS bfloo_shared FROM public.orders WHERE number IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY number::text COLLATE pg_catalog."default" LIMIT 100;\nCOMMIT;',
      notCounted: null
    });
  });

  test('groups each key column as the target said: its input type and its collation', async () => {
    const { seen } = await counted([duplicates(0, tableOf('codes'), ['code', 'n'])], {
      same: () => ({
        rows: [
          sameRow(0, { input_type: 'public.citext', collation: 'public.ci' }),
          sameRow(0, { input_type: null, collation: null })
        ]
      })
    });

    expect(seen.reads.at(-1)?.sql).toContain('GROUP BY code::public.citext COLLATE public.ci, n,');
  });

  test('says new_column or not_same, with its words, for a question not asked, and connects for none', async () => {
    const problem = ['region is new in this change'];
    const { counted: result, seen } = await counted([
      duplicates(0, tableOf('orders'), [], { unasked: { reason: 'new_column', problem } }),
      duplicates(1, tableOf('orders'), [], {
        unasked: { reason: 'not_same', problem: ['the operator class of code could not be named'] }
      })
    ]);

    expect(reasons(result)).toEqual([
      [0, 'new_column'],
      [1, 'not_same']
    ]);
    expect([...result.problems.values()].map((words) => plain(words))).toEqual([
      'region is new in this change',
      'the operator class of code could not be named'
    ]);
    expect(seen.opens).toEqual([]);
  });

  test('asks the rest when some questions are not asked', async () => {
    const unasked = { reason: 'new_column' as const, problem: ['region is new in this change'] };
    const { counted: result } = await counted([
      duplicates(0, tableOf('orders'), [], { unasked }),
      nulls(1, tableOf('orders'), 'a')
    ]);

    expect(reasons(result)).toEqual([
      [0, 'new_column'],
      [1, null]
    ]);
  });

  test('says not_same and operator_class, with words naming the environment, as the target answered', async () => {
    const custom = keyColumn('code', {
      operatorClass: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' })
    });
    const collated = keyColumn('name', {
      collation: namedKeyPart('collation', 'ci', { extension: 'icu_ext' })
    });
    const { counted: result, seen } = await counted(
      [
        duplicates(0, tableOf('codes'), [custom]),
        duplicates(1, tableOf('people'), [collated]),
        duplicates(2, tableOf('tags'), ['slug'])
      ],
      {
        same: () => ({
          rows: [
            sameRow(0, { same_equality: false }),
            sameRow(1, { collation_found: false, collation: null }),
            sameRow(2, { class_found: false, input_type: null, same_equality: false })
          ]
        })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'operator_class'],
      [1, 'not_same'],
      [2, 'not_same']
    ]);
    expect([...result.problems.values()].map((words) => plain(words))).toEqual([
      'code uses public.ci_ops, whose equality the count cannot follow',
      'production has no ci of the extension icu_ext',
      'production has no pg_catalog.text_ops'
    ]);
    expect(scanned(seen)).toEqual([]);
  });

  test('gives each key the reason of a check that gave no rows, and counts the rest', async () => {
    const { counted: result } = await counted(
      [duplicates(0, tableOf('orders'), ['number']), nulls(1, tableOf('orders'), 'a')],
      { same: () => ({ gaveWay: true }) }
    );

    expect(reasons(result)).toEqual([
      [0, 'gave_way'],
      [1, null]
    ]);
  });

  test('says time_limit for every key, and checks none, when the rights used all the time', async () => {
    const { counted: result, seen } = await counted(
      [duplicates(0, tableOf('orders'), ['number'])],
      { takes: { rights: 60_000 } }
    );

    expect(reasons(result)).toEqual([[0, 'time_limit']]);
    expect(seen.reads).toHaveLength(1);
  });

  test('says failed, in words, for a scan of a key whose row holds no count the record can hold', async () => {
    const { counted: result } = await counted([duplicates(0, tableOf('orders'), ['number'])], {
      duplicates: () => ({ rows: [{ table_rows: '10', values: null, count: '2' }] })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the server's answer was not a count the record can hold"
    );
  });

  test.each([
    ['an expression', { columns: [keyExpression('(100 / n)')] }, 'expression'],
    ['a condition', { predicate: '(100 / n) > 1' }, 'condition'],
    [
      'both',
      { columns: [keyExpression('(100 / n)')], predicate: 'n > 0' },
      'expression or condition'
    ]
  ])(
    'names the SQLSTATE, never the server’s message or a value, for a scan of a key with %s that fails on a row',
    async (_, parts, evaluating) => {
      const message = 'invalid input syntax for type integer: "secret-value"';
      const { counted: result } = await counted(
        [duplicates(0, tableOf('orders'), ['n'], { ...parts })],
        { duplicates: () => ({ problem: { what: [message], code: '22012' }, code: '22012' }) }
      );

      const said = plain(result.problems.get(0) ?? []);

      expect(reasons(result)).toEqual([[0, 'failed']]);
      expect(said).toBe(
        `the key's ${evaluating} fails on a row (22012, division by zero): the migration fails on it too`
      );
      expect(said).not.toContain('secret-value');
    }
  );

  test('says what a plain key’s failed scan says, as before, whatever the code', async () => {
    const { counted: result } = await counted([duplicates(0, tableOf('orders'), ['number'])], {
      duplicates: () => ({
        problem: { what: ['the server’s words'], code: '22012' },
        code: '22012'
      })
    });

    expect(plain(result.problems.get(0) ?? [])).toBe('the server’s words');
  });

  test('says failed for a key the target’s answer says nothing of', async () => {
    const { counted: result } = await counted([duplicates(0, tableOf('orders'), ['number'])], {
      same: () => ({ rows: [] })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
  });
});

describe('the rows a count gives', () => {
  test('hold exactly the fields of the record’s rows, for a count and for none', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('orders'), 'a'), nulls(1, tableOf('gone'), 'a')],
      { rights: () => ({ rows: [rightsRow(0), rightsRow(1, { table_found: false })] }) }
    );

    const fields = (rows: FindingRows | undefined) => Object.keys(rows ?? {}).sort();

    expect(fields(result.rows.get(0))).toEqual(fields(result.rows.get(1)));
    expect(fields(result.rows.get(0))).toEqual([
      'count',
      'counted',
      'nameInTarget',
      'notCounted',
      'query',
      'tableRows',
      'values'
    ]);
  });
});
