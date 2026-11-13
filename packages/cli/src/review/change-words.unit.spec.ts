// `changeLine`: the exact line of every change type, and a changed column's other fields

import { describe, expect, test } from 'bun:test';

import { diffSnapshots } from '../diff/compare.ts';
import type { Change } from '../diff/types.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { changeLine } from './change-words.ts';
import { at, CHANGES, column, constraint, enumAt, indexOf } from './review.fixtures.ts';

// Each change type's fixture and the line it is told as
const ROWS: [Change['type'], string][] = [
  ['table-added', 'Table `users` is added.'],
  ['table-removed', 'Partitioned table `events` is removed.'],
  ['table-renamed', 'Table `users` is renamed to `people`.'],
  ['table-moved', 'Table `users` moves to `audit.users`.'],
  ['table-kind-changed', 'Table `events` changes from a plain table to a partitioned table.'],
  [
    'partition-attached',
    'Table `events_2026` is attached to `events` as a partition `FOR VALUES FROM (1) TO (10)`.'
  ],
  [
    'partition-bound-changed',
    'Partition `events_2026` of `events` changes its bounds from `FOR VALUES FROM (1) TO (10)` to `FOR VALUES FROM (1) TO (20)`.'
  ],
  [
    'partition-detached',
    'Table `events_2026` is detached from `events`: it is a table of its own now.'
  ],
  ['column-added', 'Column `users.age` is added (`integer`, NOT NULL, default `0`).'],
  ['column-removed', 'Column `users.email` is removed.'],
  ['column-renamed', 'Column `users.full_name` is renamed to `users.name`.'],
  [
    'column-changed',
    'Column `users.id` changes: type changes from `integer` to `bigint`; NOT NULL is added; default is added: `0`.'
  ],
  ['enum-added', 'Enum type `status` is added with `NEW`, `DONE`.'],
  ['enum-removed', 'Enum type `status` is removed.'],
  ['enum-renamed', 'Enum type `state` is renamed to `status`.'],
  ['enum-moved', 'Enum type `status` moves to `audit.status`.'],
  ['enum-label-added', 'Label `NO_SHOW` is added to enum type `status`, after `NEW`.'],
  ['enum-label-removed', 'Label `ARCHIVED` is removed from enum type `status`.'],
  ['enum-label-renamed', 'Label `Flea bite` of enum type `status` is renamed to `Flea bites`.'],
  [
    'enum-labels-reordered',
    'The labels of enum type `status` change order from `NEW`, `DONE` to `DONE`, `NEW`.'
  ],
  [
    'constraint-added',
    'Foreign key `pet_clinic_fkey` on `pet` is added as NOT VALID: `FOREIGN KEY (clinic_id) REFERENCES clinic(id)`.'
  ],
  [
    'constraint-removed',
    'Unique constraint `clinic_name_key` on `clinic` is removed: `UNIQUE (name)`.'
  ],
  ['constraint-renamed', 'Constraint `pet_fk` on `pet` is renamed to `pet_clinic_fkey`.'],
  [
    'constraint-changed',
    'Constraint `pet_clinic_fkey` on `pet` changes: definition changes from `FOREIGN KEY (clinic_id) REFERENCES clinic(id)` to `FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE`; deferrable changes.'
  ],
  [
    'index-added',
    'Index `pet_species_idx` on `pet` is added: `CREATE INDEX pet_species_idx ON public.pet USING btree (species)`.'
  ],
  [
    'index-removed',
    'Unique index `pet_name_key` on `pet` is removed: `CREATE UNIQUE INDEX pet_name_key ON public.pet USING btree (name)`.'
  ],
  ['index-renamed', 'Index `pet_sku_idx` on `pet` is renamed to `pet_code_idx`.'],
  [
    'index-changed',
    'Index `pet_species_idx` on `pet` changes: definition changes from `CREATE INDEX pet_species_idx ON public.pet USING btree (species)` to `CREATE INDEX pet_species_idx ON public.pet USING btree (species, name)`.'
  ]
];

describe('changeLine', () => {
  test.each(ROWS)('tells %s', (type, line) => {
    expect(changeLine(CHANGES[type])).toBe(line);
  });

  test('has words for exactly the types the fixtures hold, so none is left without', () => {
    expect(ROWS.map(([type]): string => type).sort()).toEqual(Object.keys(CHANGES).sort());
  });

  test('tells every other field of a changed column', () => {
    const line = changeLine({
      type: 'column-changed',
      table: at('users', 'audit'),
      column: 'id',
      fields: {
        notNull: { before: true, after: false },
        default: { before: '0', after: null },
        identity: { before: 'always', after: 'by default' },
        generated: { before: 'a + 1', after: 'a + 2' },
        collation: { before: null, after: '"C"' }
      }
    });

    expect(line).toBe(
      'Column `audit.users.id` changes: NOT NULL is dropped; default is dropped: `0`; identity changes from `always` to `by default`; expression changes from `a + 1` to `a + 2`; collation is added: `"C"`.'
    );
  });

  test('keeps hostile fields of a changed column, and a partitioned table added, in code spans', () => {
    const hostile = 'a`b\n# @x';
    const line = changeLine({
      type: 'column-changed',
      table: at('t'),
      column: 'c',
      fields: {
        default: { before: '1', after: hostile },
        generated: { before: 'a', after: hostile },
        collation: { before: '"C"', after: hostile }
      }
    });

    expect(line).toBe(
      'Column `t.c` changes: default changes from `1` to ``a`b\\n# @x``; expression changes from `a` to ``a`b\\n# @x``; collation changes from `"C"` to ``a`b\\n# @x``.'
    );
    expect(changeLine({ type: 'table-added', table: at('e'), tableKind: 'partitioned' })).toBe(
      'Partitioned table `e` is added.'
    );
  });

  test('tells an enum type with no labels, in another schema, and a label that comes first', () => {
    const status = enumAt('status', 'billing');

    expect(changeLine({ type: 'enum-added', enumType: status, labels: [] })).toBe(
      'Enum type `billing.status` is added with no labels.'
    );
    expect(
      changeLine({
        type: 'enum-label-added',
        enumType: status,
        label: 'FIRST',
        index: 0,
        precededBy: null
      })
    ).toBe('Label `FIRST` is added to enum type `billing.status`, as its first label.');
  });

  test('tells every kind of constraint in a person words, validated ones without NOT VALID', () => {
    const lines = (['primary-key', 'unique', 'foreign-key', 'check', 'exclusion'] as const).map(
      (kind) =>
        changeLine({
          type: 'constraint-added',
          table: at('pet'),
          constraint: constraint('c', 'D', { kind })
        })
    );

    expect(lines).toEqual([
      'Primary key `c` on `pet` is added: `D`.',
      'Unique constraint `c` on `pet` is added: `D`.',
      'Foreign key `c` on `pet` is added: `D`.',
      'Check constraint `c` on `pet` is added: `D`.',
      'Exclusion constraint `c` on `pet` is added: `D`.'
    ]);
  });

  // A constraint changed whose printed definition is the same before and after
  const SAME_PRINTED = {
    type: 'constraint-changed',
    table: at('pet'),
    constraint: 'c',
    definition: { before: 'D', after: 'D' }
  } as const;

  test('names each changed flag of a constraint, not the stored fields beside them', () => {
    expect(
      changeLine({
        ...SAME_PRINTED,
        fields: ['deferrable', 'deferred', 'validated', 'columns']
      })
    ).toBe(
      'Constraint `c` on `pet` changes: deferrable changes; initially deferred changes; validated changes.'
    );
  });

  test.each([
    {
      field: 'references',
      line: 'Constraint `c` on `pet` changes: the table or column it points at is another one of the same name.'
    },
    {
      field: 'columns',
      line: 'Constraint `c` on `pet` changes: a column it covers is another one of the same name.'
    },
    {
      field: 'onUpdate',
      line: 'Constraint `c` on `pet` changes: its ON UPDATE action changes.'
    },
    {
      field: 'onDelete',
      line: 'Constraint `c` on `pet` changes: its ON DELETE action changes.'
    },
    { field: 'match', line: 'Constraint `c` on `pet` changes: its match type changes.' },
    { field: 'check', line: 'Constraint `c` on `pet` changes: its check expression changes.' }
  ] as const)(
    'names the cause of a constraint whose $field differs under the same printed definition',
    ({ field, line }) => {
      expect(changeLine({ ...SAME_PRINTED, fields: [field] })).toBe(line);
    }
  );

  test('tells more than one stored cause of a constraint in the order it is written', () => {
    expect(changeLine({ ...SAME_PRINTED, fields: ['references', 'columns'] })).toBe(
      'Constraint `c` on `pet` changes: a column it covers is another one of the same name; the table or column it points at is another one of the same name.'
    );
  });

  test('tells a foreign key made again to a table made again from the diff of two snapshots', () => {
    // A snapshot of the table `pet` with a foreign key of the oid given, to the table `pointsAt`
    const withKey = (keyOid: number, pointsAt: number): Snapshot => ({
      tables: [
        {
          oid: 1,
          namespace: 'public',
          name: 'pet',
          kind: 'table',
          partitionOf: null,
          columns: [column('clinic_id')],
          constraints: [
            constraint('fk', 'FOREIGN KEY (clinic_id) REFERENCES public.clinic(id)', {
              oid: keyOid,
              kind: 'foreign-key',
              references: {
                tableOid: pointsAt,
                namespace: 'public',
                name: 'clinic',
                columns: [1],
                onUpdate: 'no action',
                onDelete: 'no action',
                onDeleteColumns: [],
                match: 'simple'
              }
            })
          ],
          indexes: [],
          clonedConstraints: [],
          clonedIndexes: []
        }
      ],
      enums: [],
      leftOut: []
    });

    const changes = diffSnapshots(withKey(7, 50), withKey(8, 51), { sameDatabase: true });

    expect(changes.map(changeLine)).toEqual([
      'Constraint `fk` on `pet` changes: the table or column it points at is another one of the same name.'
    ]);
  });

  test('tells the bare stored form of a constraint when no field has a cause to name', () => {
    expect(changeLine({ ...SAME_PRINTED, fields: ['definition'] })).toBe(
      'Constraint `c` on `pet` changes: its stored form changes.'
    );
  });

  test('tells a unique index added, and a changed index whose validity differs', () => {
    expect(
      changeLine({
        type: 'index-added',
        table: at('pet'),
        index: indexOf('i', 'CREATE UNIQUE INDEX i', { unique: true })
      })
    ).toBe('Unique index `i` on `pet` is added: `CREATE UNIQUE INDEX i`.');
    expect(
      changeLine({
        type: 'index-changed',
        table: at('pet'),
        index: 'i',
        fields: ['valid'],
        definition: { before: 'D', after: 'D' }
      })
    ).toBe('Index `i` on `pet` changes: validity changes.');
    expect(
      changeLine({
        type: 'index-changed',
        table: at('pet'),
        index: 'i',
        fields: ['options'],
        definition: { before: 'D', after: 'D' }
      })
    ).toBe('Index `i` on `pet` changes: its stored form changes.');
  });

  test('tells an index added or removed that PostgreSQL holds invalid as INVALID', () => {
    const index = indexOf('inv', 'CREATE UNIQUE INDEX inv', { unique: true, valid: false });

    expect(changeLine({ type: 'index-added', table: at('t'), index })).toBe(
      'Unique index `inv` on `t` is added as INVALID: `CREATE UNIQUE INDEX inv`.'
    );
    expect(changeLine({ type: 'index-removed', table: at('t'), index })).toBe(
      'Unique index `inv` on `t` is removed as INVALID: `CREATE UNIQUE INDEX inv`.'
    );
  });

  test('says NOT VALID for a constraint added, not for one removed, whose definition has it', () => {
    const notValid = constraint('fk', 'FOREIGN KEY (p) REFERENCES p(id) NOT VALID', {
      kind: 'foreign-key',
      validated: false
    });

    expect(changeLine({ type: 'constraint-added', table: at('t'), constraint: notValid })).toBe(
      'Foreign key `fk` on `t` is added as NOT VALID: `FOREIGN KEY (p) REFERENCES p(id) NOT VALID`.'
    );
    expect(changeLine({ type: 'constraint-removed', table: at('t'), constraint: notValid })).toBe(
      'Foreign key `fk` on `t` is removed: `FOREIGN KEY (p) REFERENCES p(id) NOT VALID`.'
    );
  });

  test('keeps a hostile name of an enum type, label, constraint or index in a code span', () => {
    const hostile = 'a`b\n# @x';
    const span = '``a`b\\n# @x``';
    const status = enumAt(hostile);
    const lines = [
      changeLine({ type: 'enum-added', enumType: status, labels: [hostile] }),
      changeLine({
        type: 'enum-label-removed',
        enumType: status,
        label: hostile,
        index: 0
      }),
      changeLine({
        type: 'constraint-renamed',
        table: at(hostile),
        oid: 1,
        before: hostile,
        after: hostile
      }),
      changeLine({
        type: 'constraint-added',
        table: at(hostile),
        constraint: constraint(hostile, hostile)
      }),
      changeLine({
        type: 'index-added',
        table: at(hostile),
        index: indexOf(hostile, hostile)
      }),
      changeLine({
        type: 'index-changed',
        table: at(hostile),
        index: hostile,
        fields: ['valid'],
        definition: { before: hostile, after: hostile }
      })
    ];

    expect(lines).toEqual([
      `Enum type ${span} is added with ${span}.`,
      `Label ${span} is removed from enum type ${span}.`,
      `Constraint ${span} on ${span} is renamed to ${span}.`,
      `Unique constraint ${span} on ${span} is added: ${span}.`,
      `Index ${span} on ${span} is added: ${span}.`,
      `Index ${span} on ${span} changes: validity changes.`
    ]);
  });

  test('shows a column added with no extras by its type alone', () => {
    const line = changeLine({ type: 'column-added', table: at('users'), column: column('age') });

    expect(line).toBe('Column `users.age` is added (`integer`).');
  });
});
