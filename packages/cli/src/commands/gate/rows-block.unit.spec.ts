// `rowsLines`: the block of a gate's text that tells what it counted of the target's rows, read as
// a person sees it: its heading, a line for each finding counted with each mark, the words of each
// count (NULLs, every row, a key's duplicates named by the key alone) and of each reason one is
// not made, the names the target has, the numbers with their
// thousands set apart, the environment's name, the texts in one column whatever the names' lengths,
// and no block when nothing was counted; and, as of 2026-12-12, the words of what a drop loses (a
// column, a column replaced, a table, the partitions a sum is over) and of a partition not compared,
// and of a foreign key, with the table it points at; and, as of 2026-12-18, of an enum label (the
// columns named with their own counts, three at most, partitions, no column, the two reasons it is
// not counted, the target's name for the type); and, as of 2026-12-20, of a narrower type (the rows
// that fail, those it rounds or cuts, each alone, none, the pair it names and the reasons), and the
// keys, checks, foreign keys and indexes PostgreSQL tries again after them, named one, two, three
// and more, and the `⚠` line of a check or index that computes in a narrower integer; and the
// sequence of an identity column outside the new type, above and below it, alone and beside rows
// that fail, one row and several, before the `⚠` line, and the sequence the role may not read

import { describe, expect, test } from 'bun:test';

import { asName, plain, say, type Words } from '@bfloo/words';

import type { Finding } from '../../findings/types.ts';
import { render } from '../../output/terminal.ts';
import {
  at,
  enumAt,
  found,
  foundConstraint,
  foundEnum,
  foundIndex,
  gateRecordWith
} from '../../review/review.fixtures.ts';
import type { FindingRows, NotCountedReason } from '../../review/types.ts';
import type { CheckedAgain, LabelCount, ObjectName } from '../../rows/types.ts';
import { rowsLines } from './rows-block.ts';

// What a count tells of the findings besides their `rows` when it names no problem, no leaf, no
// partitions, no tables and no table a foreign key points at
const NO_NOTES = {
  problems: new Map<number, Words>(),
  leafNames: new Map<number, string>(),
  partitions: new Map<number, number>(),
  tables: new Map<number, number>(),
  referenced: new Map<number, { table: string; added: boolean }>(),
  labels: new Map<number, LabelCount>(),
  checkedAgain: new Map<number, CheckedAgain>()
};

// Every reason a count of NULLs is not made, with the words that follow `not counted: ` for a
// finding of `orders.shipped_at` that the target calls `shipped` (so the column the role may not
// read is its full name there), and a finding the server's own sentence is given for; the reasons
// of a count of duplicates are `DUPLICATE_REASONS`
const REASONS: [NotCountedReason, string][] = [
  ['drift', 'production differs from the deployed commit'],
  ['time_limit', 'the time for counting ran out'],
  ['gave_way', 'another session needed the table'],
  ['locked', 'another session held a lock on the table'],
  ['replica_conflict', 'the replica cancelled the read to apply changes'],
  ['no_watch', 'no second connection could be opened to watch the counts, so nothing was counted'],
  ['failed', 'relation "public.orders" does not exist']
];

// The reasons only a count of duplicates gives, with the words the count gives for each and the
// words said when it gives none
const DUPLICATE_REASONS: [NotCountedReason, Words, string][] = [
  [
    'new_column',
    say`${asName('slug')} is new in this change`,
    'a column of the key is new in this change'
  ],
  [
    'renamed',
    say`${asName('region')} is renamed in this change, and the key's expression reads it by its new name`,
    "the key's expression or condition reads a column this change renames"
  ],
  [
    'not_same',
    say`production has no ${asName('public.ci')}`,
    'what the key uses is not the same in production'
  ],
  [
    'operator_class',
    say`${asName('code')} uses ${asName('public.ci_ops')}, whose equality the count cannot follow`,
    'the key uses an operator class whose equality the count cannot follow'
  ]
];

// A count of the rows that hold NULL, which found 12 of 48,310 unless the parts say otherwise
function nulls(parts: Partial<FindingRows> = {}): FindingRows {
  return {
    counted: 'null',
    count: 12,
    changed: null,
    sequenceValue: null,
    tableRows: 48_310,
    values: null,
    nameInTarget: null,
    query: null,
    notCounted: null,
    ...parts
  };
}

// A count of every row of a table, as a new column holds NULL in each
function every(count: number, parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ counted: 'all', count, tableRows: count, ...parts });
}

// A count that was not made: no number, and the reason
function not(notCounted: NotCountedReason, parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ count: null, tableRows: null, notCounted, ...parts });
}

// A finding of a NOT NULL added to a column, which the gate counts
function nullAdded(table: string, column: string, namespace = 'public'): Finding {
  return found('not-null-added', 'danger', column, { expression: null }, at(table, namespace));
}

// A count of the duplicates of a key: 3 values held by 7 of 48,310 rows unless the parts say
// otherwise
function shared(parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ counted: 'duplicate', count: 7, values: 3, ...parts });
}

// A finding of a unique index added to a table, which the gate counts the duplicates of
function uniqueAdded(index: string, table: string): Finding {
  return foundIndex('unique-index-added', 'warning', { definition: '…' }, index, at(table));
}

// A count of the rows that break a check: 7 of 9,120 unless the parts say otherwise
function broken(parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ counted: 'failing_check', count: 7, tableRows: 9120, ...parts });
}

// A finding of a check added to a table, which the gate counts the rows that break
function checkAdded(name: string, table: string): Finding {
  return foundConstraint('constraint-added', 'danger', { kind: 'check' }, name, at(table));
}

// A count of the rows whose foreign key matches no referenced row: 3 of 48,310 unless the parts say
// otherwise
function orphaned(parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ counted: 'orphan', count: 3, ...parts });
}

// A finding of a foreign key added to a table, which the gate counts the rows that match no
// referenced row of
function keyAdded(name: string, table: string): Finding {
  return foundConstraint('constraint-added', 'danger', { kind: 'foreign-key' }, name, at(table));
}

// A finding the gate does not count, which has no `rows`
function dropped(): Finding {
  return found('column-dropped', 'danger', 'email', { type: 'text', virtual: false });
}

// A count of the rows that hold a value in a column the change drops: 48,102 of 48,310 unless the
// parts say otherwise
function valued(parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ counted: 'value', count: 48_102, tableRows: 48_310, ...parts });
}

// A finding of a column dropped, or dropped and added again, which the gate counts the values of
function columnLost(
  code: 'column-dropped' | 'column-replaced',
  table: string,
  column: string
): Finding {
  return found(code, 'danger', column, { type: 'text', virtual: false }, at(table));
}

// A finding of a table dropped, which the gate counts every row of
function tableLost(table: string): Finding {
  return found('table-dropped', 'danger', null, {}, at(table));
}

// The block of a record whose findings and counts are given (a count by the finding's place), the
// sentences of the failed ones, and the environment; as the lines of a pipe
function blockOf(
  counts: { finding: Finding; rows?: FindingRows }[],
  options: {
    environment?: string;
    problems?: ReadonlyMap<number, Words>;
    partitions?: ReadonlyMap<number, number>;
    tables?: ReadonlyMap<number, number>;
    referenced?: ReadonlyMap<number, { table: string; added: boolean }>;
    checkedAgain?: ReadonlyMap<number, CheckedAgain>;
  } = {}
): string[] {
  const record = gateRecordWith({
    findings: counts.map(({ finding }) => finding),
    rows: new Map(counts.flatMap(({ rows }, place) => (rows === undefined ? [] : [[place, rows]]))),
    ...(options.environment === undefined ? {} : { environment: options.environment })
  });

  return render(
    rowsLines(record, {
      ...NO_NOTES,
      problems: options.problems ?? new Map(),
      partitions: options.partitions ?? new Map(),
      tables: options.tables ?? new Map(),
      referenced: options.referenced ?? new Map(),
      checkedAgain: options.checkedAgain ?? new Map()
    }),
    0
  )
    .split('\n')
    .slice(0, -1);
}

describe('rowsLines', () => {
  test('draws a line for each mark under the heading, the texts in one column', () => {
    const lines = blockOf([
      {
        finding: nullAdded('orders', 'shipped_at'),
        rows: nulls({ nameInTarget: 'public.orders.shipped' })
      },
      { finding: nullAdded('orders', 'paid_at'), rows: nulls({ count: 0 }) },
      { finding: nullAdded('appointments', 'room_id'), rows: every(3120) },
      { finding: nullAdded('appointments', 'room_id'), rows: every(0) },
      { finding: nullAdded('invoices', 'due_at'), rows: not('gave_way') }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.shipped_at (public.orders.shipped in production)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first',
      '  ✓ orders.paid_at                                            no row holds NULL (48,310 rows)',
      '  ✗ appointments.room_id                                      appointments has 3,120 rows: the migration fails unless it fills room_id itself',
      '  ✓ appointments.room_id                                      appointments has no rows: the column can be added',
      '  – invoices.due_at                                           not counted: another session needed the table'
    ]);
  });

  test.each(REASONS)('says why a count was not made: %s', (reason, words) => {
    const problems = new Map([[0, say`relation "public.orders" does not exist`]]);

    const lines = blockOf(
      [
        {
          finding: nullAdded('orders', 'shipped_at'),
          rows: not(reason, { nameInTarget: 'public.orders.shipped' })
        }
      ],
      { problems }
    );

    expect(lines).toEqual([
      'Rows in production',
      `  – orders.shipped_at (public.orders.shipped in production)   not counted: ${words}`
    ]);
  });

  test('says row_security in general words, or in the words given when a table is named', () => {
    const finding = nullAdded('orders', 'shipped_at');
    const rows = not('row_security');

    const general = blockOf([{ finding, rows }]);
    const named = blockOf([{ finding, rows }], {
      problems: new Map([
        [0, say`row security on ${asName('auth.users')} shows the role only some rows`]
      ])
    });

    expect(general[1]).toContain('not counted: row security shows the role only some rows');
    expect(named[1]).toContain(
      'not counted: row security on auth.users shows the role only some rows'
    );
  });

  test('names the column the role may not read for a no_read_right with no words of its own', () => {
    const lines = blockOf([
      {
        finding: nullAdded('orders', 'shipped_at'),
        rows: not('no_read_right', { nameInTarget: 'public.orders.shipped' })
      }
    ]);

    expect(lines[1]).toContain("not counted: the gate's role may not read public.orders.shipped");
  });

  test('says the right a scan lacked in its own words for a no_read_right that has them', () => {
    const problems = new Map([
      [0, say`the gate's role may not run a function the key uses or read a column it reads`]
    ]);

    const lines = blockOf(
      [{ finding: nullAdded('orders', 'shipped_at'), rows: not('no_read_right') }],
      { problems }
    );

    expect(lines[1]).toContain(
      "not counted: the gate's role may not run a function the key uses or read a column it reads"
    );
  });

  test('names a key by its index or constraint alone, and tells the values its rows share', () => {
    const lines = blockOf(
      [
        {
          finding: uniqueAdded('customers_email_key', 'customers'),
          rows: shared({ values: 1, count: 2 })
        },
        {
          finding: uniqueAdded('orders_number_key', 'orders'),
          rows: shared({ count: 0, values: 0 })
        },
        {
          finding: foundConstraint(
            'constraint-added',
            'warning',
            { kind: 'unique' },
            'invoices_number_key',
            at('invoices')
          ),
          rows: shared({ nameInTarget: 'public.bills' })
        },
        {
          finding: uniqueAdded('tags_slug_key', 'tags'),
          rows: not('new_column', { counted: 'duplicate' })
        }
      ],
      { problems: new Map([[3, say`${asName('slug')} is new in this change`]]) }
    );

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ customers_email_key                                1 value is held by 2 of 48,310 rows: the migration fails unless it changes them first',
      '  ✓ orders_number_key                                  no value is held by two rows (48,310 rows)',
      '  ✗ invoices_number_key (public.bills in production)   3 values are held by 7 of 48,310 rows: the migration fails unless it changes them first',
      '  – tags_slug_key                                      not counted: slug is new in this change'
    ]);
  });

  test('draws a count of a check: the rows that break it, or none, named by the check', () => {
    const lines = blockOf(
      [
        { finding: checkAdded('price_positive', 'products'), rows: broken() },
        { finding: checkAdded('price_positive', 'products'), rows: broken({ count: 1 }) },
        { finding: checkAdded('stock_check', 'products'), rows: broken({ count: 0 }) },
        {
          finding: checkAdded('total_check', 'orders'),
          rows: broken({ nameInTarget: 'public.bills' })
        },
        {
          finding: checkAdded('qty_check', 'items'),
          rows: not('not_same', { counted: 'failing_check' })
        }
      ],
      { problems: new Map([[4, say`production has no ${asName('public.parse')}`]]) }
    );

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ products.price_positive                           7 of 9,120 rows break the check: the migration fails unless they change first',
      '  ✗ products.price_positive                           1 of 9,120 rows breaks the check: the migration fails unless it changes first',
      '  ✓ products.stock_check                              no row breaks the check (9,120 rows)',
      '  ✗ orders.total_check (public.bills in production)   7 of 9,120 rows break the check: the migration fails unless they change first',
      '  – items.qty_check                                   not counted: production has no public.parse'
    ]);
  });

  test('says how many partitions or tables a check was summed over, after its rows', () => {
    const lines = blockOf(
      [
        {
          finding: checkAdded('amount_positive', 'events'),
          rows: broken({ count: 0, tableRows: 1_204_511 })
        },
        { finding: checkAdded('amount_small', 'events'), rows: broken({ tableRows: 1_204_511 }) },
        { finding: checkAdded('size_check', 'archive'), rows: broken({ count: 1 }) },
        { finding: checkAdded('lone_check', 'single'), rows: broken({ count: 1 }) },
        { finding: checkAdded('empty_check', 'empty'), rows: broken({ count: 0, tableRows: 0 }) }
      ],
      {
        partitions: new Map([
          [0, 3],
          [1, 3],
          [3, 1],
          [4, 0]
        ]),
        tables: new Map([[2, 3]])
      }
    );

    expect(lines).toEqual([
      'Rows in production',
      '  ✓ events.amount_positive   no row breaks the check (1,204,511 rows in 3 partitions)',
      '  ✗ events.amount_small      7 of 1,204,511 rows in 3 partitions break the check: the migration fails unless they change first',
      '  ✗ archive.size_check       1 of 9,120 rows in 3 tables breaks the check: the migration fails unless it changes first',
      '  ✗ single.lone_check        1 of 9,120 rows in 1 partition breaks the check: the migration fails unless it changes first',
      '  ✓ empty.empty_check        no row breaks the check (0 rows)'
    ]);
  });

  test('draws a count of a foreign key: the rows that point at no row of the table, or none', () => {
    const lines = blockOf(
      [
        { finding: keyAdded('orders_customer_id_fkey', 'orders'), rows: orphaned() },
        { finding: keyAdded('orders_customer_id_fkey', 'orders'), rows: orphaned({ count: 1 }) },
        { finding: keyAdded('orders_region_id_fkey', 'orders'), rows: orphaned({ count: 0 }) },
        {
          finding: keyAdded('orders_shop_id_fkey', 'orders'),
          rows: orphaned({ count: 3120, nameInTarget: 'public.sales' })
        },
        { finding: keyAdded('orders_hub_id_fkey', 'orders'), rows: orphaned({ count: 1 }) },
        { finding: keyAdded('orders_zone_id_fkey', 'orders'), rows: orphaned({ count: 0 }) }
      ],
      {
        referenced: new Map([
          [0, { table: 'public.customers', added: false }],
          [1, { table: 'public.customers', added: false }],
          [2, { table: 'public.regions', added: false }],
          [3, { table: 'public.shops', added: true }],
          [4, { table: 'public.hubs', added: true }],
          [5, { table: 'public.zones', added: true }]
        ])
      }
    );

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.orders_customer_id_fkey                            3 of 48,310 rows point at no row of public.customers: the migration fails unless they change first',
      '  ✗ orders.orders_customer_id_fkey                            1 of 48,310 rows points at no row of public.customers: the migration fails unless it changes first',
      '  ✓ orders.orders_region_id_fkey                              every row with a key points at a row of public.regions (48,310 rows)',
      '  ✗ orders.orders_shop_id_fkey (public.sales in production)   3,120 of 48,310 rows have a key, and public.shops is new: the migration fails unless it fills public.shops first',
      '  ✗ orders.orders_hub_id_fkey                                 1 of 48,310 rows has a key, and public.hubs is new: the migration fails unless it fills public.hubs first',
      '  ✓ orders.orders_zone_id_fkey                                no row has a key (48,310 rows)'
    ]);
  });

  test('marks the tables of a foreign key as names, which a pipe shows plain', () => {
    const record = gateRecordWith({
      findings: [keyAdded('orders_customer_id_fkey', 'orders')],
      rows: new Map([[0, orphaned()]])
    });

    const referenced = new Map([[0, { table: 'public.customers', added: false }]]);
    const text = render(rowsLines(record, { ...NO_NOTES, referenced }), 16);

    expect(text).toContain('\x1b[1mpublic.customers\x1b[22m');
  });

  test('refuses a count of a foreign key that names no table: a bug in what made it', () => {
    const record = gateRecordWith({
      findings: [keyAdded('orders_customer_id_fkey', 'orders')],
      rows: new Map([[0, orphaned()]])
    });

    expect(() => rowsLines(record, NO_NOTES)).toThrow(
      new Error('A foreign key counted has no table it points at: no name for its line')
    );
  });

  test('names the table of a foreign key the role may not read, or whose row security hides rows', () => {
    const problems = new Map([
      [0, say`the gate's role may not read ${asName('auth.users')}`],
      [1, say`row security on ${asName('auth.users')} shows the role only some rows`]
    ]);

    const lines = blockOf(
      [
        {
          finding: keyAdded('profiles_user_id_fkey', 'profiles'),
          rows: not('no_read_right', { counted: 'orphan' })
        },
        {
          finding: keyAdded('sessions_user_id_fkey', 'sessions'),
          rows: not('row_security', { counted: 'orphan' })
        },
        {
          finding: keyAdded('orders_customer_id_fkey', 'orders'),
          rows: not('row_security', { counted: 'orphan' })
        }
      ],
      { problems }
    );

    expect(lines.slice(1)).toEqual([
      "  – profiles.profiles_user_id_fkey   not counted: the gate's role may not read auth.users",
      '  – sessions.sessions_user_id_fkey   not counted: row security on auth.users shows the role only some rows',
      '  – orders.orders_customer_id_fkey   not counted: row security shows the role only some rows'
    ]);
  });

  test.each(DUPLICATE_REASONS)(
    'says why a count of duplicates was not made: %s, in the words given or its own',
    (reason, given, own) => {
      const rows = not(reason, { counted: 'duplicate' });
      const finding = uniqueAdded('codes_code_key', 'codes');

      const said = blockOf([{ finding, rows }], { problems: new Map([[0, given]]) });
      const unsaid = blockOf([{ finding, rows }]);

      expect(said[1]).toBe(`  – codes_code_key   not counted: ${plain(given)}`);
      expect(unsaid[1]).toBe(`  – codes_code_key   not counted: ${own}`);
    }
  );

  test('says a key on a table with a foreign partition cannot be made, naming the table as the target has it', () => {
    const lines = blockOf([
      {
        finding: uniqueAdded('events_id_key', 'events'),
        rows: not('foreign_partition', { counted: 'duplicate' })
      },
      {
        finding: uniqueAdded('bills_number_key', 'bills'),
        rows: not('foreign_partition', { counted: 'duplicate', nameInTarget: 'public.invoices' })
      }
    ]);

    expect(lines.slice(1)).toEqual([
      '  – events_id_key                                      not counted: events has a foreign partition, so the key cannot be made on it',
      '  – bills_number_key (public.invoices in production)   not counted: public.invoices has a foreign partition, so the key cannot be made on it'
    ]);
  });

  test('marks the table of a foreign partition as a name, which a pipe shows plain', () => {
    const record = gateRecordWith({
      findings: [uniqueAdded('events_id_key', 'events')],
      rows: new Map([[0, not('foreign_partition', { counted: 'duplicate' })]])
    });

    const text = render(rowsLines(record, NO_NOTES), 16);

    expect(text).toContain(
      '\x1b[2mnot counted: \x1b[22m\x1b[1mevents\x1b[22m\x1b[2m has a foreign partition, so the key cannot be made on it\x1b[22m'
    );
  });

  test.each(REASONS)(
    'names the leaf before the reason of a count owed to one: %s',
    (reason, words) => {
      const problems = new Map([[0, say`relation "public.orders" does not exist`]]);

      const record = gateRecordWith({
        findings: [nullAdded('orders', 'shipped_at')],
        rows: new Map([[0, not(reason, { nameInTarget: 'public.orders.shipped' })]])
      });
      const leafNames = new Map([[0, 'public.fp1']]);
      const lines = render(rowsLines(record, { ...NO_NOTES, problems, leafNames }), 0).split('\n');

      expect(lines[1]).toBe(
        `  – orders.shipped_at (public.orders.shipped in production)   not counted: public.fp1: ${words}`
      );
    }
  );

  test('marks the leaf as a name, and the rest of the reason as it is', () => {
    const record = gateRecordWith({
      findings: [nullAdded('orders', 'shipped_at')],
      rows: new Map([[0, not('time_limit')]])
    });

    const leafNames = new Map([[0, 'public.fp1']]);
    const text = render(rowsLines(record, { ...NO_NOTES, leafNames }), 16);

    expect(text).toContain(
      '\x1b[2mnot counted: \x1b[22m\x1b[1mpublic.fp1\x1b[22m\x1b[2m: the time for counting ran out\x1b[22m'
    );
  });

  test('names a leaf by the finding’s place, and no leaf for the others', () => {
    const record = gateRecordWith({
      findings: [nullAdded('orders', 'paid_at'), nullAdded('orders', 'shipped_at')],
      rows: new Map([
        [0, not('time_limit')],
        [1, not('time_limit')]
      ])
    });

    const leafNames = new Map([[1, 'public.fp1']]);
    const lines = render(rowsLines(record, { ...NO_NOTES, leafNames }), 0).split('\n');

    expect(lines.slice(1, 3)).toEqual([
      '  – orders.paid_at      not counted: the time for counting ran out',
      '  – orders.shipped_at   not counted: public.fp1: the time for counting ran out'
    ]);
  });

  test('names the key’s table the role may not read, as the target has it', () => {
    const lines = blockOf([
      {
        finding: uniqueAdded('orders_number_key', 'orders'),
        rows: not('no_read_right', { counted: 'duplicate' })
      },
      {
        finding: uniqueAdded('bills_number_key', 'bills'),
        rows: not('no_read_right', { counted: 'duplicate', nameInTarget: 'public.invoices' })
      }
    ]);

    expect(lines.slice(1)).toEqual([
      "  – orders_number_key                                  not counted: the gate's role may not read orders",
      "  – bills_number_key (public.invoices in production)   not counted: the gate's role may not read public.invoices"
    ]);
  });

  test('refuses a count of duplicates with no values: a bug in what made it', () => {
    const record = gateRecordWith({
      findings: [uniqueAdded('orders_number_key', 'orders')],
      rows: new Map([[0, shared({ values: null })]])
    });

    expect(() => rowsLines(record, NO_NOTES)).toThrow(
      new Error('A count of duplicates has no values: its rows hold a count but no values')
    );
  });

  test('says a count that failed with no sentence given could not be made', () => {
    const lines = blockOf([{ finding: nullAdded('orders', 'paid_at'), rows: not('failed') }]);

    expect(lines).toEqual([
      'Rows in production',
      '  – orders.paid_at   not counted: the count could not be made'
    ]);
  });

  test('takes the sentence of a failed count by its finding’s place', () => {
    const problems = new Map([[1, say`the connection ended`]]);

    const lines = blockOf(
      [
        { finding: nullAdded('orders', 'paid_at'), rows: not('failed') },
        { finding: nullAdded('orders', 'shipped_at'), rows: not('failed') }
      ],
      { problems }
    );

    expect(lines).toEqual([
      'Rows in production',
      '  – orders.paid_at      not counted: the count could not be made',
      '  – orders.shipped_at   not counted: the connection ended'
    ]);
  });

  test('names the table the role may not read for a count of every row, and the column for one of NULLs', () => {
    const lines = blockOf([
      {
        finding: nullAdded('appointments', 'room_id'),
        rows: not('no_read_right', { counted: 'all' })
      },
      { finding: nullAdded('orders', 'paid_at'), rows: not('no_read_right') }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      "  – appointments.room_id   not counted: the gate's role may not read appointments",
      "  – orders.paid_at         not counted: the gate's role may not read orders.paid_at"
    ]);
  });

  test('names a table renamed in the change as the target has it, for a count of every row', () => {
    const lines = blockOf([
      {
        finding: nullAdded('visits', 'room_id'),
        rows: every(7, { nameInTarget: 'public.appointments' })
      }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ visits.room_id (public.appointments in production)   visits has 7 rows: the migration fails unless it fills room_id itself'
    ]);
  });

  test('names a table of another schema as the findings’ tree does, and the schema in the name the target has', () => {
    const lines = blockOf([
      {
        finding: nullAdded('events', 'seen_at', 'audit'),
        rows: nulls({ nameInTarget: 'audit.logs.seen' })
      }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ audit.events.seen_at (audit.logs.seen in production)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first'
    ]);
  });

  test('sets the thousands of every number apart with commas, whatever the machine’s language', () => {
    const lines = blockOf([
      {
        finding: nullAdded('orders', 'a'),
        rows: nulls({ count: 1_234_567, tableRows: 12_345_678 })
      },
      { finding: nullAdded('orders', 'b'), rows: nulls({ count: 0, tableRows: 2_000_000 }) },
      { finding: nullAdded('orders', 'c'), rows: every(9_876_543) },
      { finding: nullAdded('orders', 'd'), rows: nulls({ count: 999, tableRows: 1000 }) }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.a   1,234,567 of 12,345,678 rows hold NULL: the migration fails unless it fills them first',
      '  ✓ orders.b   no row holds NULL (2,000,000 rows)',
      '  ✗ orders.c   orders has 9,876,543 rows: the migration fails unless it fills c itself',
      '  ✗ orders.d   999 of 1,000 rows hold NULL: the migration fails unless it fills them first'
    ]);
  });

  test('says one row in the singular', () => {
    const lines = blockOf([
      { finding: nullAdded('orders', 'a'), rows: nulls({ count: 1 }) },
      { finding: nullAdded('orders', 'b'), rows: nulls({ count: 1, tableRows: 1 }) },
      { finding: nullAdded('orders', 'c'), rows: nulls({ count: 0, tableRows: 1 }) },
      { finding: nullAdded('orders', 'd'), rows: nulls({ count: 0, tableRows: 0 }) },
      { finding: nullAdded('orders', 'e'), rows: every(1) }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.a   1 of 48,310 rows holds NULL: the migration fails unless it fills that row first',
      '  ✗ orders.b   1 of 1 row holds NULL: the migration fails unless it fills that row first',
      '  ✓ orders.c   no row holds NULL (1 row)',
      '  ✓ orders.d   no row holds NULL (0 rows)',
      '  ✗ orders.e   orders has 1 row: the migration fails unless it fills e itself'
    ]);
  });

  test('names the environment in the heading, in a reason and beside a name the target has', () => {
    const lines = blockOf(
      [
        {
          finding: nullAdded('orders', 'shipped_at'),
          rows: nulls({ nameInTarget: 'public.orders.shipped' })
        },
        { finding: nullAdded('orders', 'paid_at'), rows: not('drift') }
      ],
      { environment: 'staging' }
    );

    expect(lines).toEqual([
      'Rows in staging',
      '  ✗ orders.shipped_at (public.orders.shipped in staging)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first',
      '  – orders.paid_at                                         not counted: staging differs from the deployed commit'
    ]);
  });

  test('lists the findings counted in the findings’ order, and leaves out one with no count', () => {
    const lines = blockOf([
      { finding: nullAdded('orders', 'paid_at'), rows: nulls({ count: 0 }) },
      { finding: dropped() },
      { finding: nullAdded('orders', 'shipped_at'), rows: nulls() }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✓ orders.paid_at      no row holds NULL (48,310 rows)',
      '  ✗ orders.shipped_at   12 of 48,310 rows hold NULL: the migration fails unless it fills them first'
    ]);
  });

  test('draws no block when no finding was counted, or there is no finding', () => {
    expect([
      blockOf([{ finding: dropped() }, { finding: nullAdded('orders', 'paid_at') }]),
      blockOf([])
    ]).toEqual([[], []]);
  });

  test('puts the texts in one column after the longest name, a name the target has included', () => {
    const lines = blockOf([
      { finding: nullAdded('a', 'b'), rows: nulls({ count: 0 }) },
      {
        finding: nullAdded('a_table_with_a_very_long_name', 'a_column_with_a_long_name_too'),
        rows: nulls({ nameInTarget: 'public.an_older_table.an_older_column' })
      },
      { finding: nullAdded('orders', 'paid_at'), rows: not('time_limit') }
    ]);

    // The texts start in the column the longest label leaves, three spaces after it
    expect(lines).toEqual([
      'Rows in production',
      '  ✓ a.b                                                                                                                 no row holds NULL (48,310 rows)',
      '  ✗ a_table_with_a_very_long_name.a_column_with_a_long_name_too (public.an_older_table.an_older_column in production)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first',
      '  – orders.paid_at                                                                                                      not counted: the time for counting ran out'
    ]);
  });

  test('draws the names bold, the marks in their colours and the words of a count not made dim', () => {
    const record = gateRecordWith({
      findings: [nullAdded('orders', 'shipped_at'), nullAdded('invoices', 'due_at')],
      rows: new Map([
        [0, nulls({ nameInTarget: 'public.orders.shipped' })],
        [1, not('no_read_right')]
      ])
    });

    const text = render(rowsLines(record, NO_NOTES), 16);

    expect(text).toBe(
      [
        '\x1b[1mRows in production\x1b[22m',
        '  \x1b[31m✗\x1b[39m \x1b[1morders.shipped_at\x1b[22m (\x1b[1mpublic.orders.shipped\x1b[22m in \x1b[1mproduction\x1b[22m)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first',
        "  \x1b[90m–\x1b[39m \x1b[1minvoices.due_at\x1b[22m                                           \x1b[2mnot counted: the gate's role may not read \x1b[22m\x1b[1minvoices.due_at\x1b[22m",
        ''
      ].join('\n')
    );
  });

  test('draws the name of a table and a column in bold in a count of every row, too', () => {
    const record = gateRecordWith({
      findings: [nullAdded('appointments', 'room_id')],
      rows: new Map([[0, every(3)]])
    });

    const text = render(rowsLines(record, NO_NOTES), 16);

    expect(text).toContain(
      '\x1b[1mappointments\x1b[22m has 3 rows: the migration fails unless it fills \x1b[1mroom_id\x1b[22m itself'
    );
  });

  test('wraps a long sentence under its own start on a terminal, the name never broken', () => {
    const record = gateRecordWith({
      findings: [nullAdded('orders', 'shipped_at')],
      rows: new Map([[0, nulls()]])
    });

    const lines = render(rowsLines(record, NO_NOTES), 0, 60).split('\n');

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.shipped_at   12 of 48,310 rows hold NULL: the',
      '                        migration fails unless it fills them',
      '                        first',
      ''
    ]);
  });

  test('says what dropping a column loses, with the mark: some, one, and none', () => {
    const lines = blockOf([
      { finding: columnLost('column-dropped', 'orders', 'nickname'), rows: valued() },
      {
        finding: columnLost('column-dropped', 'orders', 'alias'),
        rows: valued({ count: 1 })
      },
      {
        finding: columnLost('column-dropped', 'orders', 'legacy'),
        rows: valued({ count: 0 })
      }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.nickname   48,102 of 48,310 rows hold a value: dropping the column loses them',
      '  ✗ orders.alias      1 of 48,310 rows holds a value: dropping the column loses it',
      '  ✓ orders.legacy     no row holds a value (48,310 rows): dropping the column loses nothing'
    ]);
  });

  test('says dropping and adding the column again for a column replaced, with the same marks', () => {
    const lines = blockOf([
      { finding: columnLost('column-replaced', 'orders', 'status'), rows: valued({ count: 310 }) },
      { finding: columnLost('column-replaced', 'orders', 'kind'), rows: valued({ count: 1 }) },
      { finding: columnLost('column-replaced', 'orders', 'note'), rows: valued({ count: 0 }) }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ orders.status   310 of 48,310 rows hold a value: dropping and adding the column again loses them',
      '  ✗ orders.kind     1 of 48,310 rows holds a value: dropping and adding the column again loses it',
      '  ✓ orders.note     no row holds a value (48,310 rows): dropping and adding the column again loses nothing'
    ]);
  });

  test('says what dropping a table loses: every row, with the mark, told by the finding’s code', () => {
    const lines = blockOf([
      { finding: tableLost('audit_log'), rows: every(1_204_511) },
      { finding: tableLost('sessions_old'), rows: every(1) },
      { finding: tableLost('empty'), rows: every(0) },
      { finding: nullAdded('appointments', 'room_id'), rows: every(3120) }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ audit_log              1,204,511 rows: dropping the table loses them',
      '  ✗ sessions_old           1 row: dropping the table loses it',
      '  ✓ empty                  no rows: dropping the table loses nothing',
      '  ✗ appointments.room_id   appointments has 3,120 rows: the migration fails unless it fills room_id itself'
    ]);
  });

  test('says how many partitions a sum was over, after the rows, for a table and for a column', () => {
    const lines = blockOf(
      [
        { finding: tableLost('events'), rows: every(1_204_511) },
        { finding: tableLost('logs'), rows: every(1) },
        { finding: tableLost('nothing'), rows: every(0) },
        {
          finding: columnLost('column-dropped', 'events', 'kind'),
          rows: valued({ count: 48_102, tableRows: 1_204_511 })
        },
        {
          finding: columnLost('column-replaced', 'events', 'tag'),
          rows: valued({ count: 0, tableRows: 12 })
        }
      ],
      {
        partitions: new Map([
          [0, 2],
          [1, 1],
          [2, 2],
          [3, 2],
          [4, 1]
        ])
      }
    );

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ events        1,204,511 rows in 2 partitions: dropping the table loses them',
      '  ✗ logs          1 row in 1 partition: dropping the table loses it',
      '  ✓ nothing       no rows in 2 partitions: dropping the table loses nothing',
      '  ✗ events.kind   48,102 of 1,204,511 rows in 2 partitions hold a value: dropping the column loses them',
      '  ✓ events.tag    no row holds a value (12 rows in 1 partition): dropping and adding the column again loses nothing'
    ]);
  });

  test('leaves the partitions out when there is no local partition at all, whether none or a count of 0 is given', () => {
    const counts = [
      { finding: tableLost('events'), rows: every(0) },
      {
        finding: columnLost('column-dropped', 'events', 'kind'),
        rows: valued({ count: 0, tableRows: 0 })
      }
    ];

    const said = [blockOf(counts), blockOf(counts, { partitions: new Map([[0, 0]]) })];

    expect(said).toEqual([
      [
        'Rows in production',
        '  ✓ events        no rows: dropping the table loses nothing',
        '  ✓ events.kind   no row holds a value (0 rows): dropping the column loses nothing'
      ],
      [
        'Rows in production',
        '  ✓ events        no rows: dropping the table loses nothing',
        '  ✓ events.kind   no row holds a value (0 rows): dropping the column loses nothing'
      ]
    ]);
  });

  test('names the target’s table and column for a drop, as for any count', () => {
    const lines = blockOf([
      {
        finding: columnLost('column-dropped', 'purchases', 'nickname'),
        rows: valued({ nameInTarget: 'public.orders.nickname' })
      },
      { finding: tableLost('archive'), rows: every(4, { nameInTarget: 'public.old_archive' }) }
    ]);

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ purchases.nickname (public.orders.nickname in production)   48,102 of 48,310 rows hold a value: dropping the column loses them',
      '  ✗ archive (public.old_archive in production)                  4 rows: dropping the table loses them'
    ]);
  });

  test('names the column the role may not read for a drop of a column, and the table for a drop of a table', () => {
    const lines = blockOf([
      {
        finding: columnLost('column-dropped', 'orders', 'nickname'),
        rows: not('no_read_right', { counted: 'value' })
      },
      { finding: tableLost('audit_log'), rows: not('no_read_right', { counted: 'all' }) }
    ]);

    expect(lines.slice(1)).toEqual([
      "  – orders.nickname   not counted: the gate's role may not read orders.nickname",
      "  – audit_log         not counted: the gate's role may not read audit_log"
    ]);
  });

  test('says a partition in a schema the gate does not compare in the words the count gave, which name the partition and the target’s table', () => {
    const words = say`archive.events_2019 is a partition of public.old_events in a schema the gate does not compare`;

    const lines = blockOf(
      [
        { finding: tableLost('events'), rows: not('partition_not_compared', { counted: 'all' }) },
        {
          finding: columnLost('column-dropped', 'events', 'kind'),
          rows: not('partition_not_compared', { counted: 'value' })
        }
      ],
      {
        problems: new Map([
          [0, words],
          [1, words]
        ])
      }
    );

    expect(lines.slice(1, 3)).toEqual([
      '  – events        not counted: archive.events_2019 is a partition of public.old_events in a schema the gate does not compare',
      '  – events.kind   not counted: archive.events_2019 is a partition of public.old_events in a schema the gate does not compare'
    ]);
  });

  test('says a partition not compared in general words when the count gave none', () => {
    const lines = blockOf([
      { finding: tableLost('events'), rows: not('partition_not_compared', { counted: 'all' }) }
    ]);

    expect(lines[1]).toBe(
      '  – events   not counted: a partition is in a schema the gate does not compare'
    );
  });

  test('marks a drop’s name bold and the words plain, as for any count', () => {
    const record = gateRecordWith({
      findings: [tableLost('audit_log')],
      rows: new Map([[0, every(2)]])
    });

    const text = render(rowsLines(record, NO_NOTES), 16);

    expect(text).toContain(
      '\x1b[31m✗\x1b[39m \x1b[1maudit_log\x1b[22m   2 rows: dropping the table loses them'
    );
  });

  test('refuses a record that holds neither a count nor a reason: a bug in what made it', () => {
    const record = gateRecordWith({
      findings: [nullAdded('orders', 'paid_at')],
      rows: new Map([[0, nulls({ count: null })]])
    });

    expect(() => rowsLines(record, NO_NOTES)).toThrow(Error);
    expect(() => rowsLines(record, NO_NOTES)).toThrow(
      new Error('A finding counted has no number: its rows hold neither a count nor a reason')
    );
  });

  test('says a sentence of the server with a name in it as it is given, the name bold', () => {
    const problems = new Map([[0, say`the table ${asName('orders')} was dropped meanwhile`]]);
    const record = gateRecordWith({
      findings: [nullAdded('orders', 'paid_at')],
      rows: new Map([[0, not('failed')]])
    });

    expect(render(rowsLines(record, { ...NO_NOTES, problems }), 16)).toContain(
      '\x1b[2mnot counted: the table \x1b[22m\x1b[1morders\x1b[22m\x1b[2m was dropped meanwhile\x1b[22m'
    );
  });
});

describe('rowsLines: a replaced constraint', () => {
  // A finding of a constraint the change replaces, of the given kind
  function replaced(kind: string, name: string, table: string): Finding {
    return foundConstraint('constraint-replaced', 'warning', { kind }, name, at(table));
  }

  test.each([
    ['check', 'price_positive', 'products', broken()],
    ['foreign-key', 'orders_customer_id_fkey', 'orders', orphaned()],
    ['unique', 'orders_number_key', 'orders', shared()]
  ])('says (changed rule) after the name of a replaced %s', (kind, name, table, rows) => {
    const referenced = new Map([[0, { table: 'public.customers', added: false }]]);
    const lines = blockOf([{ finding: replaced(kind, name, table), rows }], { referenced });

    expect(lines[1]).toContain(`${name} (changed rule)   `);
  });

  test('does not say it of a constraint added', () => {
    const lines = blockOf([{ finding: checkAdded('price_positive', 'products'), rows: broken() }]);

    expect(lines[1]).not.toContain('changed rule');
  });

  test('says it after the target’s name when the change renames it too', () => {
    const lines = blockOf([
      {
        finding: replaced('check', 'price_positive', 'products'),
        rows: broken({ nameInTarget: 'public.products' })
      }
    ]);

    expect(lines[1]).toContain(
      'price_positive (public.products in production) (changed rule)   7 of 9,120 rows break'
    );
  });

  test('keeps the texts in one column beside a shorter line', () => {
    const lines = blockOf([
      { finding: replaced('check', 'price_positive', 'products'), rows: broken() },
      { finding: checkAdded('stock_check', 'products'), rows: broken({ count: 0 }) }
    ]);

    expect(lines[1]?.indexOf('7 of 9,120')).toBe(lines[2]?.indexOf('no row breaks'));
  });
});

describe('rowsLines: an enum label removed (as of 2026-12-18)', () => {
  // A finding of a label removed from an enum type
  function removed(type: string, label: string): Finding {
    return foundEnum('enum-label-removed', 'danger', { label }, enumAt(type));
  }

  // A count of the rows that hold a label: the given of 57,430 unless the parts say otherwise
  function holding(count: number, parts: Partial<FindingRows> = {}): FindingRows {
    return nulls({ counted: 'label', count, tableRows: 57_430, ...parts });
  }

  // The lines of a block of one label finding, with what the count read
  function labelBlock(
    finding: Finding,
    rows: FindingRows,
    label?: LabelCount,
    problem?: Words
  ): string[] {
    const record = gateRecordWith({ findings: [finding], rows: new Map([[0, rows]]) });
    const labels = new Map(label === undefined ? [] : [[0, label]]);
    const problems = new Map(problem === undefined ? [] : [[0, problem]]);
    return render(rowsLines(record, { ...NO_NOTES, labels, problems }), 0)
      .split('\n')
      .slice(0, -1);
  }

  // The entries of a count, each a column with its own count
  function entries(...named: [string, number, number?][]): LabelCount {
    return {
      entries: named.map(([name, count, partitions]) => ({ name, count, partitions })),
      none: null
    };
  }

  test('names each column that holds the label with its count, and says the migration fails', () => {
    const lines = labelBlock(
      removed('order_status', 'cancelled'),
      holding(214),
      entries(['orders.status', 200], ['refunds.tags', 14])
    );

    expect(lines).toEqual([
      'Rows in production',
      '  ✗ order_status.cancelled   214 of 57,430 rows hold it (orders.status 200, refunds.tags 14): the migration fails unless they change first'
    ]);
  });

  test('says holds and it for a single row, and names the partitions a column sums', () => {
    const lines = labelBlock(
      removed('order_status', 'void'),
      holding(1, { tableRows: 1000 }),
      entries(['events.status', 1, 2])
    );

    expect(lines[1]).toContain(
      '1 of 1,000 rows holds it (events.status 1 in 2 partitions): the migration fails unless it changes first'
    );
  });

  test('says one partition in the singular', () => {
    const lines = labelBlock(
      removed('order_status', 'void'),
      holding(1),
      entries(['events.status', 1, 1])
    );

    expect(lines[1]).toContain('events.status 1 in 1 partition)');
  });

  test('names three columns and says how many more', () => {
    const lines = labelBlock(
      removed('order_status', 'lost'),
      holding(9, { tableRows: 90_000 }),
      entries(['a.s', 1], ['b.s', 2], ['c.s', 3], ['d.s', 4], ['e.s', 5])
    );

    expect(lines[1]).toContain('(a.s 1, b.s 2, c.s 3 and 2 more columns)');
  });

  test('says one more column in the singular', () => {
    const lines = labelBlock(
      removed('order_status', 'lost'),
      holding(9),
      entries(['a.s', 1], ['b.s', 2], ['c.s', 3], ['d.s', 4])
    );

    expect(lines[1]).toContain('c.s 3 and 1 more column)');
  });

  test('names only the columns that hold the label on a line that fails', () => {
    const lines = labelBlock(
      removed('order_status', 'cancelled'),
      holding(5),
      entries(['a.s', 0], ['b.s', 5])
    );

    expect(lines[1]).toContain('(b.s 5)');
  });

  test('says no row holds it, naming the columns read and the rows of them, with no numbers each', () => {
    const lines = labelBlock(
      removed('plan', 'legacy'),
      holding(0, { tableRows: 9120 }),
      entries(['accounts.plan', 0], ['accounts.plans', 0])
    );

    expect(lines[1]).toBe(
      '  ✓ plan.legacy   no row holds it (accounts.plan, accounts.plans; 9,120 rows)'
    );
  });

  test('says no column in production uses the type, or none the change keeps', () => {
    const none = (word: 'target' | 'kept') => ({ entries: [], none: word }) satisfies LabelCount;

    const target = labelBlock(
      removed('ticket_state', 'lost'),
      holding(0, { tableRows: 0 }),
      none('target')
    );
    const kept = labelBlock(
      removed('ticket_state', 'old'),
      holding(0, { tableRows: 0 }),
      none('kept')
    );

    expect(target[1]).toBe('  ✓ ticket_state.lost   no column in production uses ticket_state');
    expect(kept[1]).toBe('  ✓ ticket_state.old   no column the change keeps uses ticket_state');
  });

  test('says nested_type and column_not_compared with the words the count gave', () => {
    const nested = labelBlock(
      removed('mood', 'sad'),
      not('nested_type'),
      undefined,
      say`${asName('orders.period')} holds ${asName('mood')} inside a range, which the count does not read`
    );
    const other = labelBlock(
      removed('flag', 'off'),
      not('column_not_compared'),
      undefined,
      say`${asName('audit.log.flag')} uses ${asName('flag')}, in a schema the gate does not compare`
    );

    expect(nested[1]).toBe(
      '  – mood.sad   not counted: orders.period holds mood inside a range, which the count does not read'
    );
    expect(other[1]).toBe(
      '  – flag.off   not counted: audit.log.flag uses flag, in a schema the gate does not compare'
    );
  });

  test('has words of its own for the two reasons when the count gave none', () => {
    const nested = labelBlock(removed('mood', 'sad'), not('nested_type'));
    const other = labelBlock(removed('flag', 'off'), not('column_not_compared'));

    expect(nested[1]).toBe(
      '  – mood.sad   not counted: a column holds the type inside another type, which the count does not read'
    );
    expect(other[1]).toBe(
      '  – flag.off   not counted: a column of the type is in a schema the gate does not compare'
    );
  });

  test('says the type is called otherwise in production when the change renames it', () => {
    const lines = labelBlock(
      removed('order_status', 'cancelled'),
      holding(3, { nameInTarget: 'public.order_state' }),
      entries(['orders.status', 3])
    );

    expect(lines[1]).toContain('order_status.cancelled (public.order_state in production)   3 of');
  });

  test('throws, as a bug, for a label counted that has no columns', () => {
    expect(() => labelBlock(removed('mood', 'sad'), holding(2))).toThrow('no columns');
  });
});

// A finding of a column whose type the change makes narrower, which the gate counts the values of
function narrowed(table: string, column: string, before: string, after: string): Finding {
  return found('type-changed', 'danger', column, { before, after }, at(table));
}

// A count of the rows whose value a narrower type does not fit: the rows that fail, those it
// changes and the table's, unless the parts say otherwise
function notFit(count: number, changed: number, parts: Partial<FindingRows> = {}): FindingRows {
  return nulls({ counted: 'not_fitting', count, changed, tableRows: 9120, ...parts });
}

// The line of one finding of a narrower type, as a pipe gets it
function narrowedLine(finding: Finding, rows: FindingRows): string {
  return blockOf([{ finding, rows }])[1] ?? '';
}

describe('rowsLines, a narrower type (as of 2026-12-20)', () => {
  test('says the rows that fail, with the value an integer type cannot hold', () => {
    const finding = narrowed('orders', 'qty', 'bigint', 'integer');

    expect(narrowedLine(finding, notFit(3, 0, { tableRows: 48_310 }))).toBe(
      '  ✗ orders.qty   3 of 48,310 rows hold a value integer cannot hold: the migration fails unless they change first'
    );
    expect(narrowedLine(finding, notFit(1, 0))).toContain(
      '1 of 9,120 rows holds a value integer cannot hold: the migration fails unless it changes first'
    );
  });

  test('says the value of a numeric type, and of a length', () => {
    const digits = narrowed('orders', 'price', 'numeric(10,2)', 'numeric(8,2)');
    const length = narrowed('orders', 'name', 'character varying(80)', 'character varying(50)');
    const one = narrowed('orders', 'flag', 'text', 'character varying(1)');

    expect(narrowedLine(digits, notFit(2, 0))).toContain('hold a value numeric(8,2) cannot hold');
    expect(narrowedLine(length, notFit(2, 0))).toContain('hold a value longer than 50 characters:');
    expect(narrowedLine(one, notFit(2, 0))).toContain('hold a value longer than 1 character:');
  });

  test('says a text made an integer fails on the column cast, and its USING can convert it', () => {
    const finding = narrowed('orders', 'code', 'text', 'integer');

    expect(narrowedLine(finding, notFit(4, 0))).toContain(
      '4 of 9,120 rows hold a value code::integer fails on: the migration fails unless they change first or its USING converts them'
    );
    expect(narrowedLine(finding, notFit(1, 0))).toContain(
      '1 of 9,120 rows holds a value code::integer fails on: the migration fails unless it changes first or its USING converts it'
    );
  });

  test('adds the rows it rounds, as a fraction, when a numeric is made a whole number', () => {
    const finding = narrowed('orders', 'amount', 'numeric(10,2)', 'smallint');

    expect(narrowedLine(finding, notFit(2, 31))).toContain(
      '2 of 9,120 rows hold a value smallint cannot hold: the migration fails unless they change first; 31 more hold a fraction, which it rounds'
    );
    expect(narrowedLine(finding, notFit(2, 1))).toEndWith(
      '; 1 more holds a fraction, which it rounds'
    );
  });

  test('adds the rows it rounds as more decimals than the scale, a fraction for a scale of 0', () => {
    const decimals = narrowed('orders', 'price', 'numeric(10,4)', 'numeric(8,2)');
    const whole = narrowed('orders', 'price', 'numeric(10,2)', 'numeric(8,0)');
    const one = narrowed('orders', 'price', 'numeric(10,4)', 'numeric(8,1)');

    expect(narrowedLine(decimals, notFit(2, 31))).toEndWith(
      '; 31 more have more than 2 decimals, which it rounds'
    );
    expect(narrowedLine(decimals, notFit(2, 1))).toEndWith(
      '; 1 more has more than 2 decimals, which it rounds'
    );
    expect(narrowedLine(whole, notFit(2, 31))).toEndWith(
      '; 31 more hold a fraction, which it rounds'
    );
    expect(narrowedLine(one, notFit(2, 3))).toEndWith(
      '; 3 more have more than 1 decimal, which it rounds'
    );
  });

  test('adds the rows it cuts, as ending in spaces past the length', () => {
    const finding = narrowed('orders', 'name', 'text', 'character varying(50)');

    expect(narrowedLine(finding, notFit(2, 3))).toEndWith(
      '; 3 more end in spaces past 50 characters, which it cuts'
    );
    expect(narrowedLine(finding, notFit(2, 1))).toEndWith(
      '; 1 more ends in spaces past 50 characters, which it cuts'
    );
  });

  test('says the rows it changes alone, with the fail mark, when none fails', () => {
    const rounds = narrowed('orders', 'amount', 'numeric(10,2)', 'integer');
    const decimals = narrowed('orders', 'price', 'numeric(10,4)', 'numeric(8,2)');
    const length = narrowed('orders', 'name', 'text', 'character varying(50)');

    expect(narrowedLine(rounds, notFit(0, 31, { tableRows: 9120 }))).toBe(
      '  ✗ orders.amount   31 of 9,120 rows hold a fraction: the migration rounds them'
    );
    expect(narrowedLine(rounds, notFit(0, 1))).toContain(
      '1 of 9,120 rows holds a fraction: the migration rounds it'
    );
    expect(narrowedLine(decimals, notFit(0, 31))).toContain(
      '31 of 9,120 rows have more than 2 decimals: the migration rounds them'
    );
    expect(narrowedLine(length, notFit(0, 3, { tableRows: 12_004 }))).toContain(
      '3 of 12,004 rows end in spaces past 50 characters: the migration cuts them'
    );
    expect(narrowedLine(length, notFit(0, 1))).toContain(
      '1 of 9,120 rows ends in spaces past 50 characters: the migration cuts them'
    );
  });

  test('says no row holds the value, with the ok mark, when none fails and none changes', () => {
    expect(
      narrowedLine(
        narrowed('orders', 'qty', 'bigint', 'integer'),
        notFit(0, 0, { tableRows: 48_310 })
      )
    ).toBe('  ✓ orders.qty   no row holds a value integer cannot hold (48,310 rows)');
    expect(
      narrowedLine(narrowed('orders', 'price', 'numeric', 'numeric(8,2)'), notFit(0, 0))
    ).toContain('no row holds a value numeric(8,2) cannot hold (9,120 rows)');
    expect(
      narrowedLine(narrowed('orders', 'name', 'text', 'character varying(5)'), notFit(0, 0))
    ).toContain('no row holds a value longer than 5 characters (9,120 rows)');
    expect(narrowedLine(narrowed('orders', 'code', 'text', 'integer'), notFit(0, 0))).toContain(
      'no row holds a value code::integer fails on (9,120 rows)'
    );
  });

  test('is never the words of a count of NULLs, which a kind with no words of its own would fall to', () => {
    const line = narrowedLine(narrowed('orders', 'qty', 'bigint', 'integer'), notFit(3, 0));

    expect(line).not.toContain('NULL');
  });

  test('names the column the role may not read, as a count of NULLs does, and the target’s name', () => {
    const finding = narrowed('orders', 'qty', 'bigint', 'integer');

    expect(narrowedLine(finding, not('no_read_right', { counted: 'not_fitting' }))).toContain(
      "not counted: the gate's role may not read orders.qty"
    );
    expect(
      narrowedLine(
        finding,
        not('no_read_right', { counted: 'not_fitting', nameInTarget: 'public.orders.quantity' })
      )
    ).toContain("not counted: the gate's role may not read public.orders.quantity");
  });

  test('says why no safe test exists, in the words of the count or in general ones', () => {
    const finding = narrowed('orders', 'code', 'text', 'integer');
    const problems = new Map([
      [0, say`PostgreSQL 15 cannot test whether text converts to integer`]
    ]);

    const counted = blockOf([{ finding, rows: not('no_safe_test', { counted: 'not_fitting' }) }], {
      problems
    });
    const general = narrowedLine(finding, not('no_safe_test', { counted: 'not_fitting' }));

    expect(counted[1]).toContain(
      'not counted: PostgreSQL 15 cannot test whether text converts to integer'
    );
    expect(general).toContain(
      "not counted: the target's PostgreSQL cannot test whether text converts to integer"
    );
  });

  test('throws, as a bug, for a count whose finding names no pair that narrows', () => {
    expect(() =>
      narrowedLine(narrowed('orders', 'qty', 'integer', 'bigint'), notFit(3, 0))
    ).toThrow('no pair');
    expect(() =>
      narrowedLine(narrowed('orders', 'qty', 'bigint', 'integer'), notFit(3, 0, { changed: null }))
    ).toThrow('no pair or no rows changed');
  });

  test('throws, as a bug, for rows changed by a pair that changes no value', () => {
    expect(() =>
      narrowedLine(narrowed('orders', 'qty', 'bigint', 'integer'), notFit(3, 2))
    ).toThrow('changes no value');
  });
});

describe('rowsLines, the sequence of an identity column (as of 2026-12-20)', () => {
  const finding = narrowed('users', 'id', 'bigint', 'integer');

  test('fails a count of no rows when the sequence is above the type, with the rows it holds', () => {
    const rows = notFit(0, 0, { tableRows: 48_310, sequenceValue: '3000000000' });

    expect(narrowedLine(finding, rows)).toBe(
      '  ✗ users.id   no row holds a value integer cannot hold (48,310 rows), but its sequence is at 3,000,000,000: the migration fails unless the sequence is set lower first'
    );
  });

  test('says higher for a sequence below the type', () => {
    const rows = notFit(0, 0, { tableRows: 48_310, sequenceValue: '-3000000000' });

    expect(narrowedLine(finding, rows)).toBe(
      '  ✗ users.id   no row holds a value integer cannot hold (48,310 rows), but its sequence is at -3,000,000,000: the migration fails unless the sequence is set higher first'
    );
  });

  test('adds the sequence to the rows that fail, for one row and for several', () => {
    const many = notFit(2, 0, { tableRows: 48_310, sequenceValue: '3000000000' });
    const one = notFit(1, 0, { tableRows: 48_310, sequenceValue: '3000000000' });

    expect(narrowedLine(finding, many)).toBe(
      '  ✗ users.id   2 of 48,310 rows hold a value integer cannot hold: the migration fails unless they change first and its sequence, at 3,000,000,000, is set lower'
    );
    expect(narrowedLine(finding, one)).toContain(
      'unless it changes first and its sequence, at 3,000,000,000, is set lower'
    );
  });

  test('says higher beside the rows that fail for a sequence below the type', () => {
    const rows = notFit(2, 0, { sequenceValue: '-2147483649' });

    expect(narrowedLine(finding, rows)).toEndWith(
      'they change first and its sequence, at -2,147,483,649, is set higher'
    );
  });

  test('writes a value no number holds exactly whole', () => {
    const rows = notFit(0, 0, { sequenceValue: '9223372036854775807' });

    expect(narrowedLine(finding, rows)).toContain('its sequence is at 9,223,372,036,854,775,807:');
  });

  test('puts the failure before the warning of an index that computes in a narrower integer', () => {
    const overflows = [{ name: objectOf('users_id_check'), type: 'integer' as const }];
    const rows = notFit(0, 0, { sequenceValue: '3000000000' });

    const line = checkedLine(finding, rows, { overflows });

    expect(line).toStartWith('  ✗ users.id');
    expect(line).not.toContain('overflow');
  });

  test('says nothing of it for a sequence that fits, which the record leaves out', () => {
    const rows = notFit(0, 0, { sequenceValue: null });

    expect(narrowedLine(finding, rows)).toBe(
      '  ✓ users.id   no row holds a value integer cannot hold (9,120 rows)'
    );
  });

  test('says the sequence the role may not read, with its name, and the reason', () => {
    const sequence = asName('public.users_id_seq');
    const problems = new Map([[0, say`the gate's role may not read the sequence ${sequence}`]]);
    const rows = not('no_read_right', { counted: 'not_fitting' });

    const lines = blockOf([{ finding, rows }], { problems });

    expect(lines[1]).toBe(
      "  – users.id   not counted: the gate's role may not read the sequence public.users_id_seq"
    );
  });

  test('throws, as a bug, for a sequence that fits the type, or for a pair that is no integer range', () => {
    const fits = notFit(0, 0, { sequenceValue: '5' });
    const text = narrowed('users', 'code', 'text', 'integer');

    expect(() => narrowedLine(finding, fits)).toThrow('no integer range');
    expect(() => narrowedLine(text, notFit(0, 0, { sequenceValue: '5' }))).toThrow(
      'no integer range'
    );
  });

  test('throws, as a bug, for a sequence outside the type with rows changed', () => {
    const rows = notFit(0, 2, { sequenceValue: '3000000000' });

    expect(() => narrowedLine(narrowed('users', 'id', 'numeric(10,2)', 'smallint'), rows)).toThrow(
      'rows changed'
    );
  });
});

// An object a line names: its name, and its table when it belongs to another
function objectOf(name: string, table: string | null = null): ObjectName {
  return { name, table };
}

// The line of one finding of a narrower type with what PostgreSQL tries again, as a pipe gets it
function checkedLine(
  finding: Finding,
  rows: FindingRows,
  checkedAgain: Partial<CheckedAgain> = {}
): string {
  const counted = { again: [], overflows: [], ...checkedAgain };
  return blockOf([{ finding, rows }], { checkedAgain: new Map([[0, counted]]) })[1] ?? '';
}

describe('rowsLines, a narrower type with what PostgreSQL tries again (as of 2026-12-20)', () => {
  const rounded = narrowed('rates', 'value', 'numeric(10,4)', 'numeric(8,2)');

  test.each([
    [['rates_value_key'], 'rates_value_key'],
    [['a_key', 'b_key'], 'a_key and b_key'],
    [['a_key', 'b_key', 'c_check'], 'a_key, b_key and c_check'],
    [['a_key', 'b_key', 'c_check', 'd_idx'], 'a_key, b_key, c_check and 1 more'],
    [['a_key', 'b_key', 'c_check', 'd_idx', 'e_idx'], 'a_key, b_key, c_check and 2 more']
  ])('names %p after the rows only rounded, which it checks again', (names, said) => {
    const again = names.map((name) => objectOf(name));

    expect(checkedLine(rounded, notFit(0, 31, { tableRows: 9120 }), { again })).toBe(
      `  ✗ rates.value   31 of 9,120 rows have more than 2 decimals: the migration rounds them, and can fail on ${said}, which it checks again after`
    );
  });

  test('names them after the rows that fail and those it rounds, as the migration’s own subject', () => {
    const finding = narrowed('prices', 'amount', 'numeric(10,2)', 'smallint');
    const again = [objectOf('prices_amount_key')];

    expect(checkedLine(finding, notFit(2, 31), { again })).toBe(
      '  ✗ prices.amount   2 of 9,120 rows hold a value smallint cannot hold: the migration fails unless they change first; 31 more hold a fraction, which it rounds, and it can fail on prices_amount_key, which it checks again after'
    );
  });

  test('says nothing of them when rows fail and none changes, as the line was before', () => {
    const finding = narrowed('orders', 'qty', 'bigint', 'integer');
    const again = [objectOf('orders_qty_key')];

    expect(checkedLine(finding, notFit(3, 0), { again })).toBe(
      '  ✗ orders.qty   3 of 9,120 rows hold a value integer cannot hold: the migration fails unless they change first'
    );
  });

  test('says nothing of them when rows change and there is nothing to name', () => {
    expect(checkedLine(rounded, notFit(0, 31))).toBe(
      '  ✗ rates.value   31 of 9,120 rows have more than 2 decimals: the migration rounds them'
    );
  });

  test('says nothing of them when no row fails or changes, as they cannot fail then', () => {
    const finding = narrowed('orders', 'qty', 'bigint', 'integer');
    const again = [objectOf('orders_qty_key')];

    expect(checkedLine(finding, notFit(0, 0), { again })).toBe(
      '  ✓ orders.qty   no row holds a value integer cannot hold (9,120 rows)'
    );
  });

  test('names a foreign key of another table with its table, and marks every name', () => {
    const again = [objectOf('invoices_rate_fkey', 'invoices')];
    const record = gateRecordWith({
      findings: [rounded],
      rows: new Map([[0, notFit(0, 3)]])
    });

    const lines = rowsLines(record, {
      ...NO_NOTES,
      checkedAgain: new Map([[0, { again, overflows: [] }]])
    });

    expect(render(lines, 0)).toContain('can fail on invoices.invoices_rate_fkey, which');
    expect(render(lines, 16)).toContain('\x1b[1minvoices.invoices_rate_fkey\x1b[22m');
  });

  test('warns, with no failure, when nothing fails or changes but a check computes in a narrower integer', () => {
    const finding = narrowed('jobs', 'size', 'bigint', 'integer');
    const overflows = [{ name: objectOf('jobs_size_check'), type: 'integer' as const }];

    expect(checkedLine(finding, notFit(0, 0, { tableRows: 3120 }), { overflows })).toBe(
      '  ⚠ jobs.size   no row holds a value integer cannot hold (3,120 rows), but jobs_size_check then computes in integer, which can overflow'
    );
  });

  test.each([
    [['a_check', 'b_idx'], 'a_check and b_idx then compute'],
    [['a_check', 'b_idx', 'c_idx'], 'a_check, b_idx and c_idx then compute'],
    [
      ['a_check', 'b_idx', 'c_idx', 'd_idx', 'e_idx'],
      'a_check, b_idx, c_idx and 2 more then compute'
    ]
  ])('says %p compute in the type, in the plural', (names, said) => {
    const finding = narrowed('jobs', 'size', 'bigint', 'integer');
    const overflows = names.map((name) => ({ name: objectOf(name), type: 'integer' as const }));

    expect(checkedLine(finding, notFit(0, 0), { overflows })).toContain(
      `but ${said} in integer, which can overflow`
    );
  });

  test('names the narrowest type among the objects that overflow', () => {
    const finding = narrowed('jobs', 'size', 'bigint', 'smallint');
    const overflows = [
      { name: objectOf('a_check'), type: 'integer' as const },
      { name: objectOf('b_check'), type: 'smallint' as const }
    ];

    expect(checkedLine(finding, notFit(0, 0), { overflows })).toContain(
      'but a_check and b_check then compute in smallint, which can overflow'
    );
  });

  test('keeps the fail mark and names the overflowing objects among those tried again when rows change', () => {
    const again = [objectOf('rates_value_check')];
    const overflows = [{ name: objectOf('rates_value_check'), type: 'integer' as const }];

    expect(checkedLine(rounded, notFit(0, 31), { again, overflows })).toStartWith(
      '  ✗ rates.value'
    );
  });

  test('says nothing of them for a count that was not made', () => {
    const rows = not('time_limit', { counted: 'not_fitting' });

    const line = checkedLine(rounded, rows, { again: [objectOf('rates_value_key')] });

    expect(line).toBe('  – rates.value   not counted: the time for counting ran out');
  });
});
