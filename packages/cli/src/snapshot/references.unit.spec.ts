// `referencesOf` and `REFERENCE_KINDS`: the query's rows made into the snapshot's references, for
// the kept tables, in byte order, and the table of kinds (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import type { ReferenceRow } from './catalog.ts';
import { REFERENCE_KINDS } from './constants.ts';
import { referencesOf } from './references.ts';

// A row of the query with the fields a test doesn't name at plain values: a column type of the
// table with oid 1, onto `extensions.citext`
function row(rest: Partial<ReferenceRow> = {}): ReferenceRow {
  return {
    table_oid: 1,
    kind: 'column_type',
    columns: ['c'],
    referrer_name: null,
    target_schema: 'extensions',
    target_parts: ['citext'],
    ...rest
  };
}

// The kept tables: oid 1 is `public.users`, oid 2 is `app.orders`
const KEPT = new Map([
  [1, { namespace: 'public', name: 'users' }],
  [2, { namespace: 'app', name: 'orders' }]
]);

describe('referencesOf', () => {
  test('names the referrer by its table and the target by its schema and parts', () => {
    expect(referencesOf([row({ kind: 'check', columns: [], referrer_name: 'c1' })], KEPT)).toEqual([
      {
        kind: 'check',
        referrer: { schema: 'public', table: 'users', columns: [], name: 'c1' },
        target: { schema: 'extensions', name: ['citext'] }
      }
    ]);
  });

  test('leaves out the rows of a table the snapshot does not keep', () => {
    expect(referencesOf([row({ table_oid: 9 })], KEPT)).toEqual([]);
  });

  test('sorts by target schema and name, then referrer schema, table, columns and name', () => {
    const rows = [
      row({ table_oid: 1, columns: ['b'] }),
      row({ table_oid: 1, columns: ['a'] }),
      row({ table_oid: 2, columns: ['z'] }),
      row({ table_oid: 1, target_schema: 'auth', target_parts: ['users', 'id'] }),
      row({ table_oid: 1, target_parts: ['Citext'] })
    ];

    expect(
      referencesOf(rows, KEPT).map((found) => [
        found.target.schema,
        found.target.name.join('.'),
        found.referrer.schema,
        found.referrer.columns.join(',')
      ])
    ).toEqual([
      ['auth', 'users.id', 'public', 'c'],
      ['extensions', 'Citext', 'public', 'c'],
      ['extensions', 'citext', 'app', 'z'],
      ['extensions', 'citext', 'public', 'a'],
      ['extensions', 'citext', 'public', 'b']
    ]);
  });

  test('sorts in byte order of UTF-8, not of UTF-16', () => {
    // U+FF5E sorts before U+1F600 in bytes (EF before F0) and after it in UTF-16 (FF5E > D83D)
    const rows = [row({ target_parts: ['\u{1F600}'] }), row({ target_parts: ['～'] })];

    expect(referencesOf(rows, KEPT).map((found) => found.target.name[0])).toEqual([
      '～',
      '\u{1F600}'
    ]);
  });

  test('refuses a kind the table does not hold, as the query and the table disagree', () => {
    expect(() => referencesOf([row({ kind: 'invented' })], KEPT)).toThrow('invented');
  });
});

describe('REFERENCE_KINDS', () => {
  test('holds each kind once, with words', () => {
    expect(REFERENCE_KINDS.map((entry) => entry.kind)).toEqual([
      'foreign_key',
      'column_type',
      'default',
      'generated_expression',
      'collation',
      'check',
      'index',
      'partition',
      'inherits',
      'table_type',
      'depends_on'
    ]);
  });

  test('names a constraint or an index in the words of a foreign key, a check and an index only', () => {
    expect(REFERENCE_KINDS.filter((entry) => entry.named).map((entry) => entry.words)).toEqual([
      'foreign key',
      'check',
      'index'
    ]);
  });
});
