// `recordReferencesOf`: the head's references in the record's shape, `added` true or false in a
// review (the base is given) and null in a gate (it is not), in the snapshot's order (as of
// 2026-11-28)

import { describe, expect, test } from 'bun:test';

import type { SnapshotReference } from '../snapshot/types.ts';
import { recordReferencesOf } from './references.ts';

// A foreign key of `public.profiles` onto `auth.users (id)`
const KEY: SnapshotReference = {
  kind: 'foreign_key',
  referrer: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
  target: { schema: 'auth', name: ['users', 'id'] }
};

// A column type of `public.profiles.handle` onto `extensions.citext`
const TYPE: SnapshotReference = {
  kind: 'column_type',
  referrer: { schema: 'public', table: 'profiles', columns: ['handle'], name: null },
  target: { schema: 'extensions', name: ['citext'] }
};

describe('recordReferencesOf', () => {
  test('names the referrer `from`, and keeps the kind and the target', () => {
    expect(recordReferencesOf([KEY], [])).toEqual([
      {
        target: { schema: 'auth', name: ['users', 'id'] },
        from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
        kind: 'foreign_key',
        added: true
      }
    ]);
  });

  test('marks a reference the base lacks as added, and one it has as not', () => {
    const marked = recordReferencesOf([KEY, TYPE], [TYPE]);

    expect(marked.map(({ kind, added }) => [kind, added])).toEqual([
      ['foreign_key', true],
      ['column_type', false]
    ]);
  });

  test('keeps the head’s order, whichever are added', () => {
    const marked = recordReferencesOf([TYPE, KEY], [KEY]);

    expect(marked.map(({ kind }) => kind)).toEqual(['column_type', 'foreign_key']);
  });

  test('marks every reference added for a base with none', () => {
    expect(recordReferencesOf([KEY, TYPE], []).map(({ added }) => added)).toEqual([true, true]);
  });

  test('marks none of them added, but all null, for a gate, which is given no base', () => {
    expect(recordReferencesOf([KEY, TYPE]).map(({ added }) => added)).toEqual([null, null]);
  });

  test('is no references for a head with none', () => {
    expect(recordReferencesOf([], [KEY])).toEqual([]);
    expect(recordReferencesOf([])).toEqual([]);
  });
});
