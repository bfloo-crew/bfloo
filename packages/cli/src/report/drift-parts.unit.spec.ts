// `driftParts`: where each drift change sits and the words that say which side has what, for every
// type of change that appears across two databases, with the environment's name, no Markdown, and
// the types that never appear across two databases told as changes

import { describe, expect, test } from 'bun:test';

import { diffSnapshots } from '../diff/compare.ts';
import type { Change } from '../diff/types.ts';
import { at, CHANGES, constraint, indexOf } from '../review/review.fixtures.ts';
import { changeParts } from './change-parts.ts';
import { driftParts } from './drift-parts.ts';
import { withConstraints } from './drift.fixtures.ts';

// One row for each drift change that appears across two databases: its type, its group's name, its
// object and its words, with the target called `production`
const ROWS: [Change['type'], string, string | null, string][] = [
  ['table-added', 'users', null, 'table only on production'],
  ['table-removed', 'events', null, 'partitioned table missing on production'],
  [
    'table-kind-changed',
    'events',
    null,
    'differs: a partitioned table on production, a plain table expected'
  ],
  [
    'partition-attached',
    'events_2026',
    null,
    'differs: a partition of events FOR VALUES FROM (1) TO (10) on production, not a partition expected'
  ],
  [
    'partition-bound-changed',
    'events_2026',
    null,
    'differs: a partition of events with bounds FOR VALUES FROM (1) TO (20) on production, FOR VALUES FROM (1) TO (10) expected'
  ],
  [
    'partition-detached',
    'events_2026',
    null,
    'differs: not a partition on production, a partition of events expected'
  ],
  ['column-added', 'users', 'age', 'column only on production (integer, NOT NULL, default 0)'],
  ['column-removed', 'users', 'email', 'column missing on production'],
  [
    'column-changed',
    'users',
    'id',
    'differs: type bigint on production, integer expected; NOT NULL on production, nullable expected; default 0 on production, none expected'
  ],
  ['enum-added', 'status', null, 'enum type only on production, with NEW, DONE'],
  ['enum-removed', 'status', null, 'enum type missing on production'],
  ['enum-label-added', 'status', 'NO_SHOW', 'label only on production, after NEW'],
  ['enum-label-removed', 'status', 'ARCHIVED', 'label missing on production'],
  [
    'enum-labels-reordered',
    'status',
    null,
    'differs: labels in the order DONE, NEW on production, NEW, DONE expected'
  ],
  ['constraint-added', 'pet', 'pet_clinic_fkey', 'foreign key only on production'],
  ['constraint-removed', 'clinic', 'clinic_name_key', 'unique constraint missing on production'],
  [
    'constraint-changed',
    'pet',
    'pet_clinic_fkey',
    'foreign key differs: definition FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE on production, FOREIGN KEY (clinic_id) REFERENCES clinic(id) expected; deferrable on production, not deferrable expected'
  ],
  ['index-added', 'pet', 'pet_species_idx', 'index only on production'],
  ['index-removed', 'pet', 'pet_name_key', 'unique index missing on production'],
  [
    'index-changed',
    'pet',
    'pet_species_idx',
    'index differs: definition CREATE INDEX pet_species_idx ON public.pet USING btree (species, name) on production, CREATE INDEX pet_species_idx ON public.pet USING btree (species) expected'
  ]
];

// The types that never appear across two databases, told as a change
const FALLBACK_TYPES: Change['type'][] = [
  'table-renamed',
  'table-moved',
  'column-renamed',
  'enum-renamed',
  'enum-moved',
  'enum-label-renamed',
  'constraint-renamed',
  'constraint-made-again',
  'index-renamed'
];

describe('driftParts', () => {
  test.each(ROWS)('tells %s as a row of the tree', (type, group, object, text) => {
    const parts = driftParts(CHANGES[type], 'production');

    expect([parts.group.name, parts.object, parts.text]).toEqual([group, object, text]);
  });

  test('groups an enum type’s rows under the type, and the rest under their table', () => {
    expect(driftParts(CHANGES['enum-label-added'], 'production').group.kind).toBe('type');
    expect(driftParts(CHANGES['index-added'], 'production').group.kind).toBe('table');
  });

  test.each(ROWS)('names the target as it is given in %s', (type) => {
    expect(driftParts(CHANGES[type], 'the eu database').text).toContain('on the eu database');
  });

  test('names the target as it is given', () => {
    expect(driftParts(CHANGES['table-added'], 'staging').text).toBe('table only on staging');
  });

  test.each(ROWS)('shows no Markdown backtick in the row of %s', (type) => {
    expect(driftParts(CHANGES[type], 'production').text).not.toContain('`');
  });

  test('tells a table only the target has, and holds partitioned, as a partitioned table', () => {
    expect(
      driftParts({ type: 'table-added', table: at('e'), tableKind: 'partitioned' }, 'production')
        .text
    ).toBe('partitioned table only on production');
  });

  test('tells an index only the target has, and holds invalid, as INVALID', () => {
    const parts = driftParts(
      {
        type: 'index-added',
        table: at('t'),
        index: indexOf('i', 'CREATE INDEX i ON public.t (a)', { valid: false })
      },
      'production'
    );

    expect(parts.text).toBe('index only on production as INVALID');
  });

  test('tells an index that is invalid on the target by its validity alone, both ways', () => {
    const valid = indexOf('i', 'CREATE INDEX i ON public.t (a)');
    const invalid = indexOf('i', 'CREATE INDEX i ON public.t (a)', { valid: false });
    const told = (before: typeof valid, after: typeof valid) =>
      driftParts(
        { type: 'index-changed', table: at('t'), before, after, fields: ['valid'] },
        'production'
      ).text;

    expect(told(valid, invalid)).toBe('index differs: INVALID on production, valid expected');
    expect(told(invalid, valid)).toBe('index differs: valid on production, INVALID expected');
  });

  test('tells the flags of a constraint that differs, in the way they stand on the target', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    const told = (after: Partial<typeof base>, fields: ('deferred' | 'validated')[]) =>
      driftParts(
        {
          type: 'constraint-changed',
          table: at('t'),
          before: base,
          after: { ...base, ...after },
          fields
        },
        'production'
      ).text;

    expect(told({ deferred: true }, ['deferred'])).toBe(
      'check constraint differs: initially deferred on production, initially immediate expected'
    );
    expect(told({ validated: false }, ['validated'])).toBe(
      'check constraint differs: NOT VALID on production, validated expected'
    );
  });

  test('tells one state per side for a constraint that is NOT ENFORCED on one of them', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    // PostgreSQL prints a NOT ENFORCED check with the words, so the printed definitions differ
    const off = {
      ...base,
      enforced: false,
      validated: false,
      definition: 'CHECK ((a > 0)) NOT ENFORCED'
    };
    const told = (before: typeof base, after: typeof base) =>
      driftParts(
        { type: 'constraint-changed', table: at('t'), before, after, fields: ['enforced'] },
        'production'
      ).text;

    expect(told(base, off)).toBe(
      'check constraint differs: NOT ENFORCED on production, enforced expected'
    );
    expect(told(off, { ...base, validated: false })).toBe(
      'check constraint differs: enforced, NOT VALID on production, NOT ENFORCED expected'
    );
  });

  test('says a foreign key turned NOT ENFORCED once', () => {
    const key = constraint('orders_team_fk', 'FOREIGN KEY (team_id) REFERENCES public.teams(id)', {
      kind: 'foreign-key'
    });
    // PostgreSQL prints the state words inside the definition
    const keyOff = {
      ...key,
      enforced: false,
      validated: false,
      definition: 'FOREIGN KEY (team_id) REFERENCES public.teams(id) NOT ENFORCED'
    };
    const drift = diffSnapshots(withConstraints(key), withConstraints(keyOff), {
      sameDatabase: false
    });

    expect(drift.map((change) => driftParts(change, 'production').text)).toEqual([
      'foreign key differs: NOT ENFORCED on production, enforced expected'
    ]);
  });

  test('tells a column whose NOT NULL, generation kind or virtual expression differs', () => {
    const told = (change: Extract<Change, { type: 'column-changed' }>) =>
      driftParts(change, 'production').text;
    const column = { type: 'column-changed', table: at('t'), column: 'c' } as const;

    expect(
      told({
        ...column,
        fields: { notNull: { before: false, after: true } },
        notNullNotValid: true
      })
    ).toBe('differs: NOT NULL (NOT VALID) on production, nullable expected');
    expect(told({ ...column, fields: { notNullValidated: { before: true, after: false } } })).toBe(
      'differs: NOT NULL (NOT VALID) on production, validated expected'
    );
    expect(
      told({ ...column, fields: { generatedKind: { before: 'virtual', after: 'stored' } } })
    ).toBe('differs: generation stored on production, virtual expected');
  });

  test.each(FALLBACK_TYPES)('tells %s as the change it is', (type) => {
    const { group, object, text } = changeParts(CHANGES[type]);

    expect(driftParts(CHANGES[type], 'production')).toEqual({ group, object, text });
  });
});
