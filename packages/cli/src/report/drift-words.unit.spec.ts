// `driftLine`: the exact line of each drift change of tables, columns, enum types, constraints,
// indexes and partitions, each clause of a column that differs, and the types that never appear
// across two databases, told in `changeLine`'s words

import { describe, expect, test } from 'bun:test';

import { diffSnapshots } from '../diff/compare.ts';
import type { Change, ColumnFieldChanges, ConstraintField } from '../diff/types.ts';
import { at, CHANGES, constraint, enumAt, indexOf } from '../review/review.fixtures.ts';
import type { SnapshotConstraint } from '../snapshot/types.ts';
import { changeLine } from './change-words.ts';
import { driftLine } from './drift-words.ts';
import { withConstraints } from './drift.fixtures.ts';

// A column of `t` that differs by the given fields
function differs(fields: ColumnFieldChanges): Change {
  return { type: 'column-changed', table: at('t'), column: 'c', fields };
}

// One row for each drift change of a table, a column, an enum type, a constraint, an index or a
// partition: its type and the line it is told as
const ROWS: [Change['type'], string][] = [
  ['table-added', 'Table `users` exists only on the target.'],
  ['table-removed', 'Partitioned table `events` is missing on the target.'],
  [
    'table-kind-changed',
    'Table `events` differs: a partitioned table on the target, a plain table expected.'
  ],
  [
    'column-added',
    'Column `users.age` exists only on the target (`integer`, NOT NULL, default `0`).'
  ],
  ['column-removed', 'Column `users.email` is missing on the target.'],
  [
    'column-changed',
    'Column `users.id` differs: type `bigint` on the target, `integer` expected; NOT NULL on the target, nullable expected; default `0` on the target, none expected.'
  ],
  ['enum-added', 'Enum type `status` exists only on the target, with `NEW`, `DONE`.'],
  ['enum-removed', 'Enum type `status` is missing on the target.'],
  [
    'enum-label-added',
    'Label `NO_SHOW` of enum type `status` exists only on the target, after `NEW`.'
  ],
  ['enum-label-removed', 'Label `ARCHIVED` of enum type `status` is missing on the target.'],
  [
    'enum-labels-reordered',
    'The shared labels of enum type `status` differ in order: `DONE`, `NEW` on the target, `NEW`, `DONE` expected.'
  ],
  [
    'constraint-added',
    'Foreign key `pet_clinic_fkey` on `pet` exists only on the target: `FOREIGN KEY (clinic_id) REFERENCES clinic(id)`.'
  ],
  [
    'constraint-removed',
    'Unique constraint `clinic_name_key` on `clinic` is missing on the target: `UNIQUE (name)`.'
  ],
  [
    'constraint-changed',
    'Foreign key `pet_clinic_fkey` on `pet` differs: definition `FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE` on the target, `FOREIGN KEY (clinic_id) REFERENCES clinic(id)` expected; deferrable on the target, not deferrable expected.'
  ],
  [
    'index-added',
    'Index `pet_species_idx` on `pet` exists only on the target: `CREATE INDEX pet_species_idx ON public.pet USING btree (species)`.'
  ],
  [
    'index-removed',
    'Unique index `pet_name_key` on `pet` is missing on the target: `CREATE UNIQUE INDEX pet_name_key ON public.pet USING btree (name)`.'
  ],
  [
    'index-changed',
    'Index `pet_species_idx` on `pet` differs: definition `CREATE INDEX pet_species_idx ON public.pet USING btree (species, name)` on the target, `CREATE INDEX pet_species_idx ON public.pet USING btree (species)` expected.'
  ],
  [
    'partition-attached',
    'Table `events_2026` differs: a partition of `events` `FOR VALUES FROM (1) TO (10)` on the target, not a partition expected.'
  ],
  [
    'partition-bound-changed',
    'Table `events_2026` differs: a partition of `events` with bounds `FOR VALUES FROM (1) TO (20)` on the target, `FOR VALUES FROM (1) TO (10)` expected.'
  ],
  [
    'partition-detached',
    'Table `events_2026` differs: not a partition on the target, a partition of `events` expected.'
  ]
];

// The types that never appear across two databases, where nothing is paired by identity: told in
// `changeLine`'s words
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

describe('driftLine', () => {
  test.each(ROWS)('tells %s', (type, line) => {
    expect(driftLine(CHANGES[type])).toBe(line);
  });

  test('tells a partitioned table only the target has, and a plain one it lacks', () => {
    expect(driftLine({ type: 'table-added', table: at('e'), tableKind: 'partitioned' })).toBe(
      'Partitioned table `e` exists only on the target.'
    );
    expect(driftLine({ type: 'table-removed', table: at('e'), tableKind: 'table' })).toBe(
      'Table `e` is missing on the target.'
    );
  });

  test('tells a table that is plain on the target and partitioned at the base', () => {
    expect(
      driftLine({
        type: 'table-kind-changed',
        table: at('e'),
        tableKind: { before: 'partitioned', after: 'table' }
      })
    ).toBe('Table `e` differs: a plain table on the target, a partitioned table expected.');
  });

  test('tells a type that differs, and NOT NULL both ways', () => {
    expect(driftLine(differs({ type: { before: 'integer', after: 'bigint' } }))).toBe(
      'Column `t.c` differs: type `bigint` on the target, `integer` expected.'
    );
    expect(driftLine(differs({ notNull: { before: false, after: true } }))).toBe(
      'Column `t.c` differs: NOT NULL on the target, nullable expected.'
    );
    expect(driftLine(differs({ notNull: { before: true, after: false } }))).toBe(
      'Column `t.c` differs: nullable on the target, NOT NULL expected.'
    );
  });

  test('tells a default only on the target, only expected, and a different one', () => {
    expect(driftLine(differs({ default: { before: null, after: 'x' } }))).toBe(
      'Column `t.c` differs: default `x` on the target, none expected.'
    );
    expect(driftLine(differs({ default: { before: 'x', after: null } }))).toBe(
      'Column `t.c` differs: no default on the target, `x` expected.'
    );
    expect(driftLine(differs({ default: { before: 'x', after: 'y' } }))).toBe(
      'Column `t.c` differs: default `y` on the target, `x` expected.'
    );
  });

  test('tells the other fields that may be absent by their own nouns', () => {
    const line = driftLine({
      type: 'column-changed',
      table: at('users', 'audit'),
      column: 'id',
      fields: {
        identity: { before: 'always', after: 'by default' },
        generated: { before: null, after: 'a + 1' },
        collation: { before: '"C"', after: null }
      }
    });

    expect(line).toBe(
      'Column `audit.users.id` differs: identity `by default` on the target, `always` expected; expression `a + 1` on the target, none expected; no collation on the target, `"C"` expected.'
    );
  });

  test('keeps a hostile default on the target in a code span', () => {
    expect(driftLine(differs({ default: { before: '1', after: 'a`b\n# @x' } }))).toBe(
      'Column `t.c` differs: default ``a`b\\n# @x`` on the target, `1` expected.'
    );
  });

  test('tells an enum type with no labels, in another schema, and a label that comes first', () => {
    const status = enumAt('status', 'billing');

    expect(driftLine({ type: 'enum-added', enumType: status, labels: [] })).toBe(
      'Enum type `billing.status` exists only on the target, with no labels.'
    );
    expect(
      driftLine({
        type: 'enum-label-added',
        enumType: status,
        label: 'FIRST',
        index: 0,
        precededBy: null
      })
    ).toBe(
      'Label `FIRST` of enum type `billing.status` exists only on the target, as its first label.'
    );
  });

  test('tells an index that is invalid on the target and valid at the base by its validity alone', () => {
    const valid = indexOf('i', 'CREATE INDEX i ON public.t (a)');
    const invalid = indexOf('i', 'CREATE INDEX i ON public.t (a)', { valid: false });

    expect(
      driftLine({
        type: 'index-changed',
        table: at('t'),
        before: valid,
        after: invalid,
        fields: ['valid']
      })
    ).toBe('Index `i` on `t` differs: INVALID on the target, valid expected.');
    expect(
      driftLine({
        type: 'index-changed',
        table: at('t'),
        before: invalid,
        after: valid,
        fields: ['valid']
      })
    ).toBe('Index `i` on `t` differs: valid on the target, INVALID expected.');
  });

  test('tells an index only the target has, and holds invalid, as INVALID', () => {
    expect(
      driftLine({
        type: 'index-added',
        table: at('t'),
        index: indexOf('i', 'CREATE INDEX i ON public.t (a)', { valid: false })
      })
    ).toBe(
      'Index `i` on `t` exists only on the target as INVALID: `CREATE INDEX i ON public.t (a)`.'
    );
  });

  test('tells each flag of a constraint that differs, in the way it stands on the target', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    const told = (after: Partial<SnapshotConstraint>, fields: ConstraintField[]) =>
      driftLine({
        type: 'constraint-changed',
        table: at('t'),
        before: base,
        after: { ...base, ...after },
        fields
      });

    expect(told({ deferrable: true }, ['deferrable'])).toBe(
      'Check constraint `c` on `t` differs: deferrable on the target, not deferrable expected.'
    );
    expect(told({ deferred: true }, ['deferred'])).toBe(
      'Check constraint `c` on `t` differs: initially deferred on the target, initially immediate expected.'
    );
    expect(told({ validated: false }, ['validated'])).toBe(
      'Check constraint `c` on `t` differs: NOT VALID on the target, validated expected.'
    );
    expect(told({}, ['onDelete'])).toBe(
      'Check constraint `c` on `t` differs: its ON DELETE action changes.'
    );
    expect(told({}, ['definition'])).toBe(
      'Check constraint `c` on `t` differs: its stored form changes.'
    );
  });

  test('tells one state per side for a constraint that is NOT ENFORCED on one of them', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    const told = (before: Partial<SnapshotConstraint>, after: Partial<SnapshotConstraint>) =>
      driftLine({
        type: 'constraint-changed',
        table: at('t'),
        before: { ...base, ...before },
        after: { ...base, ...after },
        fields: ['enforced']
      });
    const off = { enforced: false, validated: false };

    expect(told({}, off)).toBe(
      'Check constraint `c` on `t` differs: NOT ENFORCED on the target, enforced expected.'
    );
    expect(told(off, {})).toBe(
      'Check constraint `c` on `t` differs: enforced on the target, NOT ENFORCED expected.'
    );
    expect(told({ validated: false }, off)).toBe(
      'Check constraint `c` on `t` differs: NOT ENFORCED on the target, enforced, NOT VALID expected.'
    );
    expect(told(off, { validated: false })).toBe(
      'Check constraint `c` on `t` differs: enforced, NOT VALID on the target, NOT ENFORCED expected.'
    );
  });

  test('never says a NOT ENFORCED difference twice, from the diff of two constraints', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    // PostgreSQL prints a NOT ENFORCED check with the words, so the printed definitions differ
    const off = {
      ...base,
      enforced: false,
      validated: false,
      definition: `${base.definition} NOT ENFORCED`
    };
    const apart = { sameDatabase: false };

    expect(
      diffSnapshots(withConstraints(base), withConstraints(off), apart).map(driftLine)
    ).toEqual([
      'Check constraint `c` on `t` differs: NOT ENFORCED on the target, enforced expected.'
    ]);
    expect(
      diffSnapshots(withConstraints(off), withConstraints(base), apart).map(driftLine)
    ).toEqual([
      'Check constraint `c` on `t` differs: enforced on the target, NOT ENFORCED expected.'
    ]);
  });

  test('never says a NOT VALID difference twice, from the diff of two constraints', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    const notValid = {
      ...base,
      validated: false,
      definition: `${base.definition} NOT VALID`
    };
    const apart = { sameDatabase: false };

    expect(
      diffSnapshots(withConstraints(base), withConstraints(notValid), apart).map(driftLine)
    ).toEqual([
      'Check constraint `c` on `t` differs: NOT VALID on the target, validated expected.'
    ]);
  });

  test('tells a NOT NULL that is NOT VALID on the target, and its validity moving', () => {
    expect(
      driftLine({
        type: 'column-changed',
        table: at('t'),
        column: 'c',
        fields: { notNull: { before: false, after: true } },
        notNullNotValid: true
      })
    ).toBe('Column `t.c` differs: NOT NULL (NOT VALID) on the target, nullable expected.');
    expect(driftLine(differs({ notNullValidated: { before: false, after: true } }))).toBe(
      'Column `t.c` differs: NOT NULL validated on the target, NOT VALID expected.'
    );
    expect(driftLine(differs({ notNullValidated: { before: true, after: false } }))).toBe(
      'Column `t.c` differs: NOT NULL (NOT VALID) on the target, validated expected.'
    );
  });

  test('tells a generation kind, and a virtual expression, on the target and as expected', () => {
    expect(driftLine(differs({ generatedKind: { before: 'stored', after: 'virtual' } }))).toBe(
      'Column `t.c` differs: generation virtual on the target, stored expected.'
    );
    expect(
      driftLine(
        differs({
          generated: { before: null, after: 'a + 1' },
          generatedKind: { before: null, after: 'virtual' }
        })
      )
    ).toBe('Column `t.c` differs: virtual expression `a + 1` on the target, none expected.');
    expect(
      driftLine(
        differs({
          generated: { before: 'a + 1', after: null },
          generatedKind: { before: 'virtual', after: null }
        })
      )
    ).toBe('Column `t.c` differs: no virtual expression on the target, `a + 1` expected.');
  });

  test.each(FALLBACK_TYPES)('leaves %s in the words of changeLine', (type) => {
    expect(driftLine(CHANGES[type])).toBe(changeLine(CHANGES[type]));
  });
});
