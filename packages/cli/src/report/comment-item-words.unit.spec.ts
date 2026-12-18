// `findingWords`, `changeWords` and `marksIn`: the sentence of an item of the comment for every
// kind of thing it can be about (a table, a partition, a column, a constraint, an index, an enum
// type and its labels), its names in bold code and without their schema, what a dropped table or
// column takes with it, and the group a change is in

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import type { Finding } from '../findings/types.ts';
import {
  at,
  CHANGES,
  column,
  constraint,
  enumAt,
  FINDINGS,
  found,
  foundConstraint,
  foundEnum,
  foundIndex,
  indexOf,
  recordChangeFor,
  recordOf
} from '../review/review.fixtures.ts';
import type { RecordFinding } from '../review/types.ts';
import { changeWords, findingWords, marksIn } from './comment-item-words.ts';

// A finding as a record holds it, with the changes it takes in
function recorded(finding: Finding, changes: Change[] = finding.changes): RecordFinding {
  const [one] = recordOf({ findings: [{ ...finding, changes }] }).findings;
  if (one === undefined) throw new Error('the record has no finding');
  return one;
}

// The sentence of a finding
function sentenceOf(finding: Finding, changes?: Change[]): string {
  return findingWords(recorded(finding, changes)).sentence;
}

describe('marksIn', () => {
  test('shows a table of the schema without it, and a table of another schema with it', () => {
    const marks = marksIn('trading');

    expect(marks.table(at('orders', 'trading'))).toBe('`orders`');
    expect(marks.table(at('prices', 'market'))).toBe('`market.prices`');
    expect(marks.table(at('users'))).toBe('`users`');
  });

  test('shows a table of the schema public without it whichever schema the item is in', () => {
    expect(marksIn('public').table(at('users'))).toBe('`users`');
  });

  test('shows a name that holds a dot in double quotes, in one code span', () => {
    expect(marksIn('audit').table(at('a.b', 'audit'))).toBe('`"a.b"`');
  });

  test('shows a name, a type and a definition in code spans', () => {
    const marks = marksIn('public');

    expect(marks.text('integer')).toBe('`integer`');
    expect(marks.definition('UNIQUE (email)')).toBe('`UNIQUE (email)`');
  });

  test('shows a printed text and a definition with their line breaks written out', () => {
    const marks = marksIn('public');

    expect(marks.printed('CASE\n  WHEN a THEN 1 END')).toBe('`CASE\\n  WHEN a THEN 1 END`');
    expect(marks.definition('CHECK (a\n  > 0)')).toBe('`CHECK (a\\n  > 0)`');
  });
});

describe('findingWords', () => {
  test('tells a column with its table and no schema, in bold, and the schema apart', () => {
    expect(
      findingWords(
        recorded(
          found(
            'column-dropped',
            'danger',
            'note',
            { type: 'text', virtual: false },
            at('orders', 'trading')
          )
        )
      )
    ).toEqual({
      schema: 'trading',
      sentence: 'Column **`orders.note`** dropped: its data is lost.'
    });
  });

  test('tells a table dropped, the schema public as the schema of the item', () => {
    expect(findingWords(recorded(FINDINGS['table-dropped']))).toEqual({
      schema: 'public',
      sentence: 'Table **`users`** dropped: its data is lost.'
    });
  });

  test('tells a table of another schema without the schema', () => {
    expect(
      sentenceOf(found('table-dropped', 'danger', null, { kind: 'table' }, at('candles', 'market')))
    ).toBe('Table **`candles`** dropped: its data is lost.');
  });

  test('tells a partition dropped as a partition of its parent, from the removal the finding takes in', () => {
    const removal: Change = {
      type: 'table-removed',
      table: at('ticks_2026_10'),
      tableKind: 'table',
      parent: at('ticks')
    };

    expect(
      sentenceOf(found('table-dropped', 'danger', null, { kind: 'table' }, at('ticks_2026_10')), [
        removal
      ])
    ).toBe('Partition **`ticks_2026_10`** of `ticks` dropped: its data is lost.');
  });

  test('tells a table dropped as a table when the removal it takes in has no parent, or is another table’s', () => {
    const plain: Change = { type: 'table-removed', table: at('users'), tableKind: 'table' };
    const other: Change = {
      type: 'table-removed',
      table: at('ticks_2026_10'),
      tableKind: 'table',
      parent: at('ticks')
    };

    expect(sentenceOf(FINDINGS['table-dropped'], [plain])).toBe(
      'Table **`users`** dropped: its data is lost.'
    );
    expect(sentenceOf(FINDINGS['table-dropped'], [other])).toBe(
      'Table **`users`** dropped: its data is lost.'
    );
  });

  test('tells a table renamed from its earlier name', () => {
    expect(sentenceOf(FINDINGS['table-renamed'])).toBe(
      'Table **`people`** renamed from `users`: code that still uses the old name fails.'
    );
  });

  test('tells the column’s facts after its name', () => {
    expect(sentenceOf(FINDINGS['type-changed'])).toBe(
      'Column **`users.id`** type changes from `integer` to `bigint`: PostgreSQL rewrites the table under a full lock.'
    );
  });

  test('tells a column of a table whose name holds a dot with the name quoted', () => {
    expect(
      sentenceOf(
        found('column-dropped', 'danger', 'c', { type: 'text', virtual: false }, at('a.b'))
      )
    ).toStartWith('Column **`"a.b".c`** dropped');
  });

  test('tells a column whose own name holds a dot with the column’s name quoted', () => {
    expect(
      sentenceOf(
        found('column-dropped', 'danger', 'e.f', { type: 'text', virtual: false }, at('users'))
      )
    ).toStartWith('Column **`users."e.f"`** dropped');
  });

  test('tells a partition’s bounds as a partition of its parent', () => {
    expect(
      sentenceOf(
        found(
          'partition-bound-changed',
          'warning',
          null,
          {
            parentNamespace: 'market',
            parentName: 'ticks',
            before: "FOR VALUES FROM ('2026-11-01') TO ('2026-12-01')",
            after: "FOR VALUES FROM ('2026-11-01') TO ('2026-11-16')"
          },
          at('ticks_2026_11', 'market')
        )
      )
    ).toBe(
      "Partition **`ticks_2026_11`** of `ticks` changes its bounds from `FOR VALUES FROM ('2026-11-01') TO ('2026-12-01')` to `FOR VALUES FROM ('2026-11-01') TO ('2026-11-16')`: the migration fails if a row does not fit the new bounds."
    );
  });

  test('tells a partition attached and detached as a partition, the parent named by its schema when it is another', () => {
    expect(sentenceOf(FINDINGS['partition-attached'])).toBe(
      'Partition **`events_2026`** attached to `events` as a partition `FOR VALUES FROM (1) TO (10)`: the migration fails if a row does not fit, and the table is locked while its rows are checked unless a check constraint already proves they fit.'
    );
    expect(
      sentenceOf(
        found(
          'partition-detached',
          'warning',
          null,
          { parentNamespace: 'archive', parentName: 'events' },
          at('events_2026', 'market')
        )
      )
    ).toBe(
      'Partition **`events_2026`** detached from `archive.events`: its rows stay here and are no longer in `archive.events`.'
    );
  });

  test('tells an enum type’s label with the label after the type', () => {
    expect(
      sentenceOf(
        foundEnum('enum-label-removed', 'danger', { label: 'new' }, enumAt('order_status', 'ref'))
      )
    ).toBe(
      'Enum type **`order_status`** label `new` removed: the migration fails if any row still holds it.'
    );
    expect(sentenceOf(FINDINGS['enum-label-renamed'])).toBe(
      'Enum type **`status`** label `Flea bites` renamed from `Flea bite`: code that still writes the old label fails.'
    );
  });

  test('tells an enum type itself without a label', () => {
    expect(sentenceOf(FINDINGS['enum-labels-reordered'])).toBe(
      'Enum type **`status`** labels change order: comparisons and ORDER BY on it follow the new order.'
    );
    expect(sentenceOf(FINDINGS['enum-renamed'])).toBe(
      'Enum type **`status`** renamed from `state`: code that still uses the old name fails.'
    );
  });

  test('tells a NOT NULL on a new column as added, and on an existing one as gotten', () => {
    const plain = { expression: null };
    const orders = at('orders', 'trading');
    const added = (name: string): Change => ({
      type: 'column-added',
      table: orders,
      column: column(name, 'text')
    });
    const changed: Change = {
      type: 'column-changed',
      table: orders,
      column: { name: 'channel' },
      fields: { notNull: { before: false, after: true } }
    };

    // A new column: its change is a column added
    expect(
      sentenceOf(found('not-null-added', 'danger', 'channel', plain, orders), [added('channel')])
    ).toBe(
      'Column **`orders.channel`** added as NOT NULL without a default: the migration fails if `orders` has any row, unless it fills the column itself.'
    );
    expect(
      sentenceOf(found('not-null-added', 'danger', 'total', { expression: '(a + 1)' }, orders), [
        added('total')
      ])
    ).toBe(
      'Column **`orders.total`** added as NOT NULL, computed from `(a + 1)`: the migration fails if any row computes NULL.'
    );

    // An existing column: its change is a column changed
    expect(sentenceOf(found('not-null-added', 'danger', 'channel', plain, orders), [changed])).toBe(
      'Column **`orders.channel`** gets NOT NULL: the migration fails if any row holds NULL.'
    );
  });

  test('tells a NOT NULL NOT VALID on a new column as added, and on an existing one as gotten', () => {
    const notValid = found('not-null-added-not-valid', 'note', 'channel', { expression: null });

    expect(sentenceOf(notValid, [CHANGES['column-added']])).toStartWith(
      'Column **`users.channel`** added as NOT NULL NOT VALID without a default: '
    );
    expect(sentenceOf(notValid, [CHANGES['column-changed']])).toStartWith(
      'Column **`users.channel`** gets NOT NULL NOT VALID: '
    );
  });

  test('tells an index with its kind, its name and its table', () => {
    expect(
      sentenceOf(
        foundIndex('index-added', 'note', { unique: false }, 'fills_idx', at('fills', 'trading'))
      )
    ).toBe(
      'Index **`fills_idx`** on `fills` added: if it is not built CONCURRENTLY, writes to `fills` wait until it is done.'
    );
    expect(
      sentenceOf(
        foundIndex(
          'unique-index-added',
          'warning',
          {},
          'candles_instrument_id_open_time_idx',
          at('candles', 'market')
        )
      )
    ).toBe(
      'Unique index **`candles_instrument_id_open_time_idx`** on `candles` added: the migration fails if two rows share a value. If it is not built CONCURRENTLY, writes to `candles` wait until it is done.'
    );
    expect(sentenceOf(FINDINGS['index-replaced'])).toStartWith(
      'Index **`i`** on `users` changes from '
    );
  });

  test('tells a constraint with its kind, its name and its table', () => {
    expect(
      sentenceOf(
        foundConstraint(
          'constraint-removed',
          'warning',
          { kind: 'foreign-key' },
          'orders_user_fkey',
          at('orders')
        )
      )
    ).toBe(
      'Foreign key **`orders_user_fkey`** on `orders` removed: the database no longer enforces it.'
    );
    expect(sentenceOf(FINDINGS['constraint-added'])).toStartWith(
      'Unique constraint **`c`** on `users` added: '
    );
    expect(sentenceOf(FINDINGS['constraint-made-again'])).toStartWith(
      'Unique constraint **`c`** on `users` dropped and added again under a new name, the same rule (it was `b`). '
    );
  });

  test('tells a constraint of a primary key by its kind', () => {
    expect(
      sentenceOf(
        foundConstraint('constraint-removed', 'warning', { kind: 'primary-key' }, 'users_pkey')
      )
    ).toStartWith('Primary key **`users_pkey`** on `users` removed');
  });

  test.each(Object.values(FINDINGS))('ends the sentence of $code with one stop', (finding) => {
    expect(sentenceOf(finding)).toMatch(/[^.]\.$/);
  });

  test.each(Object.values(FINDINGS))(
    'tells $code with its object’s name in bold code and no schema prefix',
    (finding) => {
      const sentence = sentenceOf(finding);

      expect(sentence).toMatch(/^[A-Z][a-z]+( [a-z]+)? \*\*`[^`]+`\*\*/);
      expect(sentence).not.toContain('**`public.');
      expect(sentence).not.toContain('on `public.');
    }
  );

  test('names the key and the index that go with a column dropped, after dropped', () => {
    const column = CHANGES['column-removed'];
    const index = recordChangeFor({
      type: 'index-removed',
      table: at('users'),
      index: indexOf('users_email_idx', 'CREATE INDEX users_email_idx ON public.users (email)')
    });
    const key = recordChangeFor({
      type: 'constraint-removed',
      table: at('users'),
      constraint: constraint('users_email_key', 'UNIQUE (email)')
    });

    expect(sentenceOf(FINDINGS['column-dropped'], [column, index, key])).toBe(
      'Column **`users.email`** dropped, with its index `users_email_idx` and its unique constraint `users_email_key`: its data is lost.'
    );
  });

  test('names a unique index and a primary key a table dropped takes with it', () => {
    const table = CHANGES['table-removed'];
    const unique = {
      type: 'index-removed',
      table: at('users'),
      index: indexOf('users_name_key', 'CREATE UNIQUE INDEX users_name_key ON users (name)', {
        unique: true
      })
    } satisfies Change;
    const key = {
      type: 'constraint-removed',
      table: at('users'),
      constraint: constraint('users_pkey', 'PRIMARY KEY (id)', { kind: 'primary-key' })
    } satisfies Change;

    expect(sentenceOf(FINDINGS['table-dropped'], [table, unique, key])).toBe(
      'Table **`users`** dropped, with its unique index `users_name_key` and its primary key `users_pkey`: its data is lost.'
    );
  });

  test('names a foreign key of another table that points at what is dropped', () => {
    const column = CHANGES['column-removed'];
    const own = {
      type: 'index-removed',
      table: at('users'),
      index: indexOf('users_email_idx', 'CREATE INDEX users_email_idx ON users (email)')
    } satisfies Change;
    const other = {
      type: 'constraint-removed',
      table: at('fills', 'trading'),
      constraint: constraint('fills_user_fkey', 'FOREIGN KEY (user_id) REFERENCES users(id)', {
        kind: 'foreign-key'
      })
    } satisfies Change;

    expect(sentenceOf(FINDINGS['column-dropped'], [column, own, other])).toBe(
      'Column **`users.email`** dropped, with its index `users_email_idx` and the foreign key `fills_user_fkey` of `trading.fills` that points at it: its data is lost.'
    );
  });

  test('names three things a drop takes with it as a list with commas and and', () => {
    const changes: Change[] = [
      CHANGES['column-removed'],
      ...['a', 'b', 'c'].map((name): Change => ({
        type: 'index-removed',
        table: at('users'),
        index: indexOf(`${name}_idx`, `CREATE INDEX ${name}_idx ON users (${name})`)
      }))
    ];

    expect(sentenceOf(FINDINGS['column-dropped'], changes)).toContain(
      'dropped, with its index `a_idx`, its index `b_idx` and its index `c_idx`: its data is lost.'
    );
  });

  test('tells nothing of the keys and indexes in the changes of a finding that is no drop', () => {
    const index = CHANGES['index-removed'];

    expect(sentenceOf(FINDINGS['column-renamed'], [CHANGES['column-renamed'], index])).toBe(
      'Column **`users.name`** renamed from `full_name`: code that still uses the old name fails.'
    );
  });

  test('tells a partitioned table dropped with its partitions, and still as a table', () => {
    const table = at('events');
    const partitions = [at('events_2026'), at('events_2027')];
    const removal: Change = { type: 'table-removed', table, tableKind: 'partitioned' };
    const inPartition: Change = {
      type: 'table-removed',
      table: at('events_2026'),
      tableKind: 'table',
      parent: table
    };
    const host = { ...found('table-dropped', 'danger', null, {}, table), partitions };

    expect(sentenceOf(host, [removal, inPartition])).toBe(
      'Table **`events`** dropped with its 2 partitions: its data is lost.'
    );
  });

  test('puts what a partitioned table’s drop takes in after its partitions, never a partition’s own', () => {
    const table = at('events');
    const partitions = [at('events_2026')];
    const own = {
      type: 'constraint-removed',
      table,
      constraint: constraint('events_pkey', 'PRIMARY KEY (id)', { kind: 'primary-key' })
    } satisfies Change;
    const inPartition = {
      type: 'constraint-removed',
      table: at('events_2026'),
      constraint: constraint('events_2026_pkey', 'PRIMARY KEY (id)', { kind: 'primary-key' })
    } satisfies Change;
    const partitionIndex = {
      type: 'index-removed',
      table: at('events_2026'),
      index: indexOf('events_2026_idx', 'CREATE INDEX events_2026_idx ON events_2026 (a)')
    } satisfies Change;
    const other = {
      type: 'constraint-removed',
      table: at('fills'),
      constraint: constraint('fills_fkey', 'FOREIGN KEY (e) REFERENCES events(id)', {
        kind: 'foreign-key'
      })
    } satisfies Change;
    const host = { ...found('table-dropped', 'danger', null, {}, table), partitions };

    expect(sentenceOf(host, [own, inPartition, partitionIndex, other])).toBe(
      'Table **`events`** dropped with its 1 partition, with its primary key `events_pkey` and the foreign key `fills_fkey` of `fills` that points at it: its data is lost.'
    );
  });

  test('tells a partition dropped alone as a partition, and a column with partitions as a column', () => {
    const removal: Change = {
      type: 'table-removed',
      table: at('orders_old'),
      tableKind: 'table',
      parent: at('orders')
    };
    const alone = found('table-dropped', 'danger', null, {}, at('orders_old'));
    const column = {
      ...found('column-dropped', 'danger', 'payload', {}, at('orders')),
      partitions: [at('orders_eu')]
    };

    expect(sentenceOf(alone, [removal])).toBe(
      'Partition **`orders_old`** of `orders` dropped: its data is lost.'
    );
    expect(sentenceOf(column)).toBe('Column **`orders.payload`** dropped: its data is lost.');
  });

  test('keeps a hostile name in one code span on one line', () => {
    const hostile = 'a`b</details>|c\n# @octocat';
    const sentence = sentenceOf(
      found('column-dropped', 'danger', hostile, { type: 'text' }, at('t'))
    );

    expect(sentence.split('\n')).toHaveLength(1);
    expect(sentence).toContain('**``t.a`b</details>|c\\n# @octocat``**');
  });
});

describe('changeWords', () => {
  test('tells a table added, in the Added group', () => {
    expect(changeWords(recordChangeFor(CHANGES['table-added']))).toEqual({
      schema: 'public',
      sentence: 'Table **`users`** added.',
      group: 'added'
    });
  });

  test('tells a table removed in Removed and a partitioned table by its kind', () => {
    expect(changeWords(recordChangeFor(CHANGES['table-removed']))).toEqual({
      schema: 'public',
      sentence: 'Partitioned table **`events`** removed.',
      group: 'removed'
    });
  });

  test('tells a partition added or removed as a partition of its parent, in the parent’s schema or another', () => {
    const added = changeWords(
      recordChangeFor({
        type: 'table-added',
        table: at('ticks_2026_11'),
        tableKind: 'table',
        parent: at('ticks')
      })
    );
    const removed = changeWords(
      recordChangeFor({
        type: 'table-removed',
        table: at('ticks_2026_10'),
        tableKind: 'table',
        parent: at('ticks', 'market')
      })
    );

    expect(added).toEqual({
      schema: 'public',
      sentence: 'Partition **`ticks_2026_11`** of `ticks` added.',
      group: 'added'
    });
    expect(removed).toEqual({
      schema: 'public',
      sentence: 'Partition **`ticks_2026_10`** of `market.ticks` removed.',
      group: 'removed'
    });
  });

  test('tells a partition that is partitioned itself as a partition too, never as a table', () => {
    const { sentence } = changeWords(
      recordChangeFor({
        type: 'table-added',
        table: at('ticks_2026'),
        tableKind: 'partitioned',
        parent: at('ticks')
      })
    );

    expect(sentence).toBe('Partition **`ticks_2026`** of `ticks` added.');
  });

  test('tells a table that is no partition as a table, whatever the change’s other fields', () => {
    expect(changeWords(recordChangeFor(CHANGES['table-added'])).sentence).toBe(
      'Table **`users`** added.'
    );
  });

  test('tells a column added with its traits and no schema', () => {
    const { sentence, group } = changeWords(
      recordChangeFor({
        type: 'column-added',
        table: at('trades', 'market'),
        column: column('maker_side', 'ref.side')
      })
    );

    expect(group).toBe('added');
    expect(sentence).toStartWith('Column **`trades.maker_side`** added (');
  });

  test('tells a column removed and a column changed in their groups', () => {
    expect(changeWords(recordChangeFor(CHANGES['column-removed']))).toMatchObject({
      sentence: 'Column **`users.email`** removed.',
      group: 'removed'
    });
    expect(changeWords(recordChangeFor(CHANGES['column-changed']))).toMatchObject({
      sentence: expect.stringMatching(/^Column \*\*`users\.id`\*\* type changed: /),
      group: 'changed'
    });
  });

  test('tells a table renamed or moved in Changed, under the schema it is in after', () => {
    expect(changeWords(recordChangeFor(CHANGES['table-renamed']))).toEqual({
      schema: 'public',
      sentence: 'Table **`people`** renamed from `users`.',
      group: 'changed'
    });
    expect(changeWords(recordChangeFor(CHANGES['table-moved']))).toEqual({
      schema: 'audit',
      sentence: 'Table **`users`** moved from `users`.',
      group: 'changed'
    });
  });

  test('tells a partition attached, detached and with other bounds as a partition', () => {
    expect(changeWords(recordChangeFor(CHANGES['partition-attached'])).sentence).toBe(
      'Partition **`events_2026`** attached to `events` as a partition `FOR VALUES FROM (1) TO (10)`.'
    );
    expect(changeWords(recordChangeFor(CHANGES['partition-detached'])).sentence).toBe(
      'Partition **`events_2026`** detached from `events`: it is a table of its own now.'
    );
    expect(changeWords(recordChangeFor(CHANGES['partition-bound-changed'])).sentence).toBe(
      'Partition **`events_2026`** of `events` changes its bounds from `FOR VALUES FROM (1) TO (10)` to `FOR VALUES FROM (1) TO (20)`.'
    );
  });

  test('tells an enum type added with its labels and a label added after another', () => {
    expect(changeWords(recordChangeFor(CHANGES['enum-added'])).sentence).toStartWith(
      'Enum type **`status`** added with '
    );
    expect(changeWords(recordChangeFor(CHANGES['enum-label-added'])).sentence).toBe(
      'Enum type **`status`** label `NO_SHOW` added after `NEW`.'
    );
    expect(changeWords(recordChangeFor(CHANGES['enum-label-removed']))).toMatchObject({
      sentence: 'Enum type **`status`** label `ARCHIVED` removed.',
      group: 'removed'
    });
  });

  test('tells a constraint and an index with their kind, name and table', () => {
    expect(changeWords(recordChangeFor(CHANGES['constraint-added']))).toMatchObject({
      sentence: expect.stringMatching(/^Foreign key \*\*`pet_clinic_fkey`\*\* on `pet` added/),
      group: 'added'
    });
    expect(changeWords(recordChangeFor(CHANGES['constraint-renamed'])).sentence).toBe(
      'Constraint **`pet_clinic_fkey`** on `pet` renamed from `pet_fk`.'
    );
    expect(changeWords(recordChangeFor(CHANGES['index-removed']))).toMatchObject({
      sentence: 'Unique index **`pet_name_key`** on `pet` removed.',
      group: 'removed'
    });
    expect(changeWords(recordChangeFor(CHANGES['index-renamed'])).sentence).toBe(
      'Index **`pet_code_idx`** on `pet` renamed from `pet_sku_idx`.'
    );
  });

  test.each(Object.values(CHANGES))(
    'tells the change $type as one sentence with a stop',
    (change) => {
      const { sentence, schema, group } = changeWords(recordChangeFor(change));

      expect(sentence).toMatch(/^[A-Z][a-z]+( [a-z]+)? \*\*`[^`]+`\*\* .+\.$/);
      expect(sentence.split('\n')).toHaveLength(1);
      expect(['added', 'removed', 'changed']).toContain(group);
      expect(schema).not.toBe('');
    }
  );

  test('puts a change in the group its sign gives', () => {
    const groups = Object.values(CHANGES).map(
      (change) => `${change.type}:${changeWords(recordChangeFor(change)).group}`
    );

    expect(groups).toContain('table-added:added');
    expect(groups).toContain('column-removed:removed');
    expect(groups).toContain('constraint-changed:changed');
    expect(groups).toContain('enum-labels-reordered:changed');
  });
});
