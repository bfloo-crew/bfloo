// The SQL of an enum type made again, for a label dropped or the labels reordered: which columns
// move to the new type and under which name, and when it cannot be written

import { describe, expect, test } from 'bun:test';

import type { EnumLabelRemoved } from '../diff/types.ts';
import { changeSql } from './change-sql.ts';
import { CANNOT_WRITE } from './constants.ts';
import { enumAt } from './review.fixtures.ts';
import { columnOf, contextOf, enumOf, snapshotOf, tableOf } from './sql.fixtures.ts';

// A label dropped from `public.status`
const REMOVED: EnumLabelRemoved = {
  type: 'enum-label-removed',
  enumType: enumAt('status'),
  label: 'gone',
  index: 1
};

// The type before the change, with the label
const BEFORE = enumOf(10, 'status', ['open', 'gone']);

// The type after the change, without it
const AFTER = enumOf(10, 'status', ['open']);

describe('the SQL of an enum type made again', () => {
  test('names a table as it is named later, and a column as it is named later', () => {
    const was = tableOf(1, 'jobs', [columnOf('state', 'public.status')]);
    const now = tableOf(1, 'tasks', [columnOf('phase', 'public.status')], { namespace: 'work' });
    const context = contextOf(snapshotOf([now], [AFTER]), snapshotOf([was], [BEFORE]));

    expect(changeSql(REMOVED, context).split('\n')[2]).toBe(
      'ALTER TABLE work.tasks ALTER COLUMN phase TYPE public.status USING phase::text::public.status;'
    );
  });

  test('leaves out a column that is dropped, and a table that is', () => {
    const was = tableOf(1, 'jobs', [columnOf('id'), columnOf('state', 'public.status')]);
    const dropped = tableOf(2, 'old', [columnOf('state', 'public.status')]);
    const now = tableOf(1, 'jobs', [columnOf('id')]);
    const context = contextOf(snapshotOf([now], [AFTER]), snapshotOf([was, dropped], [BEFORE]));

    expect(changeSql(REMOVED, context).split('\n')).toEqual([
      'ALTER TYPE public.status RENAME TO status_old;',
      "CREATE TYPE public.status AS ENUM ('open');",
      'DROP TYPE public.status_old;'
    ]);
  });

  test('moves no column when none uses the type', () => {
    const context = contextOf(snapshotOf([], [AFTER]), snapshotOf([], [BEFORE]));

    expect(changeSql(REMOVED, context)).toBe(
      [
        'ALTER TYPE public.status RENAME TO status_old;',
        "CREATE TYPE public.status AS ENUM ('open');",
        'DROP TYPE public.status_old;'
      ].join('\n')
    );
  });

  test('says it cannot move a generated column', () => {
    const was = tableOf(1, 'jobs', [
      columnOf('state', 'public.status', {
        generated: "'open'::public.status",
        generatedKind: 'stored'
      })
    ]);
    const context = contextOf(snapshotOf([was], [AFTER]), snapshotOf([was], [BEFORE]));

    expect(changeSql(REMOVED, context)).toBe(
      `${CANNOT_WRITE}the generated column state uses the type`
    );
  });

  test('says it cannot write it when a type of the name the old one waits under is there', () => {
    const context = contextOf(
      snapshotOf([], [AFTER, enumOf(11, 'status_old', ['x'])]),
      snapshotOf([], [BEFORE])
    );

    expect(changeSql(REMOVED, context)).toBe(
      `${CANNOT_WRITE}a type named status_old is there already, where the old type would wait`
    );
  });

  test('says it cannot write it when a snapshot does not hold the type', () => {
    expect(changeSql(REMOVED, contextOf(snapshotOf([], []), snapshotOf([], [BEFORE])))).toBe(
      `${CANNOT_WRITE}the later schema holds no such enum type`
    );
    expect(changeSql(REMOVED, contextOf(snapshotOf([], [AFTER]), snapshotOf([], [])))).toBe(
      `${CANNOT_WRITE}the earlier schema holds no such enum type`
    );
  });
});
