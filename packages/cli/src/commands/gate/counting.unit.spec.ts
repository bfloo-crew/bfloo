// `countFindings`, the gate's counting step, against a count the spec controls: nothing asked and
// nothing connected for `--no-rows` and for findings no count settles, every question `drift` and
// nothing connected for a target that has drifted, and otherwise the count run with what the run
// has, shown as one line of the checklist that ends as done, or as failed when it gave no number

import { describe, expect, test } from 'bun:test';

import type { Settings } from '@bfloo/database/connection/settings';
import { plain } from '@bfloo/words';

import type { Change } from '../../diff/types.ts';
import { findingsOf } from '../../findings/rules.ts';
import { at, column, indexOf } from '../../review/review.fixtures.ts';
import { columnOf, snapshotOf, tableOf } from '../../review/sql.fixtures.ts';
import type { FindingRows } from '../../review/types.ts';
import type { countRows } from '../../rows/count.ts';
import { notCountedRows } from '../../rows/finding-rows.ts';
import { NO_TREES, treesOfIndexes } from '../../snapshot/stored.fixtures.ts';
import { recordedProgress } from '../../test/progress.fixtures.ts';
import { countFindings, type CountingInput } from './counting.ts';

// How the target is reached: nothing connects in these specs, which count with a count of their own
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

// The database the deployed commit's migrations make: `orders` with the column the change names
const DEPLOYED = snapshotOf([tableOf(1, 'orders', [columnOf('shipped_at')])]);

// Changes that make one finding a count settles: a column kept that gets NOT NULL
const NOT_NULL: Change[] = [
  {
    type: 'column-changed',
    table: at('orders'),
    column: { name: 'shipped_at' },
    fields: { notNull: { before: false, after: true } }
  }
];

// Changes that make a finding no count settles: a column dropped that the deployed commit's table
// does not have (as of 2026-12-12 a dropped column it has is counted)
const DROPPED: Change[] = [{ type: 'column-removed', table: at('orders'), column: column('note') }];

// What a count that gave one number says, and what one that gave none says
const COUNTED: FindingRows = {
  counted: 'null',
  count: 3,
  changed: null,
  sequenceValue: null,
  tableRows: 10,
  values: null,
  nameInTarget: null,
  query: 'SELECT * FROM public.orders WHERE shipped_at IS NOT DISTINCT FROM NULL LIMIT 100;',
  notCounted: null
};

// A count the spec controls, and what it was given
function counting(answer: Awaited<ReturnType<typeof countRows>>) {
  const given: Parameters<typeof countRows>[0][] = [];
  const count: typeof countRows = async (input) => {
    given.push(input);
    return answer;
  };
  return { count, given };
}

// What the step is given for changes, with the parts a spec changes
function inputFor(changes: Change[], parts: Partial<CountingInput> = {}): CountingInput {
  return {
    shown: undefined,
    environment: 'production',
    settings: SETTINGS,
    findings: findingsOf(changes),
    changes,
    deployed: DEPLOYED,
    head: DEPLOYED,
    drifted: false,
    noRows: false,
    limitSeconds: 60,
    ...parts
  };
}

describe('countFindings', () => {
  test('counts nothing and connects to nothing with --no-rows', async () => {
    const { count, given } = counting({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });

    const counted = await countFindings(inputFor(NOT_NULL, { noRows: true, count }));

    expect(counted).toEqual({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    expect(given).toEqual([]);
  });

  test('counts nothing, shows no line and connects to nothing when no finding is one a count settles', async () => {
    const { count, given } = counting({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    const counted = await countFindings(
      inputFor(DROPPED, { count, shown: progress.start({ checklist: true }) })
    );

    expect(counted).toEqual({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    expect(given).toEqual([]);
    expect(progress.events).toEqual(['start checklist']);
  });

  test('says drift for every question, and connects to nothing, when the target has drifted', async () => {
    const { count, given } = counting({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    const counted = await countFindings(
      inputFor(NOT_NULL, { drifted: true, count, shown: progress.start({ checklist: true }) })
    );

    expect(counted.rows).toEqual(
      new Map([
        [
          0,
          notCountedRows(
            {
              finding: 0,
              table: at('orders'),
              column: 'shipped_at',
              counted: 'null',
              nameInTarget: null
            },
            'drift'
          )
        ]
      ])
    );
    expect(counted.problems.size).toBe(0);
    expect(given).toEqual([]);
    expect(progress.events).toEqual(['start checklist']);
  });

  test('counts what the findings ask, on the target’s settings and inside the time limit given', async () => {
    const answer = {
      rows: new Map([[0, COUNTED]]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    };
    const { count, given } = counting(answer);

    const counted = await countFindings(inputFor(NOT_NULL, { count, limitSeconds: 90 }));

    expect(counted).toBe(answer);
    expect(given).toEqual([
      {
        settings: SETTINGS,
        environment: 'production',
        compared: expect.any(Function),
        limitSeconds: 90,
        questions: [
          {
            finding: 0,
            table: at('orders'),
            column: 'shipped_at',
            counted: 'null',
            nameInTarget: null
          }
        ]
      }
    ]);
  });

  test('shows the count as one line of the checklist, done when a number was counted', async () => {
    const { count } = counting({
      rows: new Map([[0, COUNTED]]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    await countFindings(inputFor(NOT_NULL, { count, shown: progress.start({ checklist: true }) }));

    expect(progress.events).toEqual([
      'start checklist',
      'task Counting rows in production…',
      'succeed Counted rows in production'
    ]);
  });

  test('names the environment on the line, as the config does', async () => {
    const { count } = counting({
      rows: new Map([[0, COUNTED]]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    await countFindings(
      inputFor(NOT_NULL, {
        count,
        environment: 'eu-west',
        shown: progress.start({ checklist: true })
      })
    );

    expect(progress.events).toContain('task Counting rows in eu-west…');
  });

  test('ends the line as done when some counts were made and others were not', async () => {
    const question = {
      finding: 0,
      table: at('orders'),
      column: 'shipped_at',
      counted: 'null' as const,
      nameInTarget: null
    };
    const { count } = counting({
      rows: new Map([
        [0, COUNTED],
        [1, notCountedRows(question, 'locked')]
      ]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    await countFindings(inputFor(NOT_NULL, { count, shown: progress.start({ checklist: true }) }));

    expect(progress.events.at(-1)).toBe('succeed Counted rows in production');
  });

  test('ends the line as failed when the count gave no number at all', async () => {
    const question = {
      finding: 0,
      table: at('orders'),
      column: 'shipped_at',
      counted: 'null' as const,
      nameInTarget: null
    };
    const { count } = counting({
      rows: new Map([[0, notCountedRows(question, 'no_watch')]]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    await countFindings(inputFor(NOT_NULL, { count, shown: progress.start({ checklist: true }) }));

    expect(progress.events).toEqual([
      'start checklist',
      'task Counting rows in production…',
      'fail Could not count rows in production'
    ]);
  });

  test('gives the words of the counts that failed, for the text', async () => {
    const answer = {
      rows: new Map([[0, COUNTED]]),
      problems: new Map([[3, ['permission denied for table orders']]]),
      leafNames: new Map([[3, 'public.fp1']]),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    };
    const { count } = counting(answer);

    const counted = await countFindings(inputFor(NOT_NULL, { count }));

    expect([...counted.problems].map(([finding, words]) => [finding, plain(words)])).toEqual([
      [3, 'permission denied for table orders']
    ]);
  });

  test('gives the leaf each count that was not made was owed to, for the text', async () => {
    const answer = {
      rows: new Map([[0, COUNTED]]),
      problems: new Map(),
      leafNames: new Map([[3, 'public.fp1']]),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    };
    const { count } = counting(answer);

    const counted = await countFindings(inputFor(NOT_NULL, { count }));

    expect(counted.leafNames).toEqual(new Map([[3, 'public.fp1']]));
  });

  test('gives how many partitions each sum was over, for the text', async () => {
    const answer = {
      rows: new Map([[0, COUNTED]]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map([[0, 2]]),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    };
    const { count } = counting(answer);

    const counted = await countFindings(inputFor(NOT_NULL, { count }));

    expect(counted.partitions).toEqual(new Map([[0, 2]]));
  });

  test('asks what a dropped column loses, and which tables the gate compares: the deployed commit’s', async () => {
    const dropped: Change[] = [
      { type: 'column-removed', table: at('orders'), column: column('shipped_at') }
    ];
    const { count, given } = counting({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });

    await countFindings(inputFor(dropped, { count }));

    const compared = given[0]?.compared;

    expect(given[0]?.questions).toMatchObject([
      { finding: 0, counted: 'value', column: 'shipped_at', detached: [] }
    ]);
    expect(compared?.(at('orders'))).toBe(true);
    expect(compared?.({ namespace: 'archive', name: 'orders' })).toBe(false);
    expect(compared?.(at('invoices'))).toBe(false);
  });

  test('asks the duplicates of a unique index the head holds, read from the head’s snapshot', async () => {
    const index = indexOf('orders_shipped_at_key', 'CREATE UNIQUE INDEX …', {
      unique: true,
      columns: [1]
    });
    const head = snapshotOf([
      tableOf(1, 'orders', [columnOf('shipped_at')], {
        indexes: [index],
        trees: { ...NO_TREES, indexes: treesOfIndexes([index]) }
      })
    ]);
    const changes: Change[] = [{ type: 'index-added', table: at('orders'), index }];
    const { count, given } = counting({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });

    await countFindings(inputFor(changes, { count, head }));

    expect(given[0]?.questions).toMatchObject([
      { finding: 0, counted: 'duplicate', key: 'orders_shipped_at_key' }
    ]);
  });

  test('shows no line when every question is a key that cannot be counted, which connects to nothing', async () => {
    // A unique index over a column kept and one the change adds: the question is known not to be
    // countable (an index over new columns only is a note, which asks nothing)
    const index = indexOf('orders_slug_key', 'CREATE UNIQUE INDEX …', {
      unique: true,
      columns: [1, 2]
    });
    const head = snapshotOf([
      tableOf(1, 'orders', [columnOf('shipped_at'), columnOf('slug', 'text')], {
        indexes: [index],
        trees: { ...NO_TREES, indexes: treesOfIndexes([index]) }
      })
    ]);
    const changes: Change[] = [
      { type: 'column-added', table: at('orders'), column: column('slug', 'text') },
      { type: 'index-added', table: at('orders'), index }
    ];
    const { count, given } = counting({
      rows: new Map(),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });
    const progress = recordedProgress();

    await countFindings(
      inputFor(changes, { count, head, shown: progress.start({ checklist: true }) })
    );

    expect(given[0]?.questions).toMatchObject([
      { counted: 'duplicate', unasked: { reason: 'new_column' } }
    ]);
    expect(progress.events).toEqual(['start checklist']);
  });

  test('counts without a checklist, as a run with --json has none', async () => {
    const { count, given } = counting({
      rows: new Map([[0, COUNTED]]),
      problems: new Map(),
      leafNames: new Map(),
      partitions: new Map(),
      tables: new Map(),
      referenced: new Map(),
      labels: new Map(),
      checkedAgain: new Map()
    });

    const counted = await countFindings(inputFor(NOT_NULL, { count, shown: undefined }));

    expect(given).toHaveLength(1);
    expect(counted.rows.get(0)).toEqual(COUNTED);
  });
});
