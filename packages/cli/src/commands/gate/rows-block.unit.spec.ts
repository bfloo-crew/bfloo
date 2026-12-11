// `rowsLines`: the block of a gate's text that tells what it counted of the target's rows, read as
// a person sees it: its heading, a line for each finding counted with each mark, the words of each
// count (NULLs, every row, a key's duplicates named by the key alone) and of each reason one is
// not made, the names the target has, the numbers with their
// thousands set apart, the environment's name, the texts in one column whatever the names' lengths,
// and no block when nothing was counted

import { describe, expect, test } from 'bun:test';

import { asName, plain, say, type Words } from '@bfloo/words';

import type { Finding } from '../../findings/types.ts';
import { render } from '../../output/terminal.ts';
import {
  at,
  found,
  foundConstraint,
  foundIndex,
  gateRecordWith
} from '../../review/review.fixtures.ts';
import type { FindingRows, NotCountedReason } from '../../review/types.ts';
import { rowsLines } from './rows-block.ts';

// What a count tells of the findings besides their `rows` when it names no problem and no leaf
const NO_NOTES = { problems: new Map<number, Words>(), leafNames: new Map<number, string>() };

// Every reason a count of NULLs is not made, with the words that follow `not counted: ` for a
// finding of `orders.shipped_at` that the target calls `shipped` (so the column the role may not
// read is its full name there), and a finding the server's own sentence is given for; the reasons
// of a count of duplicates are `DUPLICATE_REASONS`
const REASONS: [NotCountedReason, string][] = [
  ['drift', 'production differs from the deployed commit'],
  ['row_security', 'row security shows the role only some rows'],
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

// A finding the gate does not count, which has no `rows`
function dropped(): Finding {
  return found('column-dropped', 'danger', 'email', { type: 'text', virtual: false });
}

// The block of a record whose findings and counts are given (a count by the finding's place), the
// sentences of the failed ones, and the environment; as the lines of a pipe
function blockOf(
  counts: { finding: Finding; rows?: FindingRows }[],
  options: { environment?: string; problems?: ReadonlyMap<number, Words> } = {}
): string[] {
  const record = gateRecordWith({
    findings: counts.map(({ finding }) => finding),
    rows: new Map(counts.flatMap(({ rows }, place) => (rows === undefined ? [] : [[place, rows]]))),
    ...(options.environment === undefined ? {} : { environment: options.environment })
  });

  return render(rowsLines(record, { ...NO_NOTES, problems: options.problems ?? new Map() }), 0)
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
      '  ✗ customers_email_key                                1 value is held by 2 rows: the migration fails unless it changes them first',
      '  ✓ orders_number_key                                  no value is held by two rows (48,310 rows)',
      '  ✗ invoices_number_key (public.bills in production)   3 values are held by 7 rows: the migration fails unless it changes them first',
      '  – tags_slug_key                                      not counted: slug is new in this change'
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
      const lines = render(rowsLines(record, { problems, leafNames }), 0).split('\n');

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
