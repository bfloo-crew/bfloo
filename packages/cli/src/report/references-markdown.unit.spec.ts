// `referrerWords`, `referenceItems`, `referencesSummary` and `referencesFold`: the references the
// change adds, grouped by what they refer to, each thing referred to written whole in bold code
// once and a line under it for each thing that refers, in words that say what refers; the closed
// dropdown they stand in (as of 2026-11-30)

import { describe, expect, test } from 'bun:test';

import type { RecordReference } from '../review/types.ts';
import { REFERENCE_KINDS } from '../snapshot/constants.ts';
import {
  referenceItems,
  referencesFold,
  referencesSummary,
  referrerWords
} from './references-markdown.ts';

// A reference from `public.<table>` onto the target given
function reference(
  target: [string, ...string[]],
  from: [string, string[], string | null],
  kind: RecordReference['kind']
): RecordReference {
  const [schema, ...name] = target;
  return {
    target: { schema, name },
    from: { schema: 'public', table: from[0], columns: from[1], name: from[2] },
    kind,
    added: true
  };
}

describe('referrerWords', () => {
  // One reference of each of the eleven kinds, and the words that say what refers
  const KINDS: [RecordReference, string][] = [
    [
      reference(
        ['auth', 'users', 'id'],
        ['profiles', ['user_id'], 'profiles_user_id_fkey'],
        'foreign_key'
      ),
      'foreign key `profiles_user_id_fkey` on column `public.profiles.user_id`'
    ],
    [
      reference(['extensions', 'citext'], ['t', ['c'], null], 'column_type'),
      'the type of column `public.t.c`'
    ],
    [
      reference(['auth', 'uid()'], ['t', ['a'], null], 'default'),
      'the default of column `public.t.a`'
    ],
    [
      reference(['auth', 'double(integer)'], ['t', ['g'], null], 'generated_expression'),
      'the generated expression of column `public.t.g`'
    ],
    [
      reference(['auth', 'fold'], ['t', ['tx'], null], 'collation'),
      'the collation of column `public.t.tx`'
    ],
    [
      reference(['auth', 'is_slug(text)'], ['t', [], 't_slug'], 'check'),
      'check `t_slug` on table `public.t`'
    ],
    [
      reference(['extensions', 'gin_trgm_ops'], ['t', [], 't_trgm'], 'index'),
      'index `t_trgm` on table `public.t`'
    ],
    [
      reference(['auth', 'events'], ['events_1', [], null], 'partition'),
      'table `public.events_1`, a partition of it'
    ],
    [
      reference(['auth', 'base'], ['child', [], null], 'inherits'),
      'table `public.child`, which inherits from it'
    ],
    [
      reference(['auth', 'pair'], ['typed', [], null], 'table_type'),
      'table `public.typed`, a table of this type'
    ],
    [
      reference(['util', 'week_start'], ['bookings', [], null], 'depends_on'),
      'table `public.bookings`, which depends on it'
    ]
  ];

  test('has words for each of the eleven kinds, the kinds the snapshot lists', () => {
    expect(KINDS.map(([one]) => one.kind)).toEqual(REFERENCE_KINDS.map((row) => row.kind));
  });

  test.each(KINDS)('says what refers for kind %#', (one, words) => {
    expect(referrerWords(one)).toBe(words);
  });

  test('says columns, with the table and the list, for a foreign key over several', () => {
    expect(
      referrerWords(
        reference(
          ['auth', 'users', '(tenant_id, id)'],
          ['orders', ['b', 'a'], 'orders_b_a_fkey'],
          'foreign_key'
        )
      )
    ).toBe('foreign key `orders_b_a_fkey` on columns `public.orders (b, a)`');
  });

  test('puts every name in a code span that holds it, a backtick in one included', () => {
    expect(referrerWords(reference(['auth', 'x'], ['we`ird', [], 'i`dx'], 'index'))).toBe(
      'index ``i`dx`` on table ``public.we`ird``'
    );
  });
});

describe('referenceItems', () => {
  test('gives no item for no reference', () => {
    expect(referenceItems([])).toEqual([]);
  });

  test('writes the thing referred to whole in bold code once and each referrer under it', () => {
    expect(
      referenceItems([
        reference(['auth', 'users', 'id'], ['profiles', ['id'], 'profiles_id_fkey'], 'foreign_key'),
        reference(['extensions', 'citext'], ['profiles', ['handle'], null], 'column_type')
      ]).join('\n')
    ).toBe(
      [
        '- **`auth.users.id`**',
        '  - foreign key `profiles_id_fkey` on column `public.profiles.id`',
        '- **`extensions.citext`**',
        '  - the type of column `public.profiles.handle`'
      ].join('\n')
    );
  });

  test('gives each reference an item, the heading only in the first item of its target', () => {
    const items = referenceItems([
      reference(['auth', 'users', 'id'], ['a', ['x'], 'a_x_fkey'], 'foreign_key'),
      reference(['auth', 'users', 'id'], ['b', ['y'], 'b_y_fkey'], 'foreign_key')
    ]);

    expect(items).toEqual([
      '- **`auth.users.id`**\n  - foreign key `a_x_fkey` on column `public.a.x`',
      '  - foreign key `b_y_fkey` on column `public.b.y`'
    ]);
  });

  test('sorts the things referred to by their whole name in byte order, and the referrers under one by name', () => {
    const items = referenceItems([
      reference(['extensions', 'citext'], ['t', ['c'], null], 'column_type'),
      reference(['auth', 'users', 'id'], ['z', ['x'], 'z_fkey'], 'foreign_key'),
      reference(['auth', 'users', 'id'], ['a', ['x'], 'a_fkey'], 'foreign_key'),
      reference(['auth', 'uid()'], ['t', ['a'], null], 'default')
    ]).join('\n');

    expect(items.match(/^- \*\*`[^`]+`\*\*$/gm)).toEqual([
      '- **`auth.uid()`**',
      '- **`auth.users.id`**',
      '- **`extensions.citext`**'
    ]);
    expect(items.indexOf('public.a.x')).toBeLessThan(items.indexOf('public.z.x'));
  });

  test('writes a column list after a space and a function with its argument types after a dot', () => {
    const items = referenceItems([
      reference(
        ['auth', 'users', '(tenant_id, id)'],
        ['orders', ['b', 'a'], 'orders_b_a_fkey'],
        'foreign_key'
      ),
      reference(['auth', 'is_slug(text)'], ['t', [], 't_slug'], 'check')
    ]).join('\n');

    expect(items).toContain('- **`auth.is_slug(text)`**');
    expect(items).toContain('- **`auth.users (tenant_id, id)`**');
  });

  test('puts the whole name in a code span that holds it', () => {
    const [first] = referenceItems([reference(['we`ird', 'x'], ['t', [], null], 'depends_on')]);

    expect(first?.split('\n')[0]).toBe('- **``we`ird.x``**');
  });
});

describe('referencesSummary', () => {
  test('says how many references the change adds and how many more are unchanged', () => {
    expect(referencesSummary(2, 18)).toBe(
      '2 new references into schemas not compared, 18 more unchanged'
    );
  });

  test('says only the new ones when none is unchanged, and the singular for one', () => {
    expect(referencesSummary(1, 0)).toBe('1 new reference into schemas not compared');
    expect(referencesSummary(10, 0)).toBe('10 new references into schemas not compared');
  });
});

describe('referencesFold', () => {
  // The two references of the prototype's first example, as items
  const items = referenceItems([
    reference(['auth', 'users', 'id'], ['profiles', ['id'], 'profiles_id_fkey'], 'foreign_key'),
    reference(['extensions', 'citext'], ['profiles', ['handle'], null], 'column_type')
  ]);

  test('draws no dropdown when the change adds none', () => {
    expect(referencesFold([], 5, 0)).toEqual([]);
  });

  test('draws a closed dropdown whose closed line counts, and the list under it', () => {
    expect(referencesFold(items, 18, 2)).toEqual([
      '<details>',
      '<summary>2 new references into schemas not compared, 18 more unchanged</summary>',
      '',
      '- **`auth.users.id`**',
      '  - foreign key `profiles_id_fkey` on column `public.profiles.id`',
      '- **`extensions.citext`**',
      '  - the type of column `public.profiles.handle`',
      '',
      '</details>',
      ''
    ]);
  });

  test('keeps the first items when cut and ends the list with the line that counts the rest', () => {
    const lines = referencesFold(items, 0, 1);

    expect(lines[1]).toBe('<summary>2 new references into schemas not compared</summary>');
    expect(lines.slice(3, -3)).toEqual([
      '- **`auth.users.id`**',
      '  - foreign key `profiles_id_fkey` on column `public.profiles.id`',
      "- and 1 more, in this run's job summary"
    ]);
  });

  test('links the closing line to the run when its address is given', () => {
    const lines = referencesFold(items, 0, 0, 'https://github.com/o/r/actions/runs/7');

    expect(lines.slice(3, -3)).toEqual([
      "- and 2 more, in [this run's job summary](https://github.com/o/r/actions/runs/7)"
    ]);
  });

  test('keeps the closed line’s count whole when every item is cut', () => {
    expect(referencesFold(items, 18, 0)[1]).toBe(
      '<summary>2 new references into schemas not compared, 18 more unchanged</summary>'
    );
  });
});
