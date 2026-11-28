// `addedReferences`: which of a head's references its base lacks, matched by name and by nothing
// else (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import { addedReferences } from './added-references.ts';
import type { SnapshotReference } from './types.ts';

// A reference of a column, with the fields a test names and the rest plain: a column type of
// `public.users.id`'s kind unless a test says otherwise
function reference(rest: {
  table?: string;
  columns?: string[];
  name?: string | null;
  kind?: SnapshotReference['kind'];
  schema?: string;
  target?: string[];
}): SnapshotReference {
  return {
    kind: rest.kind ?? 'column_type',
    referrer: {
      schema: 'public',
      table: rest.table ?? 'users',
      columns: rest.columns ?? ['id'],
      name: rest.name ?? null
    },
    target: { schema: rest.schema ?? 'extensions', name: rest.target ?? ['citext'] }
  };
}

describe('addedReferences', () => {
  test('gives nothing when the head holds the base’s references and no other', () => {
    expect(addedReferences([reference({})], [reference({})])).toEqual([]);
  });

  test('gives the head’s references the base lacks, in the head’s order', () => {
    const added = [reference({ table: 'b' }), reference({ table: 'a' })];

    expect(addedReferences([reference({})], [reference({}), ...added])).toEqual(added);
  });

  test('gives nothing for a base that holds more than the head', () => {
    expect(addedReferences([reference({}), reference({ table: 'gone' })], [reference({})])).toEqual(
      []
    );
  });

  test.each([
    ['table', { table: 'people' }],
    ['column', { columns: ['uid'] }],
    ['constraint name', { name: 'renamed' }],
    ['kind', { kind: 'default' as const }],
    ['target schema', { schema: 'auth' }],
    ['target name', { target: ['uuid'] }]
  ])('counts a reference whose %s differs as added', (_field, change) => {
    const base = reference({ name: 'named' });
    const head = reference({ name: 'named', ...change });

    expect(addedReferences([base], [head])).toEqual([head]);
  });

  test('tells a name that runs into the next from two names, as the parts are kept apart', () => {
    const base = reference({ target: ['a', 'bc'] });
    const head = reference({ target: ['ab', 'c'] });

    expect(addedReferences([base], [head])).toEqual([head]);
  });

  test('gives each of two equal references of the head that the base lacks', () => {
    expect(addedReferences([], [reference({}), reference({})])).toEqual([
      reference({}),
      reference({})
    ]);
  });
});
