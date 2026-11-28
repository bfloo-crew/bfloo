// `referenceGroups`, `referrerName` and `kindOf`: the references grouped by the schema they point
// into and the parts of the target's name, sorted in byte order at every level, and how a referrer
// and a kind are told (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import type { RecordReference } from '../review/types.ts';
import { REFERENCE_KINDS } from '../snapshot/constants.ts';
import { kindOf, referenceGroups, referrerName } from './reference-groups.ts';

// A reference of the given referrer onto `auth.users.id`
function reference(
  from: Partial<RecordReference['from']>,
  kind: RecordReference['kind'] = 'default'
): RecordReference {
  return {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: { schema: 'public', table: 't', columns: [], name: null, ...from },
    kind,
    added: null
  };
}

describe('referrerName', () => {
  test('qualifies a table, a column and a key of several columns', () => {
    expect(referrerName(reference({ table: 'posts' }))).toBe('public.posts');
    expect(referrerName(reference({ table: 'orders', columns: ['user_id'] }))).toBe(
      'public.orders.user_id'
    );
    expect(
      referrerName(reference({ table: 'event_notes', columns: ['event_id', 'event_occurred_at'] }))
    ).toBe('public.event_notes (event_id, event_occurred_at)');
  });

  test('keeps the schema, whatever it is, and a name with a dot as it is', () => {
    expect(referrerName(reference({ schema: 'app', table: 'a.b', columns: ['c d'] }))).toBe(
      'app.a.b.c d'
    );
  });
});

describe('kindOf', () => {
  test.each(REFERENCE_KINDS.map(({ kind, words }) => ({ kind, words })))(
    'says $kind in the words of REFERENCE_KINDS',
    ({ kind, words }) => {
      expect(kindOf(reference({ name: 'n' }, kind)).words).toBe(words);
    }
  );

  test.each(REFERENCE_KINDS.map(({ kind, named }) => ({ kind, name: named ? 'n' : null })))(
    'gives $kind the name $name',
    ({ kind, name }) => {
      expect(kindOf(reference({ name: 'n' }, kind)).name).toBe(name);
    }
  );

  test('throws, a bug, for a kind REFERENCE_KINDS has no row for', () => {
    // The kind is changed at run time, as a typed reference cannot carry one the table lacks
    const invented = Object.assign(reference({}), { kind: 'invented' });

    expect(() => kindOf(invented)).toThrow('invented');
  });
});

describe('referenceGroups', () => {
  test('gives no group for no reference', () => {
    expect(referenceGroups([])).toEqual([]);
  });

  test('counts the references under each schema, at every depth', () => {
    const groups = referenceGroups([
      reference({ table: 'a' }),
      reference({ table: 'b' }),
      { ...reference({ table: 'c' }), target: { schema: 'extensions', name: ['citext'] } }
    ]);

    expect(groups.map(({ schema, count }) => [schema, count])).toEqual([
      ['auth', 2],
      ['extensions', 1]
    ]);
  });

  test('holds a table’s own references on its part, beside the parts of its columns', () => {
    const [group] = referenceGroups([
      { ...reference({ table: 'p' }, 'partition'), target: { schema: 'a', name: ['events'] } },
      {
        ...reference({ table: 'n', columns: ['x', 'y'] }, 'foreign_key'),
        target: { schema: 'a', name: ['events', '(id, at)'] }
      }
    ]);
    const events = group?.children[0];

    expect(events?.name).toBe('events');
    expect(events?.references.map(referrerName)).toEqual(['public.p']);
    expect(events?.children.map((child) => child.name)).toEqual(['(id, at)']);
  });

  test('sorts the schemas, the parts and the references in byte order, not by locale', () => {
    const target = (schema: string, ...name: string[]) => ({ schema, name });
    const groups = referenceGroups([
      { ...reference({ table: 'b' }), target: target('b', 'z') },
      { ...reference({ table: 'b' }), target: target('b', 'Z') },
      { ...reference({ table: 'é' }), target: target('a', 'm') },
      { ...reference({ table: 'z' }), target: target('a', 'm') },
      { ...reference({ table: 'B' }), target: target('a', 'm') },
      { ...reference({ table: 'a' }), target: target('A', 'm') }
    ]);

    expect(groups.map((group) => group.schema)).toEqual(['A', 'a', 'b']);
    expect(groups[2]?.children.map((child) => child.name)).toEqual(['Z', 'z']);
    expect(groups[1]?.children[0]?.references.map(referrerName)).toEqual([
      'public.B',
      'public.z',
      'public.é'
    ]);
  });

  test('puts two kinds of one referrer onto one target in the order of their words', () => {
    const [group] = referenceGroups([
      reference({ table: 't', columns: ['c'] }, 'default'),
      reference({ table: 't', columns: ['c'] }, 'column_type')
    ]);

    expect(group?.children[0]?.children[0]?.references.map((one) => one.kind)).toEqual([
      'column_type',
      'default'
    ]);
  });
});
