// `referenceItems`: the references as the items of a nested Markdown list, an item for each
// reference, holding the headings above it that no earlier item wrote, so any leading items are a
// list that stands alone; every name in a code span (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import type { RecordReference } from '../review/types.ts';
import { referenceItems } from './references-markdown.ts';

// A reference of `public.<table>.<column>` onto the target given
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

describe('referenceItems', () => {
  test('gives no item for no reference', () => {
    expect(referenceItems([])).toEqual([]);
  });

  test('writes a schema bold with its count, the parts nested under it and the reference last', () => {
    expect(
      referenceItems([
        reference(['auth', 'users', 'id'], ['profiles', ['id'], 'profiles_id_fkey'], 'foreign_key'),
        reference(['extensions', 'citext'], ['profiles', ['handle'], null], 'column_type')
      ]).join('\n')
    ).toBe(
      [
        '- **`auth`** (1)',
        '  - `users`',
        '    - `id`',
        '      - `public.profiles.id`: foreign key `profiles_id_fkey`',
        '- **`extensions`** (1)',
        '  - `citext`',
        '    - `public.profiles.handle`: column type'
      ].join('\n')
    );
  });

  test('gives each reference an item, the headings only in the first item that needs them', () => {
    const items = referenceItems([
      reference(['auth', 'users', 'id'], ['a', ['id'], null], 'default'),
      reference(['auth', 'users', 'id'], ['b', ['id'], null], 'default')
    ]);

    expect(items).toEqual([
      '- **`auth`** (2)\n  - `users`\n    - `id`\n      - `public.a.id`: default',
      '      - `public.b.id`: default'
    ]);
  });

  test('puts a table’s own reference at the part’s depth, before the parts of its columns', () => {
    expect(
      referenceItems([
        reference(['archive', 'events', '(id, at)'], ['n', ['x', 'y'], 'fk'], 'foreign_key'),
        reference(['archive', 'events'], ['events_2026', [], null], 'partition')
      ]).join('\n')
    ).toBe(
      [
        '- **`archive`** (2)',
        '  - `events`',
        '    - `public.events_2026`: partition',
        '    - `(id, at)`',
        '      - `public.n (x, y)`: foreign key `fk`'
      ].join('\n')
    );
  });

  test('writes a name that holds a backtick in a code span it cannot leave', () => {
    const [item] = referenceItems([reference(['we`ird', 'a`b'], ['t', [], 'c`k'], 'check')]);

    expect(item).toBe(
      ['- **``we`ird``** (1)', '  - ``a`b``', '    - `public.t`: check ``c`k``'].join('\n')
    );
  });
});
