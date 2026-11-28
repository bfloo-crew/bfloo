// `gateReferencesLines` and `reviewReferencesLines`: the heading with its counts in its three
// forms, the tree of each schema the references point into (a table's own reference before its
// columns, a key of several columns as one node, every kind of reference, a sort at every level,
// the counts) and that nothing is ever cut (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import { indented } from '../output/layout.ts';
import { render } from '../output/terminal.ts';
import type { RecordReference } from '../review/types.ts';
import type { ReferenceKind } from '../snapshot/types.ts';
import { gateReferencesLines, reviewReferencesLines } from './references-lines.ts';

// A reference: the target as a schema and the parts of its name, the referrer as its schema, table,
// columns and constraint or index name (`null` for none), how it refers, and whether it is added
function reference(
  target: [string, ...string[]],
  from: [string, string, string[], string | null],
  kind: ReferenceKind,
  added: boolean | null = null
): RecordReference {
  const [schema, ...name] = target;
  return {
    target: { schema, name },
    from: { schema: from[0], table: from[1], columns: from[2], name: from[3] },
    kind,
    added
  };
}

// Lines as the footer shows them, moved in two spaces, in a pipe
function shown(lines: ReturnType<typeof gateReferencesLines>, colours: 0 | 16 = 0): string[] {
  return render(
    lines.map((line) => indented(line, 2)),
    colours
  )
    .split('\n')
    .slice(0, -1);
}

// The prototype's case of the tree at its edges: a partition before the columns of its table, a key
// of two columns, an index, a check and a generated column, each under the schema it points into
const EDGES: RecordReference[] = [
  reference(['util', 'slugify(text)'], ['public', 'posts', ['slug'], null], 'generated_expression'),
  reference(['archive', 'events'], ['public', 'events_2026', [], null], 'partition'),
  reference(['util', 'is_slug(text)'], ['public', 'posts', [], 'posts_slug_check'], 'check'),
  reference(
    ['archive', 'events', '(id, occurred_at)'],
    ['public', 'event_notes', ['event_id', 'event_occurred_at'], 'event_notes_event_fkey'],
    'foreign_key'
  ),
  reference(
    ['extensions', 'gin_trgm_ops'],
    ['public', 'profiles', [], 'profiles_handle_trgm_idx'],
    'index'
  )
];

describe('gateReferencesLines', () => {
  test('says nothing for no reference', () => {
    expect(gateReferencesLines([])).toEqual([]);
  });

  test('draws the tree at its edges: a partition before the columns, a key of two columns as one node', () => {
    expect(shown(gateReferencesLines(EDGES))).toEqual([
      '  References not checked (5), as their schemas are not compared:',
      '    archive (2)',
      '    └─ events',
      '       ├─ public.events_2026   partition',
      '       └─ (id, occurred_at)',
      '          └─ public.event_notes (event_id, event_occurred_at)   foreign key event_notes_event_fkey',
      '',
      '    extensions (1)',
      '    └─ gin_trgm_ops',
      '       └─ public.profiles   index profiles_handle_trgm_idx',
      '',
      '    util (2)',
      '    ├─ is_slug(text)',
      '    │  └─ public.posts   check posts_slug_check',
      '    └─ slugify(text)',
      '       └─ public.posts.slug   generated expression'
    ]);
  });

  test('sorts the schemas, the parts and the references by name in byte order', () => {
    const lines = shown(
      gateReferencesLines([
        reference(['b', 'z'], ['public', 'a', ['x'], null], 'column_type'),
        reference(['b', 'Z'], ['public', 'a', ['y'], null], 'column_type'),
        reference(['a', 'm'], ['public', 'b', ['id'], null], 'default'),
        reference(['a', 'm'], ['public', 'a', ['id'], null], 'default'),
        reference(['a', 'm'], ['public', 'a', ['Id'], null], 'default')
      ])
    );

    expect(lines).toEqual([
      '  References not checked (5), as their schemas are not compared:',
      '    a (3)',
      '    └─ m',
      '       ├─ public.a.Id   default',
      '       ├─ public.a.id   default',
      '       └─ public.b.id   default',
      '',
      '    b (2)',
      '    ├─ Z',
      '    │  └─ public.a.y   column type',
      '    └─ z',
      '       └─ public.a.x   column type'
    ]);
  });

  test('says every kind’s words, the name of a named kind in bold and the others plain', () => {
    const lines = shown(
      gateReferencesLines([
        reference(['s', 't'], ['public', 'a', ['c'], 'fk'], 'foreign_key'),
        reference(['s', 't'], ['public', 'b', ['c'], null], 'collation'),
        reference(['s', 't'], ['public', 'c', [], null], 'inherits'),
        reference(['s', 't'], ['public', 'd', [], null], 'table_type'),
        reference(['s', 't'], ['public', 'e', [], null], 'depends_on')
      ])
    );

    expect(lines.slice(3)).toEqual([
      '       ├─ public.a.c   foreign key fk',
      '       ├─ public.b.c   collation',
      '       ├─ public.c     inherits',
      '       ├─ public.d     table type',
      '       └─ public.e     depends on it'
    ]);
  });

  test('draws only the heading dim: names bold, branches dim, the words plain', () => {
    const lines = shown(gateReferencesLines(EDGES.slice(1, 2)), 16);

    expect(lines).toEqual([
      '  \x1b[2mReferences not checked (1), as their schemas are not compared:\x1b[22m',
      '    \x1b[1marchive\x1b[22m (1)',
      '    \x1b[2m└─ \x1b[22m\x1b[1mevents\x1b[22m',
      '    \x1b[2m   └─ \x1b[22m\x1b[1mpublic.events_2026\x1b[22m   partition'
    ]);
  });

  test('never cuts the tree, whatever the number of references', () => {
    const many = Array.from({ length: 300 }, (_, n) =>
      reference(
        ['auth', 'users', 'id'],
        ['public', `t${String(n).padStart(3, '0')}`, ['id'], null],
        'default'
      )
    );
    const lines = shown(gateReferencesLines(many));

    expect(lines).toHaveLength(1 + 1 + 2 + 300);
    expect(lines[1]).toBe('    auth (300)');
    expect(lines.join('\n')).not.toContain('more');
  });

  test('keeps every word of a long line on a narrow terminal', () => {
    const lines = render(
      gateReferencesLines(EDGES.slice(3, 4)).map((line) => indented(line, 2)),
      0,
      60
    );

    expect(lines.replace(/\s+/g, ' ')).toContain(
      'public.event_notes (event_id, event_occurred_at) foreign key event_notes_event_fkey'
    );
  });
});

describe('reviewReferencesLines', () => {
  const added = (n: number): RecordReference[] =>
    Array.from({ length: n }, (_, at) =>
      reference(['auth', 'users', 'id'], ['public', `added${at}`, ['id'], null], 'default', true)
    );
  const unchanged = (n: number): RecordReference[] =>
    Array.from({ length: n }, (_, at) =>
      reference(['auth', 'users', 'id'], ['public', `old${at}`, ['id'], null], 'default', false)
    );

  test('says nothing for no reference at all', () => {
    expect(reviewReferencesLines([])).toEqual([]);
  });

  test('says what the change adds and what it leaves unchanged, and draws the added ones', () => {
    expect(shown(reviewReferencesLines([...added(2), ...unchanged(18)]))).toEqual([
      '  References not checked, as their schemas are not compared: 2 this change adds, 18 more unchanged',
      '    auth (2)',
      '    └─ users',
      '       └─ id',
      '          ├─ public.added0.id   default',
      '          └─ public.added1.id   default'
    ]);
  });

  test('drops the unchanged part when there is none', () => {
    const lines = shown(reviewReferencesLines(added(2)));

    expect(lines[0]).toBe(
      '  References not checked, as their schemas are not compared: 2 this change adds'
    );
    expect(lines).toHaveLength(6);
  });

  test('says the unchanged ones alone, with no tree, when the change adds none', () => {
    expect(shown(reviewReferencesLines(unchanged(20)))).toEqual([
      '  References not checked, as their schemas are not compared: 20 unchanged'
    ]);
  });

  test('counts a reference by whether it is added, never by its schema', () => {
    const lines = shown(
      reviewReferencesLines([
        reference(['auth', 'users', 'id'], ['public', 'a', ['id'], null], 'default', true),
        reference(['extensions', 'citext'], ['public', 'a', ['h'], null], 'column_type', false)
      ])
    );

    expect(lines[0]).toEndWith('1 this change adds, 1 more unchanged');
    expect(lines.join('\n')).not.toContain('extensions');
  });
});
