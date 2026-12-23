// `countRows` and its parts, against a scripted session and a clock the test moves: the limits of
// each read from the time left, the tables scanned one each and the smallest first, no read once
// the time is spent, what each answer of the session comes to (each code, a read that gave way, a
// failure that ends the session), what the role may not read left unscanned, a second connection
// that could not be opened, the session closed on every path, and the numbers read from the
// scan's row; and what a drop loses (as of 2026-12-12): which scans a drop shares, the sums over a
// partitioned table's partitions, the partitions left out and the reasons a sum is not made; and
// the rows a narrower type does not fit (as of 2026-12-20): both counts in the table's one scan,
// the query of the rows that fail or else of those changed, a text made an integer on a target
// with no `pg_input_is_valid`, and the sums over the leaves of a table with a foreign partition

import { describe, expect, test } from 'bun:test';

import type { Settings } from '@bfloo/database/connection/settings';
import type {
  openWatchedSession,
  ReadLimits,
  WatchedRead
} from '@bfloo/database/connection/watched';
import { plain, say } from '@bfloo/words';

import type { FindingRows, NotCountedReason } from '../review/types.ts';
import type { PrintedReference } from '../snapshot/types.ts';
import { ROWS_LOCK_TIMEOUT_MILLIS, WATCH_INTERVAL_MILLIS } from './constants.ts';
import { countRows, limitsOf, type Scan, scansOf } from './count.ts';
import type { LabelReading } from './label-sum.ts';
import {
  checkedAs,
  checking,
  duplicates,
  equalityOf,
  everyRow,
  groupedAs,
  keyColumn,
  keyExpression,
  labelled,
  leafRow,
  lostTable,
  lostValues,
  namedKeyPart,
  notFitting,
  nulls,
  pointedAs,
  pointing,
  readAs,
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
  // The answer to the query of the leaves of tables with a foreign descendant (no row, by default:
  // every partition is foreign)
  leaves?: (sql: string) => WatchedRead;
  // The answer to the query of the sequences of identity columns (a sequence the role may read,
  // `<table>_<column>_seq`, for every question, by default)
  sequences?: (sql: string) => WatchedRead;
  // The answer to the read of a sequence's last value, by the sequence's name; 1 by default
  lastValue?: (sequence: string) => WatchedRead;
  // The answer to a scan of a table, by the table's name; a count of 1 for every question, in a
  // table of 10 rows, by default
  scan?: (table: string, sql: string) => WatchedRead;
  // The answer to a scan of a key's duplicates, by the table's name; 1 value held by 2 of 10 rows
  // by default
  duplicates?: (table: string, sql: string) => WatchedRead;
  // The answer to a scan of a check, by the table's name; 2 of 10 rows break it by default
  checks?: (table: string, sql: string) => WatchedRead;
  // The answer to a scan of a foreign key, by the key's table's name; 2 of 10 rows match no row by
  // default
  keys?: (table: string, sql: string) => WatchedRead;
  // The milliseconds a read takes, by what it reads (`rights`, `same`, or a table's name); 0 by
  // default
  takes?: Record<string, number>;
  // The milliseconds opening takes
  opening?: number;
  // What opening gives instead of a session
  opened?: Awaited<ReturnType<typeof openWatchedSession>>;
  // The schemas and tables the gate compares, by `schema.table` (every table, by default)
  compared?: string[];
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

// What the rights query says of a table that is partitioned and has a foreign partition
const FOREIGN_PARTITION = { relkind: 'p', foreign_below: true };

// What the rights query says of a plain table that has a foreign child
const FOREIGN_CHILD = { relkind: 'r', foreign_below: true };

// The answer to the rights query with the columns a test gives each finding's row, by the finding
// (every right and a plain table with no foreign descendant for any other column or finding), and
// `rest` for the rows of the findings it does not name
function rightsWith(
  byFinding: Record<number, Record<string, unknown>>,
  rest: Record<string, unknown> = {}
): (sql: string) => WatchedRead {
  return (sql) => {
    const findings = [...sql.matchAll(/\((\d+), \d+, E'/g)].map(([, finding]) => Number(finding));
    return { rows: findings.map((finding) => rightsRow(finding, byFinding[finding] ?? rest)) };
  };
}

// The answer to the query of the sequences when no test says otherwise: for every question, the
// sequence `<table>_<column>_seq` of `public`, which the role may read
function readableSequences(sql: string): WatchedRead {
  const asked = [...sql.matchAll(/\((\d+), E'(\w+)', E'(\w+)', E'(\w+)'\)/g)];
  return {
    rows: asked.map(([, finding, , table, column]) => ({
      finding: Number(finding),
      sequence_namespace: 'public',
      sequence_name: `${table}_${column}_seq`,
      can_read: true
    }))
  };
}

// The answer to the read of a sequence's last value when no test says otherwise: 1
function firstValue(): WatchedRead {
  return { rows: [{ last_value: '1' }] };
}

// The answer to the query of the leaves when no test says otherwise: no row, as every partition
// and child is foreign
function noLeaves(): WatchedRead {
  return { rows: [] };
}

// The answer to the query of the leaves for the leaves a test names, each of the finding it is for:
// the leaves of one finding, each by its name, with the rights of `leafRow`
function leavesFor(finding: number, names: string[], parts: Record<string, unknown> = {}) {
  return (): WatchedRead => ({ rows: names.map((name) => leafRow(finding, name, parts)) });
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
    is_volatile: null,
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

// The answer to a scan of a check when no test says otherwise: 2 of 10 rows break it, as the
// server gives counts, as text
function twoBroken(): WatchedRead {
  return { rows: [{ table_rows: '10', count: '2' }] };
}

// The answer to a scan when no test says otherwise: a table of 10 rows, 1 of which holds NULL
// in each column asked about
function tenRows(_table: string, sql: string): WatchedRead {
  const columns = [...sql.matchAll(/AS (q\d+)/g)].map(([, name]) => [name, '1']);
  return { rows: [{ table_rows: '10', ...Object.fromEntries(columns) }] };
}

// The answer to the scan of the key on `customer_id`: 3 of 10 rows, and 1 of 10 for any other key
function threeForCustomer(_table: string, sql: string): WatchedRead {
  const count = sql.includes('f.customer_id') ? '3' : '1';
  return { rows: [{ table_rows: '10', count }] };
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
          const sequence = /AS last_value FROM public\.(\w+)$/.exec(sql)?.[1];
          const table =
            sequence === undefined ? /FROM (?:ONLY )?public\.(\w+)$/.exec(sql)?.[1] : undefined;
          const keyed = /FROM (?:ONLY )?public\.(\w+) GROUP BY/.exec(sql)?.[1];
          const pointed = /FROM (?:ONLY )?public\.(\w+) AS f$/.exec(sql)?.[1];
          const checked =
            pointed === undefined
              ? /FROM (?:ONLY )?public\.(\w+) AS \w+$/.exec(sql)?.[1]
              : undefined;
          let catalog = 'rights';
          if (sql.includes('class_schema')) catalog = 'same';
          if (sql.includes('AS leaf_name')) catalog = 'leaves';
          if (sql.includes('has_sequence_privilege')) catalog = 'sequences';
          if (sequence !== undefined) catalog = 'last_value';
          clock.now += script.takes?.[table ?? keyed ?? checked ?? pointed ?? catalog] ?? 0;

          // 2. A scan of a table, of a key or of a check, or else a sequence's last value, the
          // sequences' query, the check of the keys, the leaves' query or the rights query
          if (sequence !== undefined) return (script.lastValue ?? firstValue)(sequence);
          if (catalog === 'sequences') return (script.sequences ?? readableSequences)(sql);
          if (table !== undefined) return (script.scan ?? tenRows)(table, sql);
          if (keyed !== undefined) return (script.duplicates ?? oneShared)(keyed, sql);
          if (checked !== undefined) return (script.checks ?? twoBroken)(checked, sql);
          if (pointed !== undefined) return (script.keys ?? twoBroken)(pointed, sql);
          if (catalog === 'leaves') return (script.leaves ?? noLeaves)(sql);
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
    compared: ({ namespace, name }) =>
      script.compared === undefined || script.compared.includes(`${namespace}.${name}`),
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
  if (scan.kind === 'label') return scan.reads.map(({ reading }) => reading.question.finding);
  return scan.kind === 'duplicate' || scan.kind === 'orphan'
    ? [scan.question.finding]
    : scan.questions.map(({ finding }) => finding);
}

// The tables the scans read, in order, a table's scan or a key's
function scanned(seen: Seen): string[] {
  return seen.reads.flatMap(
    ({ sql }) => /FROM (?:ONLY )?public\.(\w+)(?:$| GROUP BY)/.exec(sql)?.[1] ?? []
  );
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

  // A question about a label that reads the tables given, one column each, with their estimates
  function reading(finding: number, tables: [name: string, tuples: number | null][]): LabelReading {
    const question = labelled(finding, 'mood', 'sad', []);
    return {
      question,
      tables: tables.map(([name, tuples]) => ({
        table: tableOf(name),
        tuples,
        read: { question, columns: [{ column: 'm', array: false }] },
        entries: [{ name: `${name}.m`, partition: false }]
      }))
    };
  }

  test('makes one scan for a table of the questions about a label that read it, and orders it with the others', () => {
    const scans = scansOf(
      [{ question: nulls(9, tableOf('middle'), 'a'), tuples: 50 }],
      [
        reading(0, [
          ['large', 1000],
          ['small', 5]
        ]),
        reading(1, [['large', 1000]])
      ]
    );

    expect(scans.map((scan) => [scan.kind, scan.table.name, findingsOf(scan)])).toEqual([
      ['label', 'small', [0]],
      ['table', 'middle', [9]],
      ['label', 'large', [0, 1]]
    ]);
  });

  test('never joins a label’s scan to the scan of a table of NULLs', () => {
    const scans = scansOf(
      [{ question: nulls(0, tableOf('orders'), 'a'), tuples: 10 }],
      [reading(1, [['orders', 10]])]
    );

    expect(scans.map(({ kind }) => kind)).toEqual(['table', 'label']);
  });

  test('scans each leaf of a question apart, FROM ONLY, ordered by the leaf’s own estimate', () => {
    const leaf = (name: string, tuples: number | null) => ({
      table: tableOf(name),
      withheld: null,
      tuples,
      pending: false
    });

    const scans = scansOf([
      {
        question: nulls(0, tableOf('fp'), 'v'),
        tuples: 1,
        leaves: [leaf('big', 500), leaf('tiny', 2)]
      },
      { question: nulls(1, tableOf('orders'), 'a'), tuples: 10 }
    ]);

    expect(scans.map((scan) => [scan.table.name, scan.kind === 'table' && scan.only])).toEqual([
      ['tiny', true],
      ['orders', false],
      ['big', true]
    ]);
  });

  test('makes one scan of a leaf for the questions that share it, and another of the same table read through itself', () => {
    const leaf = { table: tableOf('fp1'), withheld: null, tuples: 5, pending: false };

    const scans = scansOf([
      { question: nulls(0, tableOf('fp'), 'v'), tuples: 1, leaves: [leaf] },
      { question: everyRow(1, tableOf('fp')), tuples: 1, leaves: [leaf] },
      { question: nulls(2, tableOf('fp1'), 'w'), tuples: 5 }
    ]);

    expect(scans.map((scan) => [scan.kind === 'table' && scan.only, findingsOf(scan)])).toEqual([
      [true, [0, 1]],
      [false, [2]]
    ]);
  });

  test('makes no scan for a question with no leaf to read', () => {
    expect(scansOf([{ question: nulls(0, tableOf('fp'), 'v'), tuples: 1, leaves: [] }])).toEqual(
      []
    );
  });

  test('shares the table’s scan between a plain table’s drop with no child and its other questions', () => {
    const own = { kind: 'own', children: false } as const;

    const scans = scansOf([
      { question: nulls(0, tableOf('orders'), 'a'), tuples: 10 },
      { question: readAs(lostValues(1, tableOf('orders'), 'b', []), own), tuples: 10 },
      { question: readAs(lostTable(2, tableOf('orders'), []), own), tuples: 10 }
    ]);

    expect(scans.map((scan) => [scan.kind === 'table' && scan.only, findingsOf(scan)])).toEqual([
      [false, [0, 1, 2]]
    ]);
  });

  test('reads the own rows of a plain table with inheritance children in a scan FROM ONLY, apart from the table’s', () => {
    const own = { kind: 'own', children: true } as const;

    const scans = scansOf([
      { question: nulls(0, tableOf('ip'), 'a'), tuples: 10 },
      { question: readAs(lostValues(1, tableOf('ip'), 'b', []), own), tuples: 10 },
      { question: readAs(lostTable(2, tableOf('ip'), []), own), tuples: 10 }
    ]);

    expect(scans.map((scan) => [scan.kind === 'table' && scan.only, findingsOf(scan)])).toEqual([
      [false, [0]],
      [true, [1, 2]]
    ]);
  });

  test('makes one scan of a partition for its parent’s drop and its own, whichever comes first', () => {
    const own = { kind: 'own', children: false } as const;
    const partitions = { kind: 'partitions', foreign: false } as const;
    const leaf = { table: tableOf('events_a'), withheld: null, tuples: 5, pending: false };
    const parent = {
      question: readAs(lostTable(0, tableOf('events'), []), partitions),
      tuples: 0,
      leaves: [leaf]
    };
    const itself = { question: readAs(lostTable(1, tableOf('events_a'), []), own), tuples: 5 };

    const shapes = [scansOf([parent, itself]), scansOf([itself, parent])].map((scans) =>
      scans.map((scan) => [scan.kind === 'table' && scan.only, findingsOf(scan)])
    );

    expect(shapes).toEqual([[[true, [0, 1]]], [[true, [0, 1]]]]);
  });

  test('reads a partitioned table through no scan of its own, only its partitions', () => {
    const partitions = { kind: 'partitions', foreign: false } as const;
    const leaf = (name: string) => ({
      table: tableOf(name),
      withheld: null,
      tuples: 5,
      pending: false
    });

    const scans = scansOf([
      {
        question: readAs(lostTable(0, tableOf('events'), []), partitions),
        tuples: 0,
        leaves: [leaf('events_a'), leaf('events_b')]
      }
    ]);

    expect(scans.map((scan) => scan.table.name)).toEqual(['events_a', 'events_b']);
  });
});

describe('countRows, the session', () => {
  test('connects and opens nothing for no question', async () => {
    const { counted: result, seen } = await counted([]);

    expect(result).toEqual({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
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
      compared: () => true,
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
      'WITH asked (finding, place, class_schema, class_extension, class_name, collation_schema, collation_extension, collation_name) AS (',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE shipped_at IS NOT DISTINCT FROM NULL) AS q1 FROM public.orders',
      expect.stringContaining('SELECT coalesce(sum(n), 0) AS table_rows'),
      expect.stringContaining('SELECT coalesce(sum(n), 0) AS table_rows')
    ]);
    // Each scan of a key groups the key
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
      changed: null,
      sequenceValue: null,
      tableRows: 48_310,
      values: 3,
      nameInTarget: null,
      query:
        'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM (SELECT *, count(*) OVER (PARTITION BY number::text COLLATE pg_catalog."default") AS bfloo_shared FROM ONLY public.orders WHERE number IS DISTINCT FROM NULL) shared WHERE bfloo_shared > 1 ORDER BY number::text COLLATE pg_catalog."default" LIMIT 100;\nCOMMIT;',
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

describe('countRows, a table with a foreign partition or child', () => {
  // The rights of every question's table when it is partitioned and has a foreign partition
  const partitioned = { rights: rightsWith({}, FOREIGN_PARTITION) };

  test('reads the rights, then the leaves once for all, then each leaf FROM ONLY, never the table', async () => {
    const { counted: result, seen } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: leavesFor(0, ['fp1', 'fp2'])
    });

    expect(seen.reads.map(({ sql }) => sql.split('\n')[0])).toEqual([
      'WITH asked (finding, place, namespace, name, column_name) AS (',
      'WITH RECURSIVE asked (finding, namespace, name, with_pending) AS (',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE v IS NOT DISTINCT FROM NULL) AS q0 FROM ONLY public.fp1',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE v IS NOT DISTINCT FROM NULL) AS q0 FROM ONLY public.fp2'
    ]);
    expect(seen.reads[1]?.sql).toContain("VALUES (0, E'public', E'fp', false)");
    expect(seen.reads[1]?.sql).toContain("VALUES (0, E'v')");
    expect(result.rows.get(0)).toMatchObject({ count: 2, tableRows: 20, notCounted: null });
  });

  test('gives no query to copy for a count above 0, as one through the table reads the foreign table', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('fp'), 'v'), everyRow(1, tableOf('fp')), nulls(2, tableOf('orders'), 'a')],
      {
        rights: rightsWith({ 0: FOREIGN_PARTITION, 1: FOREIGN_CHILD }),
        leaves: () => ({ rows: [leafRow(0, 'fp1'), leafRow(1, 'fp1')] })
      }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 1, notCounted: null, query: null });
    expect(result.rows.get(1)).toMatchObject({ count: 10, notCounted: null, query: null });
    expect(result.rows.get(2)?.query).toBe(
      'SELECT * FROM public.orders WHERE a IS NOT DISTINCT FROM NULL LIMIT 100;'
    );
  });

  test('sums the numbers of the leaves, for a count of every row too', async () => {
    const { counted: result } = await counted([everyRow(0, tableOf('fp'))], {
      ...partitioned,
      leaves: leavesFor(0, ['fp1', 'fp2', 'fp3']),
      scan: (table) => ({ rows: [{ table_rows: { fp2: '5' }[table] ?? '10' }] })
    });

    expect(result.rows.get(0)).toMatchObject({
      counted: 'all',
      count: 25,
      tableRows: 25,
      notCounted: null
    });
  });

  test('reads the leaves in order of their size with every other scan, the smallest first', async () => {
    const { seen } = await counted(
      [nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('orders'), 'a')],
      {
        rights: rightsWith({ 0: FOREIGN_PARTITION, 1: { tuples: 50 } }),
        leaves: () => ({
          rows: [
            leafRow(0, 'large', { tuples: 900 }),
            leafRow(0, 'small', { tuples: 3 }),
            leafRow(0, 'unknown', { tuples: -1 })
          ]
        })
      }
    );

    expect(scanned(seen)).toEqual(['small', 'orders', 'large', 'unknown']);
  });

  test('reads a table with no foreign descendant through the table, and asks no leaves for it', async () => {
    const { seen } = await counted([
      nulls(0, tableOf('orders'), 'a'),
      everyRow(1, tableOf('tags'))
    ]);

    expect(seen.reads.some(({ sql }) => sql.includes('AS leaf_name'))).toBe(false);
    expect(seen.reads.some(({ sql }) => sql.includes('ONLY'))).toBe(false);
  });

  test('keeps a table counted through itself and the same table counted as a leaf two scans', async () => {
    const { seen } = await counted([nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('fp1'), 'w')], {
      rights: rightsWith({ 0: FOREIGN_PARTITION }),
      leaves: leavesFor(0, ['fp1'])
    });

    expect(scanned(seen)).toEqual(['fp1', 'fp1']);
    expect(seen.reads.slice(2).map(({ sql }) => sql.includes('FROM ONLY public.fp1'))).toEqual([
      false,
      true
    ]);
  });

  test('reads a leaf once for the questions that share it, each with its own column', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('fp'), 'w')],
      {
        ...partitioned,
        leaves: () => ({ rows: [leafRow(0, 'fp1'), leafRow(1, 'fp1')] })
      }
    );

    expect(scanned(seen)).toEqual(['fp1']);
    expect(seen.reads.at(-1)?.sql).toContain(
      'AS q0, count(*) FILTER (WHERE w IS NOT DISTINCT FROM NULL) AS q1'
    );
    expect(reasons(result)).toEqual([
      [0, null],
      [1, null]
    ]);
  });

  test('counts none of none, and reads no table, when every partition is foreign', async () => {
    const { counted: result, seen } = await counted([nulls(0, tableOf('fp'), 'v')], partitioned);

    expect(result.rows.get(0)).toEqual({
      counted: 'null',
      count: 0,
      changed: null,
      sequenceValue: null,
      tableRows: 0,
      values: null,
      nameInTarget: null,
      query: null,
      notCounted: null
    });
    expect(scanned(seen)).toEqual([]);
    expect(seen.reads).toHaveLength(2);
  });

  test('says no_read_right, naming the first leaf the role may not read, and reads no leaf', async () => {
    const { counted: result, seen } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: () => ({
        rows: [
          leafRow(0, 'fp1'),
          leafRow(0, 'fp2', { can_read: false }),
          leafRow(0, 'fp3', { can_use_schema: false })
        ]
      })
    });

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
    expect(result.leafNames).toEqual(new Map([[0, 'public.fp2']]));
    expect(scanned(seen)).toEqual([]);
  });

  test('says row_security, naming the leaf row security applies to', async () => {
    const { counted: result } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: () => ({ rows: [leafRow(0, 'fp1'), leafRow(0, 'fp2', { row_security: true })] })
    });

    expect(reasons(result)).toEqual([[0, 'row_security']]);
    expect(result.leafNames).toEqual(new Map([[0, 'public.fp2']]));
  });

  test('withholds only the question whose column the role may not read of a leaf another may be counted over', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('fp'), 'w')],
      {
        ...partitioned,
        leaves: () => ({ rows: [leafRow(0, 'fp1'), leafRow(1, 'fp1', { can_read: false })] })
      }
    );

    expect(reasons(result)).toEqual([
      [0, null],
      [1, 'no_read_right']
    ]);
    expect(seen.reads.at(-1)?.sql).not.toContain('AS q1');
  });

  test('says what a leaf’s scan gave, naming it, and reads no other leaf for the question', async () => {
    const { counted: result, seen } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: () => ({
        rows: [
          leafRow(0, 'fp1', { tuples: 1 }),
          leafRow(0, 'fp2', { tuples: 2 }),
          leafRow(0, 'fp3', { tuples: 3 })
        ]
      }),
      scan: exceptAt('fp2', { gaveWay: true })
    });

    expect(reasons(result)).toEqual([[0, 'gave_way']]);
    expect(result.leafNames).toEqual(new Map([[0, 'public.fp2']]));
    expect(scanned(seen)).toEqual(['fp1', 'fp2']);
  });

  test('keeps a failure’s words and names the leaf', async () => {
    const { counted: result } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: leavesFor(0, ['fp1']),
      scan: () => ({
        problem: { what: ['permission denied for table fp1'], code: '42501' },
        code: '42501'
      })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe('permission denied for table fp1');
    expect(result.leafNames.get(0)).toBe('public.fp1');
  });

  test('says failed, naming the leaf, for a leaf whose row holds no number', async () => {
    const { counted: result } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: leavesFor(0, ['fp1']),
      scan: () => ({ rows: [{ table_rows: 'many', q0: '1' }] })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(result.leafNames.get(0)).toBe('public.fp1');
  });

  test('says time_limit, naming the leaf not read, when the time is spent before its scan', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v')],
      {
        ...partitioned,
        leaves: () => ({
          rows: [leafRow(0, 'fp1', { tuples: 1 }), leafRow(0, 'fp2', { tuples: 2 })]
        }),
        takes: { fp1: 61_000 }
      },
      60
    );

    expect(reasons(result)).toEqual([[0, 'time_limit']]);
    expect(result.leafNames.get(0)).toBe('public.fp2');
    expect(scanned(seen)).toEqual(['fp1']);
  });

  test('says time_limit, with no leaf, when no time is left to ask for the leaves', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v')],
      { ...partitioned, takes: { rights: 61_000 } },
      60
    );

    expect(reasons(result)).toEqual([[0, 'time_limit']]);
    expect(result.leafNames.size).toBe(0);
    expect(seen.reads).toHaveLength(1);
  });

  test('gives every such question the reason of the leaves’ read when it gave no rows', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('fp'), 'v'), everyRow(1, tableOf('fp'))],
      { ...partitioned, leaves: () => ({ gaveWay: true }) }
    );

    expect(reasons(result)).toEqual([
      [0, 'gave_way'],
      [1, 'gave_way']
    ]);
    expect(result.leafNames.size).toBe(0);
  });

  test('says failed when the answer about the leaves is not understood', async () => {
    const { counted: result } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: () => ({ rows: [leafRow(0, 'fp1', { can_read: 'yes' })] })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the server's answer to what the role may read was not understood"
    );
  });

  test('says failed, naming the leaf, for a sum the record cannot hold exactly', async () => {
    const nearlyMost = String(Number.MAX_SAFE_INTEGER - 1);
    const { counted: result } = await counted([nulls(0, tableOf('fp'), 'v')], {
      ...partitioned,
      leaves: () => ({
        rows: [leafRow(0, 'fp1', { tuples: 1 }), leafRow(0, 'fp2', { tuples: 2 })]
      }),
      scan: () => ({ rows: [{ table_rows: nearlyMost, q0: '1' }] })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the server's answer was not a count the record can hold"
    );
    expect(result.leafNames.get(0)).toBe('public.fp2');
  });

  test('ends the count of every question, naming the leaf, when a leaf’s scan ends the session', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('orders'), 'a')],
      {
        rights: rightsWith({ 0: FOREIGN_PARTITION, 1: { tuples: 50 } }),
        leaves: () => ({
          rows: [leafRow(0, 'fp1', { tuples: 1 }), leafRow(0, 'fp2', { tuples: 2 })]
        }),
        scan: exceptAt('fp1', {
          problem: { what: ['the connection was lost'] },
          code: undefined
        })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'failed'],
      [1, 'failed']
    ]);
    expect(plain(result.problems.get(0) ?? [])).toBe('the connection was lost');
    expect(plain(result.problems.get(1) ?? [])).toBe('the connection was lost');
    expect(result.leafNames).toEqual(new Map([[0, 'public.fp1']]));
    expect(scanned(seen)).toEqual(['fp1']);
  });

  test('reads no more leaves for a question whose leaf gave way, and still reads a later leaf another question shares', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('fp'), 'w')],
      {
        ...partitioned,
        leaves: () => ({
          rows: [
            leafRow(0, 'fp1', { tuples: 1 }),
            leafRow(0, 'fp2', { tuples: 2 }),
            leafRow(1, 'fp2', { tuples: 2 })
          ]
        }),
        scan: exceptAt('fp1', { gaveWay: true })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'gave_way'],
      [1, null]
    ]);
    expect(result.leafNames).toEqual(new Map([[0, 'public.fp1']]));
    expect(scanned(seen)).toEqual(['fp1', 'fp2']);
    expect(seen.reads.at(-1)?.sql).toContain('AS q1');
    expect(seen.reads.at(-1)?.sql).not.toContain('AS q0');
    expect(result.rows.get(1)).toMatchObject({ count: 1, tableRows: 10, notCounted: null });
  });

  test('counts the others as it always does when one question is owed to a leaf', async () => {
    const { counted: result } = await counted(
      [nulls(0, tableOf('fp'), 'v'), nulls(1, tableOf('orders'), 'a')],
      {
        rights: rightsWith({ 0: FOREIGN_PARTITION }),
        leaves: () => ({ rows: [leafRow(0, 'fp1', { row_security: true })] })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'row_security'],
      [1, null]
    ]);
  });

  test('counts NULLs and every row of a new column as before over a partition in a schema the gate does not compare, which only a drop is not counted for', async () => {
    const { counted: result, seen } = await counted(
      [nulls(0, tableOf('fp'), 'v'), everyRow(1, tableOf('fp'))],
      {
        ...partitioned,
        compared: ['public.fp'],
        leaves: () => ({ rows: [leafRow(0, 'fp1'), leafRow(1, 'fp1')] })
      }
    );

    expect(reasons(result)).toEqual([
      [0, null],
      [1, null]
    ]);
    expect(result.rows.get(0)).toMatchObject({ count: 1, tableRows: 10 });
    expect(result.problems.size).toBe(0);
    expect(scanned(seen)).toEqual(['fp1']);
  });
});

describe('countRows, the rows a key covers', () => {
  test('scans a plain table FROM ONLY, and gives the query to copy FROM ONLY', async () => {
    const { counted: result, seen } = await counted([duplicates(0, tableOf('ip'), ['email'])]);

    expect(seen.reads.at(-1)?.sql).toContain(' FROM ONLY public.ip GROUP BY ');
    expect(result.rows.get(0)?.query).toContain(' FROM ONLY public.ip WHERE ');
  });

  test('scans a plain table with a foreign child FROM ONLY too, which no key covers', async () => {
    const { counted: result, seen } = await counted([duplicates(0, tableOf('ip'), ['email'])], {
      rights: rightsWith({}, FOREIGN_CHILD)
    });

    expect(seen.reads.at(-1)?.sql).toContain(' FROM ONLY public.ip GROUP BY ');
    expect(reasons(result)).toEqual([[0, null]]);
  });

  test('scans a partitioned table through the table, which its key covers whole', async () => {
    const { counted: result, seen } = await counted([duplicates(0, tableOf('p'), ['email'])], {
      rights: rightsWith({}, { relkind: 'p' })
    });

    expect(seen.reads.at(-1)?.sql).toContain(' FROM public.p GROUP BY ');
    expect(result.rows.get(0)?.query).toContain(' FROM public.p WHERE ');
  });

  test('does not count a key on a partitioned table with a foreign partition, and scans nothing', async () => {
    const { counted: result, seen } = await counted(
      [duplicates(0, tableOf('fp'), ['id']), nulls(1, tableOf('orders'), 'a')],
      { rights: rightsWith({ 0: FOREIGN_PARTITION }) }
    );

    expect(result.rows.get(0)).toEqual({
      counted: 'duplicate',
      count: null,
      changed: null,
      sequenceValue: null,
      tableRows: null,
      values: null,
      nameInTarget: null,
      query: null,
      notCounted: 'foreign_partition'
    });
    expect(result.problems.size).toBe(0);
    expect(result.leafNames.size).toBe(0);
    expect(reasons(result)).toEqual([
      [0, 'foreign_partition'],
      [1, null]
    ]);
    expect(scanned(seen)).toEqual(['orders']);
    expect(seen.reads.some(({ sql }) => sql.includes('GROUP BY'))).toBe(false);
  });

  test('asks the target nothing more of a key that is not counted for a foreign partition', async () => {
    const { seen } = await counted([duplicates(0, tableOf('fp'), ['id'])], {
      rights: rightsWith({}, FOREIGN_PARTITION)
    });

    expect(seen.reads).toHaveLength(1);
  });
});

describe('countRows, what a drop loses', () => {
  // The rights of every question's table when it is partitioned, with no foreign partition
  const partitioned = { rights: rightsWith({}, { relkind: 'p' }) };

  test('counts the rows of a plain table that hold a value in the dropped column, in the table’s one scan', async () => {
    const { counted: result, seen } = await counted([
      lostValues(0, tableOf('orders'), 'nickname', []),
      nulls(1, tableOf('orders'), 'shipped')
    ]);

    expect(seen.reads.at(-1)?.sql).toBe(
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE nickname IS DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE shipped IS NOT DISTINCT FROM NULL) AS q1 FROM public.orders'
    );
    expect(scanned(seen)).toEqual(['orders']);
    expect(result.rows.get(0)).toEqual({
      counted: 'value',
      count: 1,
      changed: null,
      sequenceValue: null,
      tableRows: 10,
      values: null,
      nameInTarget: null,
      query: 'SELECT * FROM ONLY public.orders WHERE nickname IS DISTINCT FROM NULL LIMIT 100;',
      notCounted: null
    });
    expect(result.partitions.size).toBe(0);
  });

  test('counts every row of a dropped plain table, and gives the query of its own rows', async () => {
    const { counted: result, seen } = await counted([lostTable(0, tableOf('audit_log'), [])]);

    expect(seen.reads.at(-1)?.sql).toBe('SELECT count(*) AS table_rows FROM public.audit_log');
    expect(result.rows.get(0)).toEqual({
      counted: 'all',
      count: 10,
      changed: null,
      sequenceValue: null,
      tableRows: 10,
      values: null,
      nameInTarget: null,
      query: 'SELECT * FROM ONLY public.audit_log LIMIT 100;',
      notCounted: null
    });
  });

  test('reads a plain table with inheritance children FROM ONLY, a scan apart from the table’s own through itself', async () => {
    const { counted: result, seen } = await counted(
      [lostValues(0, tableOf('ip'), 'v', []), nulls(1, tableOf('ip'), 'w')],
      { rights: rightsWith({ 0: { has_children: true } }) }
    );

    expect(seen.reads.slice(1).map(({ sql }) => sql)).toEqual([
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE v IS DISTINCT FROM NULL) AS q0 FROM ONLY public.ip',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE w IS NOT DISTINCT FROM NULL) AS q1 FROM public.ip'
    ]);
    expect(result.rows.get(0)?.query).toBe(
      'SELECT * FROM ONLY public.ip WHERE v IS DISTINCT FROM NULL LIMIT 100;'
    );
  });

  test('says nothing was counted of a table the role may not read, as for any count', async () => {
    const { counted: result, seen } = await counted(
      [lostValues(0, tableOf('orders'), 'nickname', [])],
      { rights: rightsWith({ 0: { can_read: false } }) }
    );

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
    expect(scanned(seen)).toEqual([]);
  });

  test('sums the rows of the partitions of a partitioned table, each read FROM ONLY, and tells how many', async () => {
    const { counted: result, seen } = await counted([lostTable(0, tableOf('events'), [])], {
      ...partitioned,
      leaves: leavesFor(0, ['events_a', 'events_b'])
    });

    expect(seen.reads.slice(2).map(({ sql }) => sql)).toEqual([
      'SELECT count(*) AS table_rows FROM ONLY public.events_a',
      'SELECT count(*) AS table_rows FROM ONLY public.events_b'
    ]);
    expect(result.rows.get(0)).toEqual({
      counted: 'all',
      count: 20,
      changed: null,
      sequenceValue: null,
      tableRows: 20,
      values: null,
      nameInTarget: null,
      query: 'SELECT * FROM public.events LIMIT 100;',
      notCounted: null
    });
    expect(result.partitions).toEqual(new Map([[0, 2]]));
  });

  test('sums the rows that hold a value in the dropped column of a partitioned table, over each partition', async () => {
    const { counted: result } = await counted([lostValues(0, tableOf('events'), 'kind', [])], {
      ...partitioned,
      leaves: leavesFor(0, ['events_a', 'events_b', 'events_c'])
    });

    expect(result.rows.get(0)).toMatchObject({
      counted: 'value',
      count: 3,
      tableRows: 30,
      query: 'SELECT * FROM public.events WHERE kind IS DISTINCT FROM NULL LIMIT 100;'
    });
    expect(result.partitions).toEqual(new Map([[0, 3]]));
  });

  test('asks the leaves with the partitions the change detaches, and gives no query when it detaches one', async () => {
    const { counted: result, seen } = await counted(
      [lostTable(0, tableOf('events'), [tableOf('events_old')])],
      { ...partitioned, leaves: leavesFor(0, ['events_a']) }
    );

    expect(seen.reads[1]?.sql).toContain("(0, E'public', E'events_old')");
    expect(result.rows.get(0)).toMatchObject({ count: 10, query: null });
    expect(result.partitions).toEqual(new Map([[0, 1]]));
  });

  test('asks the leaves of a dropped table with a partition whose detach is pending, never those of a dropped column', async () => {
    const { seen } = await counted(
      [lostTable(0, tableOf('events'), []), lostValues(1, tableOf('events'), 'kind', [])],
      { ...partitioned, leaves: leavesFor(0, ['events_a']) }
    );

    expect(seen.reads[1]?.sql).toContain("(0, E'public', E'events', true)");
    expect(seen.reads[1]?.sql).toContain("(1, E'public', E'events', false)");
    expect(seen.reads[1]?.sql).toContain("VALUES (1, E'kind')");
  });

  test('gives no query for a sum that holds a partition whose detach is pending, which a query through the table leaves out', async () => {
    const { counted: result } = await counted([lostTable(0, tableOf('events'), [])], {
      ...partitioned,
      leaves: () => ({
        rows: [leafRow(0, 'events_a'), leafRow(0, 'events_p', { detach_pending: true })]
      })
    });

    expect(result.rows.get(0)).toMatchObject({ count: 20, tableRows: 20, query: null });
    expect(result.partitions).toEqual(new Map([[0, 2]]));
  });

  test('gives no query for a partitioned table with a foreign partition, which is never read', async () => {
    const { counted: result, seen } = await counted([lostTable(0, tableOf('events'), [])], {
      rights: rightsWith({}, FOREIGN_PARTITION),
      leaves: leavesFor(0, ['events_a'])
    });

    expect(scanned(seen)).toEqual(['events_a']);
    expect(result.rows.get(0)).toMatchObject({ count: 10, query: null });
  });

  test('counts none of none, reading no table, when a partitioned table has no local partition', async () => {
    const { counted: result, seen } = await counted(
      [lostValues(0, tableOf('events'), 'kind', [])],
      partitioned
    );

    expect(result.rows.get(0)).toMatchObject({ count: 0, tableRows: 0, query: null });
    expect(result.partitions.size).toBe(0);
    expect(scanned(seen)).toEqual([]);
  });

  test('says partition_not_compared, with words that name the partition and the table, when one is in a schema the gate does not compare', async () => {
    const { counted: result, seen } = await counted([lostTable(0, tableOf('events'), [])], {
      ...partitioned,
      compared: ['public.events', 'public.events_a'],
      leaves: () => ({
        rows: [leafRow(0, 'events_a'), leafRow(0, 'events_2019', { leaf_namespace: 'archive' })]
      })
    });

    expect(reasons(result)).toEqual([[0, 'partition_not_compared']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'archive.events_2019 is a partition of public.events in a schema the gate does not compare'
    );
    expect(result.leafNames.size).toBe(0);
    expect(result.partitions.size).toBe(0);
    expect(scanned(seen)).toEqual([]);
  });

  test('names the table as the target has it, never as the change renames it, in the words of partition_not_compared', async () => {
    const { counted: result } = await counted(
      [
        {
          ...lostValues(0, tableOf('old_events'), 'kind', []),
          nameInTarget: 'public.old_events.kind'
        }
      ],
      {
        ...partitioned,
        compared: ['public.old_events'],
        leaves: () => ({ rows: [leafRow(0, 'events_2019', { leaf_namespace: 'archive' })] })
      }
    );

    expect(plain(result.problems.get(0) ?? [])).toBe(
      'archive.events_2019 is a partition of public.old_events in a schema the gate does not compare'
    );
  });

  test('says the reason of the first partition not counted, naming it, and reads no more of it', async () => {
    const { counted: result, seen } = await counted([lostTable(0, tableOf('events'), [])], {
      ...partitioned,
      leaves: () => ({
        rows: [leafRow(0, 'events_a'), leafRow(0, 'events_b', { can_read: false })]
      })
    });

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
    expect(result.leafNames).toEqual(new Map([[0, 'public.events_b']]));
    expect(scanned(seen)).toEqual([]);
  });

  test('names the partition whose scan could not take its lock, and counts nothing of the table', async () => {
    const { counted: result } = await counted([lostTable(0, tableOf('events'), [])], {
      ...partitioned,
      leaves: leavesFor(0, ['events_a', 'events_b']),
      scan: exceptAt('events_b', { problem: { what: ['lock timeout'] }, code: '55P03' })
    });

    expect(reasons(result)).toEqual([[0, 'locked']]);
    expect(result.leafNames).toEqual(new Map([[0, 'public.events_b']]));
  });

  test('reads a partition once when it has a finding of its own, which shares the read', async () => {
    const { counted: result, seen } = await counted(
      [lostTable(0, tableOf('events'), []), lostTable(1, tableOf('events_a'), [])],
      {
        rights: rightsWith({ 0: { relkind: 'p' } }),
        leaves: leavesFor(0, ['events_a', 'events_b'])
      }
    );

    expect(scanned(seen)).toEqual(['events_a', 'events_b']);
    expect(seen.reads.slice(2).map(({ sql }) => sql)).toEqual([
      'SELECT count(*) AS table_rows FROM ONLY public.events_a',
      'SELECT count(*) AS table_rows FROM ONLY public.events_b'
    ]);
    expect(result.rows.get(1)).toMatchObject({
      count: 10,
      query: 'SELECT * FROM ONLY public.events_a LIMIT 100;'
    });
    expect(result.rows.get(0)).toMatchObject({ count: 20 });
  });

  test('reads a partition’s column count with its parent’s in one scan of the partition', async () => {
    const { counted: result, seen } = await counted(
      [
        lostValues(0, tableOf('events'), 'kind', []),
        lostValues(1, tableOf('events_a'), 'kind', [])
      ],
      {
        rights: rightsWith({ 0: { relkind: 'p' } }),
        leaves: leavesFor(0, ['events_a'])
      }
    );

    expect(seen.reads.slice(2).map(({ sql }) => sql)).toEqual([
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE kind IS DISTINCT FROM NULL) AS q0, count(*) FILTER (WHERE kind IS DISTINCT FROM NULL) AS q1 FROM ONLY public.events_a'
    ]);
    expect(reasons(result)).toEqual([
      [0, null],
      [1, null]
    ]);
  });
});

describe('scansOf, the checks (as of 2026-12-12)', () => {
  test('makes one scan for each check, apart from the table’s, and shares the scan of a check asked twice', () => {
    const price = checkedAs(checking(1, tableOf('orders'), 'price > 0'));
    const again = checkedAs(checking(2, tableOf('orders'), 'price > 0'));
    const other = checkedAs(checking(3, tableOf('orders'), 'qty > 0'));

    const scans = scansOf([
      { question: nulls(0, tableOf('orders'), 'a'), tuples: 10 },
      { question: price, tuples: 10 },
      { question: again, tuples: 10 },
      { question: other, tuples: 10 }
    ]);

    expect(scans.map((scan) => [scan.kind, findingsOf(scan)])).toEqual([
      ['table', [0]],
      ['check', [1, 2]],
      ['check', [3]]
    ]);
  });

  test('keeps apart two checks of one print on one table that read it under different names', () => {
    const parent = checkedAs(checking(0, tableOf('events'), 'kind > 0', { alias: 'events' }));
    const partition = checkedAs(
      checking(1, tableOf('events'), 'kind > 0', { alias: 'events_2026' })
    );

    const scans = scansOf([
      { question: parent, tuples: 10 },
      { question: partition, tuples: 10 }
    ]);

    expect(scans.map((scan) => findingsOf(scan))).toEqual([[0], [1]]);
  });

  test('keeps apart the scans of a check read through the table and read FROM ONLY it', () => {
    const through = checkedAs(checking(0, tableOf('orders'), 'price > 0'), 'through');
    const only = checkedAs(checking(1, tableOf('orders'), 'price > 0'), 'only');

    const scans = scansOf([
      { question: through, tuples: 10 },
      { question: only, tuples: 10 }
    ]);

    expect(scans.map((scan) => findingsOf(scan))).toEqual([[0], [1]]);
  });
});

describe('countRows, the rows a check would refuse (as of 2026-12-12)', () => {
  test('reads the rights, then one scan of the check, through the table', async () => {
    const { counted: result, seen } = await counted([
      checking(0, tableOf('products'), 'price > 0', { reads: ['price'] })
    ]);

    expect(seen.reads.map(({ sql }) => sql.split('\n')[0])).toEqual([
      'WITH asked (finding, place, namespace, name, column_name) AS (',
      expect.stringContaining('SELECT count(*) AS table_rows')
    ]);
    expect(seen.reads[1]?.sql).toContain(
      'FILTER (WHERE (price > 0) IS FALSE) AS count FROM public.products AS products'
    );
    expect(result.rows.get(0)).toEqual({
      counted: 'failing_check',
      count: 2,
      changed: null,
      sequenceValue: null,
      tableRows: 10,
      values: null,
      nameInTarget: null,
      query:
        'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM public.products AS products WHERE (price > 0) IS FALSE LIMIT 100;\nCOMMIT;',
      notCounted: null
    });
  });

  test('asks the rights of each column the check reads, one row each', async () => {
    const { seen } = await counted([
      checking(4, tableOf('products'), 'a > b', { reads: ['a', 'b'] })
    ]);

    expect(seen.reads[0]?.sql).toContain(
      "(4, 0, E'public', E'products', E'a'), (4, 1, E'public', E'products', E'b')"
    );
  });

  test('reads a NO INHERIT check FROM ONLY the table, and copies a query that does too', async () => {
    const { counted: result, seen } = await counted([
      checking(0, tableOf('products'), 'price > 0', { noInherit: true })
    ]);

    expect(seen.reads[1]?.sql).toEndWith('FROM ONLY public.products AS products');
    expect(result.rows.get(0)?.query).toContain('FROM ONLY public.products AS products');
  });

  test('reads a table renamed by its earlier name, under the head’s name', async () => {
    const { seen } = await counted([
      checking(0, tableOf('old_products'), 'price > 0', { alias: 'products' })
    ]);

    expect(seen.reads[1]?.sql).toEndWith('FROM public.old_products AS products');
  });

  test('sums the leaves of a table with a foreign partition, each FROM ONLY, under the parent’s name', async () => {
    const { counted: result, seen } = await counted(
      [checking(0, tableOf('events'), 'kind <> 2', { reads: ['kind'] })],
      {
        rights: rightsWith({ 0: FOREIGN_PARTITION }),
        leaves: leavesFor(0, ['events_a', 'events_b'])
      }
    );

    expect(seen.reads.slice(2).map(({ sql }) => sql.split('\n').at(-1))).toEqual([
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE (kind <> 2) IS FALSE) AS count FROM ONLY public.events_a AS events',
      'SELECT count(*) AS table_rows, count(*) FILTER (WHERE (kind <> 2) IS FALSE) AS count FROM ONLY public.events_b AS events'
    ]);
    expect(result.rows.get(0)).toMatchObject({
      count: 4,
      tableRows: 20,
      query: null,
      notCounted: null
    });
    expect(result.partitions).toEqual(new Map([[0, 2]]));
    expect(result.tables.size).toBe(0);
  });

  test('says how many tables a check on a plain table with a foreign child was summed over, its own among them', async () => {
    const { counted: result } = await counted(
      [checking(0, tableOf('events'), 'kind <> 2', { reads: ['kind'] })],
      {
        rights: rightsWith({ 0: FOREIGN_CHILD }),
        leaves: leavesFor(0, ['events', 'events_a', 'events_b'])
      }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 6, tableRows: 30, notCounted: null });
    expect(result.tables).toEqual(new Map([[0, 3]]));
    expect(result.partitions.size).toBe(0);
  });

  test('says no number of tables for a check on a table with no local table at all', async () => {
    const { counted: result } = await counted(
      [checking(0, tableOf('events'), 'kind <> 2', { reads: ['kind'] })],
      { rights: rightsWith({ 0: FOREIGN_PARTITION }) }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 0, tableRows: 0, notCounted: null });
    expect(result.partitions.size).toBe(0);
    expect(result.tables.size).toBe(0);
  });

  test('reads a check on a partitioned table with no foreign partition through the table, with no leaves to ask for', async () => {
    const { counted: result, seen } = await counted(
      [checking(0, tableOf('events'), 'kind <> 2', { reads: ['kind'] })],
      { rights: rightsWith({}, { relkind: 'p', foreign_below: false }) }
    );

    expect(seen.reads).toHaveLength(2);
    expect(seen.reads[1]?.sql).toEndWith('FROM public.events AS events');
    expect(result.rows.get(0)).toMatchObject({ count: 2, tableRows: 10, notCounted: null });
    expect(result.rows.get(0)?.query).toContain('FROM public.events AS events');
    expect(result.partitions.size).toBe(0);
  });

  test('still reads a NO INHERIT check of a table with a foreign partition FROM ONLY the table', async () => {
    const { counted: result, seen } = await counted(
      [checking(0, tableOf('events'), 'kind <> 2', { noInherit: true })],
      { rights: rightsWith({ 0: FOREIGN_CHILD }) }
    );

    expect(seen.reads).toHaveLength(2);
    expect(seen.reads[1]?.sql).toEndWith('FROM ONLY public.events AS events');
    expect(result.rows.get(0)).toMatchObject({ count: 2, notCounted: null });
  });

  test('asks the target what the check refers to, and counts it only where the target has it the same', async () => {
    const reference: PrintedReference = {
      catalog: 'function',
      schema: 'public',
      name: 'positive',
      signature: 'public.positive(integer)',
      candidates: ['public.positive(integer)']
    };

    const { counted: result, seen } = await counted(
      [checking(0, tableOf('products'), 'public.positive(price)', { references: [reference] })],
      {
        same: () => ({
          rows: [
            {
              kind: 'reference',
              finding: 0,
              place: 0,
              object_found: true,
              same_candidates: true,
              is_volatile: false,
              class_found: null,
              input_type: null,
              same_equality: null,
              collation_found: null,
              collation: null
            }
          ]
        })
      }
    );

    // The rights, then what the print refers to (asked of the target by name), then the scan
    expect(seen.reads).toHaveLength(3);
    expect(seen.reads[1]?.sql).toContain("E'positive'");
    expect(seen.reads[2]?.sql).toContain('public.positive(price)');
    expect(result.rows.get(0)).toMatchObject({ count: 2, notCounted: null });
  });

  test('asks the target nothing for a check whose print refers to nothing', async () => {
    const { seen } = await counted([checking(0, tableOf('products'), 'price > 0')]);

    expect(seen.reads).toHaveLength(2);
  });

  test('says not_same, with the target’s words, for a function the target lacks, and scans nothing', async () => {
    const reference: PrintedReference = {
      catalog: 'function',
      schema: 'public',
      name: 'positive',
      signature: 'public.positive(integer)',
      candidates: ['public.positive(integer)']
    };

    const { counted: result, seen } = await counted(
      [checking(0, tableOf('products'), 'public.positive(price)', { references: [reference] })],
      {
        same: () => ({
          rows: [
            {
              kind: 'reference',
              finding: 0,
              place: 0,
              object_found: false,
              same_candidates: false,
              is_volatile: false,
              class_found: null,
              input_type: null,
              same_equality: null,
              collation_found: null,
              collation: null
            }
          ]
        })
      }
    );

    expect(reasons(result)).toEqual([[0, 'not_same']]);
    expect(plain(result.problems.get(0) ?? [])).toBe('production has no public.positive(integer)');
    expect(seen.reads).toHaveLength(2);
  });

  test('says not_same, with the words given, for a check not asked, and connects for none', async () => {
    const problem = ['the check of price_check could not be read'];
    const { counted: result, seen } = await counted([
      checking(0, tableOf('products'), '', { unasked: { reason: 'not_same', problem } })
    ]);

    expect(reasons(result)).toEqual([[0, 'not_same']]);
    expect(plain(result.problems.get(0) ?? [])).toBe('the check of price_check could not be read');
    expect(seen.opens).toEqual([]);
  });

  test('says the check fails on a row, by the server’s code alone, never its words', async () => {
    const { counted: result } = await counted(
      [checking(0, tableOf('products'), '1 / qty > 0', { reads: ['qty'] })],
      {
        checks: () => ({
          problem: { what: ['division by zero'], code: '22012' },
          code: '22012'
        })
      }
    );

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'the check fails on a row (22012, division by zero): the migration fails on it too'
    );
  });

  test('says a role that may not run a function the check calls was refused, naming the check', async () => {
    const { counted: result } = await counted(
      [checking(0, tableOf('products'), 'price > 0', { reads: ['price'] })],
      {
        checks: () => ({
          problem: { what: ['permission denied for function positive'], code: '42501' },
          code: '42501'
        })
      }
    );

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the gate's role may not run a function the check uses or read a column it reads"
    );
  });

  test('says a role that may not read the column was refused, and reads no scan', async () => {
    const { counted: result, seen } = await counted(
      [checking(0, tableOf('products'), 'price > 0', { reads: ['price'] })],
      { rights: () => ({ rows: [rightsRow(0, { can_read: false })] }) }
    );

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
    expect(seen.reads).toHaveLength(1);
  });
});

// The answer to the rights query with the columns a test gives each place, by the finding and its
// place (every right and a plain table for any other place)
function rightsAtPlaces(
  byPlace: Record<string, Record<string, unknown>>
): (sql: string) => WatchedRead {
  return (sql) => {
    const places = [...sql.matchAll(/\((\d+), (\d+), E'[^']*', E'/g)].map(([, finding, place]) => [
      Number(finding),
      Number(place)
    ]);
    return {
      rows: places.map(([finding, place]) =>
        rightsRow(finding ?? 0, byPlace[`${finding}:${place}`] ?? {})
      )
    };
  };
}

describe('scansOf, a foreign key (as of 2026-12-12)', () => {
  test('makes a scan for each key, never shared with another question of the table', () => {
    const key = pointedAs(pointing(1, tableOf('orders'), ['customer_id'], tableOf('customers')));
    const again = pointedAs(pointing(2, tableOf('orders'), ['customer_id'], tableOf('customers')));

    const scans = scansOf([
      { question: nulls(0, tableOf('orders'), 'a'), tuples: 10 },
      { question: key, tuples: 10 },
      { question: again, tuples: 10 }
    ]);

    expect(scans.map((scan) => [scan.kind, findingsOf(scan)])).toEqual([
      ['table', [0]],
      ['orphan', [1]],
      ['orphan', [2]]
    ]);
  });
});

describe('countRows, the rows a foreign key would refuse (as of 2026-12-12)', () => {
  const key = () => pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'));

  test('reads the rights of both tables, then one scan of the key, each table FROM ONLY', async () => {
    const { counted: result, seen } = await counted([key()]);

    expect(seen.reads[0]?.sql).toContain(
      "VALUES (0, 0, E'public', E'orders', E'customer_id'), (0, 1, E'public', E'customers', E'id')"
    );
    expect(seen.reads[1]?.sql).toContain(
      'NOT EXISTS (SELECT 1 FROM ONLY public.customers AS r WHERE r.id::bigint OPERATOR(pg_catalog.=) f.customer_id::bigint)) AS count FROM ONLY public.orders AS f'
    );
    expect(result.rows.get(0)).toEqual({
      counted: 'orphan',
      count: 2,
      changed: null,
      sequenceValue: null,
      tableRows: 10,
      values: null,
      nameInTarget: null,
      query: expect.stringContaining('SELECT f.* FROM ONLY public.orders AS f WHERE'),
      notCounted: null
    });
  });

  test('says the table the key points at, and that the target has it', async () => {
    const { counted: result } = await counted([key()]);

    expect(result.referenced).toEqual(new Map([[0, { table: 'public.customers', added: false }]]));
  });

  test('says the table the change adds, and asks no right of it, reading no table of it', async () => {
    const added = pointing(0, tableOf('orders'), ['shop_id'], tableOf('shops'), {
      referenced: { added: true, table: tableOf('shops') }
    });

    const { counted: result, seen } = await counted([added]);

    expect(seen.reads[0]?.sql).not.toContain('shops');
    expect(seen.reads[1]?.sql).toEndWith(
      'FILTER (WHERE f.shop_id IS NOT NULL) AS count FROM ONLY public.orders AS f'
    );
    expect(result.referenced).toEqual(new Map([[0, { table: 'public.shops', added: true }]]));
    expect(result.rows.get(0)).toMatchObject({ counted: 'orphan', count: 2, tableRows: 10 });
  });

  test('reads a partitioned table through its partitions, on either side', async () => {
    const { seen } = await counted([key()], {
      rights: rightsAtPlaces({ '0:0': { relkind: 'p' }, '0:1': { relkind: 'p' } })
    });

    expect(seen.reads[1]?.sql).toContain('FROM public.customers AS r');
    expect(seen.reads[1]?.sql).toEndWith('FROM public.orders AS f');
  });

  test('compares under the referenced collation where it differs from the key’s', async () => {
    const { seen } = await counted([key()], {
      rights: rightsAtPlaces({
        '0:0': { collation: 'pg_catalog."default"' },
        '0:1': { collation: 'pg_catalog."C"' }
      })
    });

    expect(seen.reads[1]?.sql).toContain('f.customer_id::bigint COLLATE pg_catalog."C")');
  });

  test('writes no collation where the two columns share one', async () => {
    const { seen } = await counted([key()], {
      rights: rightsAtPlaces({
        '0:0': { collation: 'pg_catalog."C"' },
        '0:1': { collation: 'pg_catalog."C"' }
      })
    });

    expect(seen.reads[1]?.sql).not.toContain('COLLATE');
  });

  test('says no_read_right, naming the table the key points at, when the role may not read it', async () => {
    const { counted: result, seen } = await counted([key()], {
      rights: rightsAtPlaces({ '0:1': { can_read: false } })
    });

    expect(seen.reads).toHaveLength(1);
    expect(result.rows.get(0)).toMatchObject({ counted: 'orphan', notCounted: 'no_read_right' });
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the gate's role may not read public.customers"
    );
  });

  test('says row_security, naming the table the key points at, when row security hides rows of it', async () => {
    const { counted: result } = await counted([key()], {
      rights: rightsAtPlaces({ '0:1': { row_security: true } })
    });

    expect(result.rows.get(0)).toMatchObject({ notCounted: 'row_security' });
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'row security on public.customers shows the role only some rows'
    );
  });

  test('says the reason of the key’s own table without words, as every question’s', async () => {
    const { counted: result } = await counted([key()], {
      rights: rightsAtPlaces({ '0:0': { can_read: false } })
    });

    expect(result.rows.get(0)).toMatchObject({ notCounted: 'no_read_right' });
    expect(result.problems.get(0)).toBeUndefined();
  });

  test('says foreign_partition for a partitioned table with a foreign partition, which takes no key', async () => {
    const { counted: result, seen } = await counted([key()], {
      rights: rightsAtPlaces({ '0:0': FOREIGN_PARTITION })
    });

    expect(seen.reads).toHaveLength(1);
    expect(result.rows.get(0)).toMatchObject({
      counted: 'orphan',
      notCounted: 'foreign_partition'
    });
  });

  test('says not_same for a key the question could not ask, with its words', async () => {
    const refused = pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), {
      unasked: { reason: 'not_same', problem: say`the equality could not be named` }
    });

    const { counted: result, seen } = await counted([refused]);

    expect(seen.opens).toEqual([]);
    expect(result.rows.get(0)).toMatchObject({ counted: 'orphan', notCounted: 'not_same' });
    expect(plain(result.problems.get(0) ?? [])).toBe('the equality could not be named');
  });

  test('says failed for a scan the server refused, in the words of the key', async () => {
    const { counted: result } = await counted([key()], {
      keys: () => ({ problem: { what: ['invalid input syntax'] }, code: '22P02' })
    });

    expect(result.rows.get(0)).toMatchObject({ counted: 'orphan', notCounted: 'failed' });
  });

  test('says time_limit when the time is spent before the scan', async () => {
    const { counted: result } = await counted([key()], { takes: { rights: 70_000 } });

    expect(result.rows.get(0)).toMatchObject({ counted: 'orphan', notCounted: 'time_limit' });
  });

  test('reads the referenced table by its own kind: a plain table that points at a partitioned one', async () => {
    const { seen } = await counted([key()], {
      rights: rightsAtPlaces({ '0:0': { relkind: 'r' }, '0:1': { relkind: 'p' } })
    });

    // Never the key's table's kind on both sides: the referenced one is read through its table
    expect(seen.reads[1]?.sql).toContain('FROM public.customers AS r');
    expect(seen.reads[1]?.sql).toEndWith('FROM ONLY public.orders AS f');
  });

  test('reads the referenced table by its own kind: a partitioned table that points at a plain one', async () => {
    const { seen } = await counted([key()], {
      rights: rightsAtPlaces({ '0:0': { relkind: 'p' }, '0:1': { relkind: 'r' } })
    });

    expect(seen.reads[1]?.sql).toContain('FROM ONLY public.customers AS r');
    expect(seen.reads[1]?.sql).toEndWith('FROM public.orders AS f');
  });

  test('counts a plain table with a foreign child FROM ONLY the table, which no foreign child is under', async () => {
    const { counted: result, seen } = await counted([key()], {
      rights: rightsAtPlaces({ '0:0': FOREIGN_CHILD })
    });

    expect(seen.reads).toHaveLength(2);
    expect(seen.reads[1]?.sql).toEndWith('FROM ONLY public.orders AS f');
    expect(result.rows.get(0)).toMatchObject({ count: 2, notCounted: null });
  });

  test('asks the target for the key’s equality operators, and counts when it has them as the replay named them', async () => {
    const operator: PrintedReference = {
      catalog: 'operator',
      schema: 'ext',
      name: '=',
      signature: 'ext.=(ext.citext,ext.citext)',
      candidates: ['ext.=(ext.citext,ext.citext)']
    };
    const found = {
      kind: 'reference',
      finding: 0,
      place: 0,
      object_found: true,
      same_candidates: true,
      is_volatile: false,
      class_found: null,
      input_type: null,
      same_equality: null,
      collation_found: null,
      collation: null
    };

    const { counted: result, seen } = await counted(
      [
        pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), {
          references: [operator]
        })
      ],
      { same: () => ({ rows: [found] }) }
    );

    // The rights, then the operators asked of the target by their schema and name, then the scan
    expect(seen.reads).toHaveLength(3);
    expect(seen.reads[1]?.sql).toContain("E'ext', E'=', E'ext.=(ext.citext,ext.citext)'");
    expect(result.rows.get(0)).toMatchObject({ count: 2, notCounted: null });
  });

  test('says not_same, with the target’s words, for an equality operator the target lacks, and scans nothing', async () => {
    const operator: PrintedReference = {
      catalog: 'operator',
      schema: 'ext',
      name: '=',
      signature: 'ext.=(ext.citext,ext.citext)',
      candidates: ['ext.=(ext.citext,ext.citext)']
    };
    const lacking = {
      kind: 'reference',
      finding: 0,
      place: 0,
      object_found: false,
      same_candidates: false,
      is_volatile: false,
      class_found: null,
      input_type: null,
      same_equality: null,
      collation_found: null,
      collation: null
    };

    const { counted: result, seen } = await counted(
      [
        pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), {
          references: [operator]
        })
      ],
      { same: () => ({ rows: [lacking] }) }
    );

    expect(seen.reads).toHaveLength(2);
    expect(reasons(result)).toEqual([[0, 'not_same']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'production has no ext.=(ext.citext,ext.citext)'
    );
  });

  test('makes a scan of its own for each of two keys of one table, each with its own count', async () => {
    const orders = (finding: number, column: string) =>
      pointing(finding, tableOf('orders'), [column], tableOf('customers'));

    const { counted: result, seen } = await counted(
      [orders(0, 'customer_id'), orders(1, 'shop_id')],
      { keys: threeForCustomer }
    );

    expect(seen.reads).toHaveLength(3);
    expect([result.rows.get(0)?.count, result.rows.get(1)?.count]).toEqual([3, 1]);
  });

  test('says failed for a scan whose row holds no number, in the words of any count', async () => {
    const { counted: result } = await counted([key()], {
      keys: () => ({ rows: [{ table_rows: '10', count: 'many' }] })
    });

    expect(result.rows.get(0)).toMatchObject({
      counted: 'orphan',
      count: null,
      notCounted: 'failed'
    });
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the server's answer was not a count the record can hold"
    );
  });

  test('says not_same for a key column of a table the gate does not compare that has another type on the target', async () => {
    const users = pointing(0, tableOf('orders'), ['user_id'], tableOf('users', 'auth'), {
      referenced: {
        added: false,
        table: tableOf('users', 'auth'),
        compared: false,
        equalities: [equalityOf('id', { referencedType: 'uuid', referencingType: 'uuid' })]
      }
    });

    const { counted: result, seen } = await counted([users], {
      rights: rightsAtPlaces({ '0:1': { column_type: 'text', type_same: false } })
    });

    expect(seen.reads).toHaveLength(1);
    expect(reasons(result)).toEqual([[0, 'not_same']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'auth.users.id is text on production, uuid in the replay'
    );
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
      'changed',
      'count',
      'counted',
      'nameInTarget',
      'notCounted',
      'query',
      'sequenceValue',
      'tableRows',
      'values'
    ]);
  });
});

// The scan of a table that answers a question of a narrower type: the rows that fail, and, where
// the scan asks for them, the rows it changes, each as the server gives a count, as text
function scanGiving(failing: string, changed?: string): NonNullable<Script['scan']> {
  return (_table, sql) => {
    const extra = sql.includes('_changed') ? { q0_changed: changed } : {};
    return { rows: [{ table_rows: '10', q0: failing, ...extra }] };
  };
}

// A numeric made a whole number, which rounds
const ROUNDED = {
  kind: 'range',
  type: 'smallint',
  min: '-32768',
  max: '32767',
  rounds: true
} as const;

// A text made an integer, which only fails
const TEXT_TO_INTEGER = { kind: 'text', type: 'integer' } as const;

// A text made one of at most 5 characters
const NARROWER_LENGTH = { kind: 'length', limit: 5 } as const;

describe('countRows, a narrower type (as of 2026-12-20)', () => {
  test('counts the rows that fail and those it changes in the table’s one scan', async () => {
    const { counted: result, seen } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED)],
      { scan: scanGiving('2', '3') }
    );

    expect(result.rows.get(0)).toMatchObject({
      counted: 'not_fitting',
      count: 2,
      changed: 3,
      tableRows: 10,
      notCounted: null
    });
    expect(scanned(seen)).toEqual(['orders']);
    expect(seen.reads.at(-1)?.sql).toStartWith('SELECT count(*)');
  });

  test('gives the query of the rows that fail when some do, in a read-only transaction', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED)],
      { scan: scanGiving('2', '3') }
    );

    expect(result.rows.get(0)?.query).toBe(
      'BEGIN READ ONLY;\nSET LOCAL search_path = pg_catalog, pg_temp;\nSET LOCAL standard_conforming_strings = on;\nSELECT * FROM public.orders WHERE round(amount) NOT BETWEEN -32768 AND 32767 LIMIT 100;\nCOMMIT;'
    );
  });

  test('gives the query of the rows it changes when none fails', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED)],
      { scan: scanGiving('0', '3') }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 0, changed: 3 });
    expect(result.rows.get(0)?.query).toContain(
      'WHERE (amount <> round(amount)) AND NOT (round(amount) NOT BETWEEN -32768 AND 32767) LIMIT 100;'
    );
  });

  test('gives no query when no row fails and none changes', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED)],
      { scan: scanGiving('0', '0') }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 0, changed: 0, query: null });
  });

  test('carries what the question holds that PostgreSQL tries again, for a count made, never in the record', async () => {
    const checkedAgain = {
      again: [{ name: 'orders_amount_key', table: null }],
      overflows: [{ name: { name: 'orders_amount_key', table: null }, type: 'integer' as const }]
    };

    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED, null, checkedAgain)],
      { scan: scanGiving('0', '3') }
    );

    expect(result.checkedAgain.get(0)).toEqual(checkedAgain);
    expect(JSON.stringify(result.rows.get(0))).not.toContain('orders_amount_key');
  });

  test('carries it for no count that was not made, and none for a question of another kind', async () => {
    const checkedAgain = { again: [{ name: 'orders_amount_key', table: null }], overflows: [] };

    const { counted: result } = await counted(
      [
        notFitting(0, tableOf('orders'), 'amount', ROUNDED, null, checkedAgain),
        nulls(1, tableOf('orders'), 'shipped')
      ],
      { rights: rightsWith({ 0: { can_read: false } }), scan: scanGiving('0', '3') }
    );

    expect(result.rows.get(0)).toMatchObject({ notCounted: 'no_read_right' });
    expect(result.checkedAgain.size).toBe(0);
  });

  test('says 0 rows changed, and asks for none, for a pair that changes no value', async () => {
    const { counted: result, seen } = await counted(
      [notFitting(0, tableOf('orders'), 'code', TEXT_TO_INTEGER)],
      { scan: scanGiving('4') }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 4, changed: 0, notCounted: null });
    expect(seen.reads.at(-1)?.sql).not.toContain('_changed');
  });

  test('says failed when the scan holds no number of changed rows that was asked for', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED)],
      { scan: scanGiving('2', undefined) }
    );

    expect(result.rows.get(0)).toMatchObject({ count: null, changed: null, notCounted: 'failed' });
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the server's answer was not a count the record can hold"
    );
  });

  test('says failed for a number of changed rows the record cannot hold exactly', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'amount', ROUNDED)],
      { scan: scanGiving('2', '9007199254740993') }
    );

    expect(result.rows.get(0)).toMatchObject({ notCounted: 'failed' });
  });

  test('shares the table’s scan with a question of NULLs, each with its own column', async () => {
    const { seen } = await counted(
      [
        nulls(1, tableOf('orders'), 'shipped_at'),
        notFitting(0, tableOf('orders'), 'amount', ROUNDED)
      ],
      { scan: scanGiving('2', '3') }
    );

    expect(scanned(seen)).toEqual(['orders']);
    expect(seen.reads.at(-1)?.sql).toContain('AS q1');
    expect(seen.reads.at(-1)?.sql).toContain('AS q0_changed');
  });

  test('walks the names back: the question carries the target’s, the record its full name', async () => {
    const { counted: result, seen } = await counted(
      [notFitting(0, tableOf('old_orders'), 'paid', ROUNDED, 'public.old_orders.paid')],
      { scan: scanGiving('1', '0') }
    );

    expect(result.rows.get(0)).toMatchObject({ nameInTarget: 'public.old_orders.paid' });
    expect(seen.reads.at(-1)?.sql).toContain('round(paid) NOT BETWEEN');
  });

  test('says no_safe_test for a text made an integer where the target lacks pg_input_is_valid, and scans nothing for it', async () => {
    const { counted: result, seen } = await counted(
      [
        notFitting(0, tableOf('orders'), 'code', TEXT_TO_INTEGER),
        nulls(1, tableOf('orders'), 'shipped_at')
      ],
      { rights: rightsWith({}, { has_input_check: false, server_major: 15 }) }
    );

    expect(reasons(result)).toEqual([
      [0, 'no_safe_test'],
      [1, null]
    ]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'PostgreSQL 15 cannot test whether text converts to integer'
    );
    expect(result.rows.get(0)).toMatchObject({
      counted: 'not_fitting',
      count: null,
      changed: null
    });
    expect(seen.reads.at(-1)?.sql).not.toContain('pg_input_is_valid');
    expect(seen.reads.at(-1)?.sql).toContain('AS q1');
  });

  test('counts a text made an integer where the target has pg_input_is_valid', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'code', TEXT_TO_INTEGER)],
      { rights: rightsWith({}, { has_input_check: true, server_major: 16 }), scan: scanGiving('4') }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 4, changed: 0, notCounted: null });
  });

  test('counts a narrowing of another kind where the target lacks the function', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'name', NARROWER_LENGTH)],
      {
        rights: rightsWith({}, { has_input_check: false, server_major: 15 }),
        scan: scanGiving('1', '2')
      }
    );

    expect(result.rows.get(0)).toMatchObject({ count: 1, changed: 2, notCounted: null });
  });

  test('says a right the role lacks before no_safe_test', async () => {
    const { counted: result } = await counted(
      [notFitting(0, tableOf('orders'), 'code', TEXT_TO_INTEGER)],
      { rights: rightsWith({}, { has_input_check: false, server_major: 15, can_read: false }) }
    );

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
  });

  test('says no_safe_test for a partitioned table too, with a foreign partition or none, and reads no leaf', async () => {
    const without = { has_input_check: false, server_major: 15 };
    const { counted: result, seen } = await counted(
      [
        notFitting(0, tableOf('fp'), 'code', TEXT_TO_INTEGER),
        notFitting(1, tableOf('p'), 'code', TEXT_TO_INTEGER)
      ],
      {
        rights: rightsWith({
          0: { ...FOREIGN_PARTITION, ...without },
          1: { relkind: 'p', ...without }
        }),
        leaves: leavesFor(0, ['fp1', 'fp2'])
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'no_safe_test'],
      [1, 'no_safe_test']
    ]);
    expect(scanned(seen)).toEqual([]);
  });

  test('sums both counts over the local leaves of a table with a foreign partition, with no query', async () => {
    const { counted: result, seen } = await counted(
      [notFitting(0, tableOf('fp'), 'amount', ROUNDED)],
      {
        rights: rightsWith({ 0: FOREIGN_PARTITION }),
        leaves: leavesFor(0, ['fp1', 'fp2']),
        scan: scanGiving('2', '3')
      }
    );

    expect(scanned(seen)).toEqual(['fp1', 'fp2']);
    expect(result.rows.get(0)).toMatchObject({
      count: 4,
      changed: 6,
      tableRows: 20,
      query: null,
      notCounted: null
    });
  });

  test('says 0 changed for a table all of whose partitions are foreign', async () => {
    const { counted: result } = await counted([notFitting(0, tableOf('fp'), 'amount', ROUNDED)], {
      rights: rightsWith({ 0: FOREIGN_PARTITION })
    });

    expect(result.rows.get(0)).toMatchObject({ count: 0, changed: 0, tableRows: 0 });
  });

  test('says failed when the sum of the changed rows of the leaves is not one the record can hold', async () => {
    const { counted: result } = await counted([notFitting(0, tableOf('fp'), 'amount', ROUNDED)], {
      rights: rightsWith({ 0: FOREIGN_PARTITION }),
      leaves: leavesFor(0, ['fp1', 'fp2']),
      scan: scanGiving('1', '9007199254740991')
    });

    expect(result.rows.get(0)).toMatchObject({ notCounted: 'failed' });
  });
});

// A bigint made an integer, and the range of integer the sequence of an identity column has to
// stay in for it
const BIGINT_TO_INTEGER = {
  kind: 'range',
  type: 'integer',
  min: '-2147483648',
  max: '2147483647',
  rounds: false
} as const;

// The range of integer, which the sequence of such a column has to stay in
const INTEGER_RANGE = { min: '-2147483648', max: '2147483647' };

// A question about the identity column `id` of `public.users` (or the given table), whose
// sequence is to be read
function identity(finding = 0, table = 'users', column = 'id'): RowQuestion {
  const checkedAgain = { again: [], overflows: [] };
  return notFitting(
    finding,
    tableOf(table),
    column,
    BIGINT_TO_INTEGER,
    null,
    checkedAgain,
    INTEGER_RANGE
  );
}

// The scan of a table in which no row fails any question, each as the server gives a count, as text
function noneFail(_table: string, sql: string): WatchedRead {
  const columns = [...sql.matchAll(/AS (q\d+)\b/g)].map(([, name]) => [name, '0']);
  return { rows: [{ table_rows: '10', ...Object.fromEntries(columns) }] };
}

// The answer to a read of a sequence's last value: the value, as the server gives a bigint, as text
function valueOf(value: string): NonNullable<Script['lastValue']> {
  return () => ({ rows: [{ last_value: value }] });
}

// The answer to a read of a sequence's last value, by the sequence's name
function valuesOf(values: Record<string, string>): NonNullable<Script['lastValue']> {
  return (sequence) => ({ rows: [{ last_value: values[sequence] }] });
}

// What each read of a run was: the rights query, the query of the sequences, a sequence's last
// value, or a scan of a table, in the order they were made
function kindsOf(seen: Seen): string[] {
  return seen.reads.map(({ sql }) => {
    if (sql.includes('has_sequence_privilege')) return 'sequences';
    if (sql.includes('AS last_value')) return 'last value';
    return /FROM (?:ONLY )?public\.\w+$/.test(sql) ? 'scan' : 'rights';
  });
}

describe('countRows, the sequence of an identity column (as of 2026-12-20)', () => {
  test('puts the last value of a sequence outside the type on the count, which stays the rows that fail', async () => {
    const { counted: result } = await counted([identity()], {
      lastValue: valueOf('3000000000'),
      scan: scanGiving('0')
    });

    expect(result.rows.get(0)).toMatchObject({
      counted: 'not_fitting',
      count: 0,
      changed: 0,
      sequenceValue: '3000000000',
      tableRows: 10,
      notCounted: null
    });
  });

  test('puts the value as text, as a bigint can pass what a number holds exactly', async () => {
    const { counted: result } = await counted([identity()], {
      lastValue: valueOf('9223372036854775807'),
      scan: scanGiving('2')
    });

    expect(result.rows.get(0)).toMatchObject({ count: 2, sequenceValue: '9223372036854775807' });
  });

  test('puts a value below the type too', async () => {
    const { counted: result } = await counted([identity()], {
      lastValue: valueOf('-2147483649'),
      scan: scanGiving('0')
    });

    expect(result.rows.get(0)).toMatchObject({ sequenceValue: '-2147483649' });
  });

  test.each([['2147483647'], ['-2147483648'], ['1']])(
    'puts nothing for a sequence at %s, which fits',
    async (value) => {
      const { counted: result } = await counted([identity()], {
        lastValue: valueOf(value),
        scan: scanGiving('0')
      });

      expect(result.rows.get(0)).toMatchObject({ count: 0, sequenceValue: null });
    }
  );

  test('reads the sequences after the rights and before the scans, a read of its own for each', async () => {
    const { seen } = await counted([identity(0), identity(1, 'orders', 'number')], {
      scan: noneFail
    });

    expect(kindsOf(seen)).toEqual([
      'rights',
      'sequences',
      'last value',
      'last value',
      'scan',
      'scan'
    ]);
    expect(seen.reads[2]?.sql).toBe(
      'SELECT last_value::pg_catalog.text AS last_value FROM public.users_id_seq'
    );
    expect(seen.reads[3]?.sql).toEndWith('FROM public.orders_number_seq');
  });

  test('reads each with the limits of the time left', async () => {
    const { seen } = await counted([identity()], {
      takes: { rights: 5_000 },
      scan: scanGiving('0')
    });

    expect(seen.reads[1]?.limits).toEqual(limitsOf(55_000));
    expect(seen.reads[2]?.limits).toEqual(limitsOf(55_000));
  });

  test('reads no sequence for a question that has none', async () => {
    const question = notFitting(0, tableOf('users'), 'id', BIGINT_TO_INTEGER);

    const { counted: result, seen } = await counted([question], { scan: scanGiving('0') });

    expect(kindsOf(seen)).toEqual(['rights', 'scan']);
    expect(result.rows.get(0)).toMatchObject({ sequenceValue: null });
  });

  test('says no_read_right, naming the sequence, and scans nothing for the question', async () => {
    const { counted: result, seen } = await counted([identity()], {
      sequences: () => ({
        rows: [
          {
            finding: 0,
            sequence_namespace: 'public',
            sequence_name: 'users_id_seq',
            can_read: false
          }
        ]
      })
    });

    expect(result.rows.get(0)).toMatchObject({
      count: null,
      sequenceValue: null,
      notCounted: 'no_read_right'
    });
    expect(plain(result.problems.get(0) ?? [])).toBe(
      "the gate's role may not read the sequence public.users_id_seq"
    );
    expect(kindsOf(seen)).toEqual(['rights', 'sequences']);
  });

  test('counts the other questions of the table when the sequence of one may not be read', async () => {
    const { counted: result, seen } = await counted(
      [identity(0), nulls(1, tableOf('users'), 'note')],
      {
        sequences: () => ({
          rows: [
            {
              finding: 0,
              sequence_namespace: 'public',
              sequence_name: 'users_id_seq',
              can_read: false
            }
          ]
        })
      }
    );

    expect(reasons(result)).toEqual([
      [0, 'no_read_right'],
      [1, null]
    ]);
    expect(kindsOf(seen)).toEqual(['rights', 'sequences', 'scan']);
    expect(seen.reads.at(-1)?.sql).toContain('AS q1');
    expect(seen.reads.at(-1)?.sql).not.toContain('AS q0');
  });

  test('says failed for a sequence the catalog does not find, scanning nothing for the question', async () => {
    const { counted: result, seen } = await counted([identity()], {
      sequences: () => ({ rows: [] })
    });

    expect(reasons(result)).toEqual([[0, 'failed']]);
    expect(plain(result.problems.get(0) ?? [])).toBe(
      'public.users.id has no identity sequence on the target'
    );
    expect(kindsOf(seen)).toEqual(['rights', 'sequences']);
  });

  test('says the reason of a read of the last value that gave no rows, scanning nothing for it', async () => {
    const { counted: result, seen } = await counted([identity()], {
      lastValue: () => ({ gaveWay: true })
    });

    expect(reasons(result)).toEqual([[0, 'gave_way']]);
    expect(kindsOf(seen)).toEqual(['rights', 'sequences', 'last value']);
  });

  test('says locked for a sequence another session holds a lock on', async () => {
    const { counted: result } = await counted([identity()], {
      lastValue: () => ({ problem: { what: ['canceling statement'] }, code: '55P03' })
    });

    expect(reasons(result)).toEqual([[0, 'locked']]);
  });

  test('reads no sequence of a question the role may not read the table of', async () => {
    const { counted: result, seen } = await counted([identity()], {
      rights: rightsWith({ 0: { can_read: false } })
    });

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
    expect(kindsOf(seen)).toEqual(['rights']);
  });

  test('says time_limit, reading nothing, when no time is left after the rights', async () => {
    const { counted: result, seen } = await counted([identity()], {
      takes: { rights: 60_000 }
    });

    expect(reasons(result)).toEqual([[0, 'time_limit']]);
    expect(kindsOf(seen)).toEqual(['rights']);
  });

  test('puts no value on a count that was not made', async () => {
    const { counted: result } = await counted([identity()], {
      lastValue: valueOf('3000000000'),
      scan: () => ({ problem: { what: ['canceling statement'] }, code: '55P03' })
    });

    expect(result.rows.get(0)).toMatchObject({ sequenceValue: null, notCounted: 'locked' });
  });

  test('puts the value on the sum over the local leaves of a table with a foreign partition', async () => {
    const { counted: result, seen } = await counted([identity(0, 'fp')], {
      rights: rightsWith({ 0: FOREIGN_PARTITION }),
      leaves: leavesFor(0, ['fp1', 'fp2']),
      lastValue: valueOf('3000000000'),
      scan: scanGiving('0')
    });

    expect(scanned(seen).filter((name) => !name.endsWith('_seq'))).toEqual(['fp1', 'fp2']);
    expect(result.rows.get(0)).toMatchObject({
      count: 0,
      tableRows: 20,
      sequenceValue: '3000000000',
      notCounted: null
    });
  });

  test('puts the value on the count of none of a table whose every partition is foreign', async () => {
    const { counted: result, seen } = await counted([identity(0, 'fp')], {
      rights: rightsWith({ 0: FOREIGN_PARTITION }),
      leaves: noLeaves,
      lastValue: valueOf('3000000000')
    });

    expect(scanned(seen).filter((name) => !name.endsWith('_seq'))).toEqual([]);
    expect(result.rows.get(0)).toMatchObject({
      count: 0,
      tableRows: 0,
      sequenceValue: '3000000000',
      notCounted: null
    });
  });

  test('says no_read_right for such a table when the role may not read its sequence', async () => {
    const row = { finding: 0, sequence_namespace: 'public', sequence_name: 'fp_id_seq' };

    const { counted: result } = await counted([identity(0, 'fp')], {
      rights: rightsWith({ 0: FOREIGN_PARTITION }),
      leaves: noLeaves,
      sequences: () => ({ rows: [{ ...row, can_read: false }] })
    });

    expect(reasons(result)).toEqual([[0, 'no_read_right']]);
  });

  test('reads the sequence of the table with a foreign partition itself, not of a leaf', async () => {
    const { seen } = await counted([identity(0, 'fp')], {
      rights: rightsWith({ 0: FOREIGN_PARTITION }),
      leaves: leavesFor(0, ['fp1']),
      scan: scanGiving('0')
    });

    expect(seen.reads.filter(({ sql }) => sql.includes('AS last_value'))).toHaveLength(1);
    expect(seen.reads.find(({ sql }) => sql.includes('AS last_value'))?.sql).toEndWith(
      'FROM public.fp_id_seq'
    );
  });

  test('gives each question its own value, one outside the type and one that fits', async () => {
    const { counted: result } = await counted([identity(0), identity(1, 'orders', 'number')], {
      lastValue: valuesOf({ users_id_seq: '3000000000', orders_number_seq: '5' }),
      scan: noneFail
    });

    expect(result.rows.get(0)).toMatchObject({ sequenceValue: '3000000000' });
    expect(result.rows.get(1)).toMatchObject({ sequenceValue: null });
  });

  test('puts none on a question that is no question about a narrower type', async () => {
    const { counted: result } = await counted([nulls(0, tableOf('orders'), 'a')]);

    expect(result.rows.get(0)).toMatchObject({ counted: 'null', sequenceValue: null });
  });
});
