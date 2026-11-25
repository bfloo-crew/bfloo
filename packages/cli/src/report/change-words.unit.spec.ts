// `changeLine`: the exact line of every change type, and a changed column's other fields

import { describe, expect, test } from 'bun:test';

import { diffSnapshots } from '../diff/compare.ts';
import type { Change, ConstraintField } from '../diff/types.ts';
import { at, CHANGES, column, constraint, enumAt, indexOf } from '../review/review.fixtures.ts';
import type {
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex
} from '../snapshot/types.ts';
import { changeLine } from './change-words.ts';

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
    'constraint-made-again',
    'Foreign key `pet_fk` on `pet` is dropped and added again as `pet_clinic_fkey`, the same rule.'
  ],
  [
    'constraint-changed',
    'Foreign key `pet_clinic_fkey` on `pet` changes: definition changes from `FOREIGN KEY (clinic_id) REFERENCES clinic(id)` to `FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE`; it becomes deferrable.'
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

  // A unique constraint `c` of `pet` changed, whose printed definition is the same before and
  // after: the earlier one and the later one are given the parts that differ
  function samePrinted(
    fields: ConstraintField[],
    before: Partial<SnapshotConstraint> = {},
    after: Partial<SnapshotConstraint> = {}
  ): Change {
    return {
      type: 'constraint-changed',
      table: at('pet'),
      before: constraint('c', 'D', before),
      after: constraint('c', 'D', after),
      fields
    };
  }

  test('names the way each changed flag of a constraint moved, not the stored fields beside it', () => {
    expect(
      changeLine(
        samePrinted(
          ['deferrable', 'deferred', 'validated', 'columns'],
          {},
          { deferrable: true, deferred: true, validated: false }
        )
      )
    ).toBe(
      'Unique constraint `c` on `pet` changes: it becomes deferrable; it becomes initially deferred; it becomes NOT VALID.'
    );
  });

  test.each([
    {
      flag: 'validated, false to true',
      field: 'validated',
      before: { validated: false },
      after: {},
      line: 'Unique constraint `c` on `pet` changes: it is validated.'
    },
    {
      flag: 'validated, true to false',
      field: 'validated',
      before: {},
      after: { validated: false },
      line: 'Unique constraint `c` on `pet` changes: it becomes NOT VALID.'
    },
    {
      flag: 'deferrable, false to true',
      field: 'deferrable',
      before: {},
      after: { deferrable: true },
      line: 'Unique constraint `c` on `pet` changes: it becomes deferrable.'
    },
    {
      flag: 'deferrable, true to false',
      field: 'deferrable',
      before: { deferrable: true },
      after: {},
      line: 'Unique constraint `c` on `pet` changes: it is no longer deferrable.'
    },
    {
      flag: 'deferred, false to true',
      field: 'deferred',
      before: {},
      after: { deferred: true },
      line: 'Unique constraint `c` on `pet` changes: it becomes initially deferred.'
    },
    {
      flag: 'deferred, true to false',
      field: 'deferred',
      before: { deferred: true },
      after: {},
      line: 'Unique constraint `c` on `pet` changes: it becomes initially immediate.'
    }
  ] as const)('tells the flag $flag', ({ field, before, after, line }) => {
    expect(changeLine(samePrinted([field], before, after))).toBe(line);
  });

  test('tells a constraint by its kind, a flag after the definition', () => {
    const lines = (['primary-key', 'unique', 'foreign-key', 'check', 'exclusion'] as const).map(
      (kind) =>
        changeLine({
          type: 'constraint-changed',
          table: at('pet'),
          before: constraint('c', 'D', { kind }),
          after: constraint('c', 'E', { kind, validated: false }),
          fields: ['definition', 'validated']
        })
    );

    expect(lines).toEqual([
      'Primary key `c` on `pet` changes: definition changes from `D` to `E`; it becomes NOT VALID.',
      'Unique constraint `c` on `pet` changes: definition changes from `D` to `E`; it becomes NOT VALID.',
      'Foreign key `c` on `pet` changes: definition changes from `D` to `E`; it becomes NOT VALID.',
      'Check constraint `c` on `pet` changes: definition changes from `D` to `E`; it becomes NOT VALID.',
      'Exclusion constraint `c` on `pet` changes: definition changes from `D` to `E`; it becomes NOT VALID.'
    ]);
  });

  test.each([
    {
      field: 'references',
      line: 'Unique constraint `c` on `pet` changes: the table or column it points at is another one of the same name.'
    },
    {
      field: 'columns',
      line: 'Unique constraint `c` on `pet` changes: a column it covers is another one of the same name.'
    },
    {
      field: 'onUpdate',
      line: 'Unique constraint `c` on `pet` changes: its ON UPDATE action changes.'
    },
    {
      field: 'onDelete',
      line: 'Unique constraint `c` on `pet` changes: its ON DELETE action changes.'
    },
    { field: 'match', line: 'Unique constraint `c` on `pet` changes: its match type changes.' },
    {
      field: 'check',
      line: 'Unique constraint `c` on `pet` changes: its check expression changes.'
    }
  ] as const)(
    'names the cause of a constraint whose $field differs under the same printed definition',
    ({ field, line }) => {
      expect(changeLine(samePrinted([field]))).toBe(line);
    }
  );

  test('tells more than one stored cause of a constraint in the order it is written', () => {
    expect(changeLine(samePrinted(['references', 'columns']))).toBe(
      'Unique constraint `c` on `pet` changes: a column it covers is another one of the same name; the table or column it points at is another one of the same name.'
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
      'Foreign key `fk` on `pet` changes: the table or column it points at is another one of the same name.'
    ]);
  });

  // A snapshot of the table `pet` with the constraints and indexes given
  function petWith(constraints: SnapshotConstraint[], indexes: SnapshotIndex[]): Snapshot {
    return {
      tables: [
        {
          oid: 1,
          namespace: 'public',
          name: 'pet',
          kind: 'table',
          partitionOf: null,
          columns: [column('a')],
          constraints,
          indexes,
          clonedConstraints: [],
          clonedIndexes: []
        }
      ],
      enums: [],
      leftOut: []
    };
  }

  test('tells a NOT VALID foreign key validated, from the diff of two snapshots', () => {
    const notValid = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id) NOT VALID', {
      oid: 7,
      kind: 'foreign-key',
      validated: false
    });
    const validated = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id)', {
      oid: 7,
      kind: 'foreign-key'
    });

    const changes = diffSnapshots(petWith([notValid], []), petWith([validated], []), {
      sameDatabase: true
    });

    expect(changes.map(changeLine)).toEqual([
      'Foreign key `fk` on `pet` changes: it is validated.'
    ]);
  });

  // A snapshot of the table `pet` with the one column given
  function petWithColumn(only: SnapshotColumn): Snapshot {
    const { tables, enums, leftOut } = petWith([], []);
    return { tables: tables.map((table) => ({ ...table, columns: [only] })), enums, leftOut };
  }

  // Each change of the column `a`, from one state to another, as the diff tells it and then the
  // line: the diff must hold one change and the line must be a sentence, never empty
  test.each([
    {
      name: 'a NOT NULL validated',
      before: { notNull: true, notNullValidated: false },
      after: { notNull: true },
      line: 'Column `pet.a` changes: NOT NULL is validated.'
    },
    {
      name: 'a NOT NULL that becomes NOT VALID',
      before: { notNull: true },
      after: { notNull: true, notNullValidated: false },
      line: 'Column `pet.a` changes: NOT NULL becomes NOT VALID.'
    },
    {
      name: 'a NOT NULL added NOT VALID, with no second change of its validity',
      before: {},
      after: { notNull: true, notNullValidated: false },
      line: 'Column `pet.a` changes: NOT NULL is added as NOT VALID.'
    },
    {
      name: 'a NOT NULL dropped from a column that was NOT VALID',
      before: { notNull: true, notNullValidated: false },
      after: {},
      line: 'Column `pet.a` changes: NOT NULL is dropped.'
    },
    {
      name: 'a stored column made virtual with the same expression',
      before: { generated: '(a * 2)', generatedKind: 'stored' as const },
      after: { generated: '(a * 2)', generatedKind: 'virtual' as const },
      line: 'Column `pet.a` changes: generation changes from stored to virtual.'
    },
    {
      name: 'a column made virtual generated',
      before: {},
      after: { generated: '(a * 2)', generatedStored: '{A}', generatedKind: 'virtual' as const },
      line: 'Column `pet.a` changes: virtual expression is added: `(a * 2)`.'
    }
  ])('tells $name as one sentence, from the diff of two snapshots', ({ before, after, line }) => {
    const changes = diffSnapshots(
      petWithColumn({ ...column('a'), ...before }),
      petWithColumn({ ...column('a'), ...after }),
      { sameDatabase: true }
    );

    expect(changes.map(changeLine)).toEqual([line]);
  });

  // The constraint `c` of `pet` with the state it is in, as the diff and the line need it
  test.each([
    {
      name: 'a foreign key turned NOT ENFORCED',
      before: {},
      after: { enforced: false, validated: false },
      line: 'Foreign key `c` on `pet` changes: it becomes NOT ENFORCED.'
    },
    {
      name: 'a foreign key enforced again',
      before: { enforced: false, validated: false },
      after: {},
      line: 'Foreign key `c` on `pet` changes: it is enforced again.'
    },
    {
      name: 'a NOT ENFORCED constraint made enforced and NOT VALID',
      before: { enforced: false, validated: false },
      after: { validated: false },
      line: 'Foreign key `c` on `pet` changes: it is enforced again and NOT VALID.'
    },
    {
      name: 'a NOT VALID constraint turned NOT ENFORCED',
      before: { validated: false },
      after: { enforced: false, validated: false },
      line: 'Foreign key `c` on `pet` changes: it becomes NOT ENFORCED.'
    }
  ])(
    'tells $name by the state it ends in, from the diff of two snapshots',
    ({ before, after, line }) => {
      const base = { oid: 7, kind: 'foreign-key' as const };
      const earlier = constraint('c', 'FOREIGN KEY (a) REFERENCES t(id)', { ...base, ...before });
      const later = constraint('c', 'FOREIGN KEY (a) REFERENCES t(id) NOT ENFORCED', {
        ...base,
        ...after
      });

      const changes = diffSnapshots(petWith([earlier], []), petWith([later], []), {
        sameDatabase: true
      });

      expect(changes.map(changeLine)).toEqual([line]);
    }
  );

  test('tells a unique constraint made again DEFERRABLE, from the diff of two snapshots', () => {
    const plain = constraint('u', 'UNIQUE (a)', { oid: 7 });
    const deferrable = constraint('u', 'UNIQUE (a) DEFERRABLE', { oid: 8, deferrable: true });

    const changes = diffSnapshots(petWith([plain], []), petWith([deferrable], []), {
      sameDatabase: true
    });

    expect(changes.map(changeLine)).toEqual([
      'Unique constraint `u` on `pet` changes: it becomes deferrable.'
    ]);
  });

  // The flag-only changes of a constraint and an index whose printed definitions differ because
  // they print the flag, each told by its flag words alone
  test.each([
    {
      flag: 'validated, false to true',
      field: 'validated',
      before: ['FOREIGN KEY (a) REFERENCES t(id) NOT VALID', { validated: false }],
      after: ['FOREIGN KEY (a) REFERENCES t(id)', {}],
      line: 'Unique constraint `c` on `pet` changes: it is validated.'
    },
    {
      flag: 'validated, true to false',
      field: 'validated',
      before: ['FOREIGN KEY (a) REFERENCES t(id)', {}],
      after: ['FOREIGN KEY (a) REFERENCES t(id) NOT VALID', { validated: false }],
      line: 'Unique constraint `c` on `pet` changes: it becomes NOT VALID.'
    },
    {
      flag: 'deferrable, false to true',
      field: 'deferrable',
      before: ['UNIQUE (a)', {}],
      after: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
      line: 'Unique constraint `c` on `pet` changes: it becomes deferrable.'
    },
    {
      flag: 'deferrable, true to false',
      field: 'deferrable',
      before: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
      after: ['UNIQUE (a)', {}],
      line: 'Unique constraint `c` on `pet` changes: it is no longer deferrable.'
    },
    {
      flag: 'deferred, false to true',
      field: 'deferred',
      before: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
      after: ['UNIQUE (a) DEFERRABLE INITIALLY DEFERRED', { deferrable: true, deferred: true }],
      line: 'Unique constraint `c` on `pet` changes: it becomes initially deferred.'
    },
    {
      flag: 'deferred, true to false',
      field: 'deferred',
      before: ['UNIQUE (a) DEFERRABLE INITIALLY DEFERRED', { deferrable: true, deferred: true }],
      after: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
      line: 'Unique constraint `c` on `pet` changes: it becomes initially immediate.'
    }
  ] as const)(
    'tells the flag $flag of a constraint without the definition, which only prints it',
    ({ field, before, after, line }) => {
      // Only the flag is a field that differs: the printed definitions differ by the flag's words
      const change: Change = {
        type: 'constraint-changed',
        table: at('pet'),
        before: constraint('c', before[0], before[1]),
        after: constraint('c', after[0], after[1]),
        fields: [field]
      };

      expect(changeLine(change)).toBe(line);
    }
  );

  test('tells an index renamed and made INVALID in one migration by the flag words alone', () => {
    const valid = indexOf('old_i', 'CREATE INDEX old_i ON public.pet USING btree (a)', {
      oid: 7
    });
    const invalid = indexOf('new_i', 'CREATE INDEX new_i ON public.pet USING btree (a)', {
      oid: 7,
      valid: false
    });

    expect(
      changeLine({
        type: 'index-changed',
        table: at('pet'),
        before: valid,
        after: invalid,
        fields: ['valid']
      })
    ).toBe('Index `new_i` on `pet` changes: it becomes INVALID.');
  });

  test('tells the definition and then the flag when a field that is no flag differs too', () => {
    expect(
      changeLine({
        type: 'constraint-changed',
        table: at('pet'),
        before: constraint('c', 'UNIQUE (a)', { columns: [1] }),
        after: constraint('c', 'UNIQUE (b) DEFERRABLE', { columns: [2], deferrable: true }),
        fields: ['columns', 'deferrable']
      })
    ).toBe(
      'Unique constraint `c` on `pet` changes: definition changes from `UNIQUE (a)` to `UNIQUE (b) DEFERRABLE`; it becomes deferrable.'
    );
  });

  test('tells a constraint NOT VALID on one of two databases by the definition and the flag', () => {
    const notValid = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id) NOT VALID', {
      oid: 7,
      kind: 'foreign-key',
      validated: false
    });
    const validated = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id)', {
      oid: 70,
      kind: 'foreign-key'
    });

    const changes = diffSnapshots(petWith([validated], []), petWith([notValid], []), {
      sameDatabase: false
    });

    expect(changes.map(changeLine)).toEqual([
      'Foreign key `fk` on `pet` changes: definition changes from `FOREIGN KEY (a) REFERENCES t(id)` to `FOREIGN KEY (a) REFERENCES t(id) NOT VALID`; it becomes NOT VALID.'
    ]);
  });

  test('tells an index made again that comes back INVALID, from the diff of two snapshots', () => {
    const valid = indexOf('i', 'CREATE INDEX i ON public.pet USING btree (a)', { oid: 7 });
    const invalid = indexOf('i', 'CREATE INDEX i ON public.pet USING btree (a)', {
      oid: 8,
      valid: false
    });

    const changes = diffSnapshots(petWith([], [valid]), petWith([], [invalid]), {
      sameDatabase: true
    });

    expect(changes.map(changeLine)).toEqual(['Index `i` on `pet` changes: it becomes INVALID.']);
  });

  test('tells a kept index that goes INVALID, from the diff of two snapshots', () => {
    const valid = indexOf('i', 'CREATE INDEX i ON public.pet USING btree (a)', { oid: 7 });
    const invalid = indexOf('i', 'CREATE INDEX i ON public.pet USING btree (a)', {
      oid: 7,
      valid: false
    });

    const changes = diffSnapshots(petWith([], [valid]), petWith([], [invalid]), {
      sameDatabase: true
    });

    expect(changes.map(changeLine)).toEqual(['Index `i` on `pet` changes: it becomes INVALID.']);
  });

  test('names a constraint and an index renamed and changed by the later name, from the diff', () => {
    const oldKey = constraint('old_u', 'UNIQUE (a)', { oid: 7 });
    const newKey = constraint('new_u', 'UNIQUE (a)', { oid: 7, deferrable: true });
    const oldIndex = indexOf('old_i', 'D', { oid: 8 });
    const newIndex = indexOf('new_i', 'D', { oid: 8, valid: false });

    const changes = diffSnapshots(petWith([oldKey], [oldIndex]), petWith([newKey], [newIndex]), {
      sameDatabase: true
    });

    expect(changes.map(changeLine)).toEqual([
      'Constraint `old_u` on `pet` is renamed to `new_u`.',
      'Unique constraint `new_u` on `pet` changes: it becomes deferrable.',
      'Index `old_i` on `pet` is renamed to `new_i`.',
      'Index `new_i` on `pet` changes: it becomes INVALID.'
    ]);
  });

  test('tells the bare stored form of a constraint when no field has a cause to name', () => {
    expect(changeLine(samePrinted(['definition']))).toBe(
      'Unique constraint `c` on `pet` changes: its stored form changes.'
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
        before: indexOf('i', 'D'),
        after: indexOf('i', 'D', { valid: false }),
        fields: ['valid']
      })
    ).toBe('Index `i` on `pet` changes: it becomes INVALID.');
    expect(
      changeLine({
        type: 'index-changed',
        table: at('pet'),
        before: indexOf('i', 'D'),
        after: indexOf('i', 'D', { options: ['fillfactor=70'] }),
        fields: ['options']
      })
    ).toBe('Index `i` on `pet` changes: its stored form changes.');
  });

  test('tells an index made valid, and a unique index changed, with the definition first', () => {
    expect(
      changeLine({
        type: 'index-changed',
        table: at('pet'),
        before: indexOf('i', 'D', { unique: true, valid: false }),
        after: indexOf('i', 'E', { unique: true }),
        fields: ['definition', 'valid']
      })
    ).toBe(
      'Unique index `i` on `pet` changes: definition changes from `D` to `E`; it becomes valid.'
    );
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

  test.each([
    ['primary-key', 'Primary key'],
    ['unique', 'Unique constraint'],
    ['foreign-key', 'Foreign key'],
    ['check', 'Check constraint'],
    ['exclusion', 'Exclusion constraint']
  ] as const)(
    'tells a %s made again under its name by its noun, as made again and not as dropped',
    (kind, noun) => {
      const line = changeLine({
        type: 'constraint-made-again',
        table: at('t'),
        before: constraint('x', 'D', { kind, oid: 1 }),
        after: constraint('x', 'D', { kind, oid: 2 })
      });

      expect(line).toBe(`${noun} \`x\` on \`t\` is made again, the same rule.`);
    }
  );

  test('tells a foreign key and a unique constraint made again under their name, literally', () => {
    const lines = [
      changeLine({
        type: 'constraint-made-again',
        table: at('t'),
        before: constraint('x', 'D', { kind: 'foreign-key', oid: 1 }),
        after: constraint('x', 'D', { kind: 'foreign-key', oid: 2 })
      }),
      changeLine({
        type: 'constraint-made-again',
        table: at('t'),
        before: constraint('u', 'D', { kind: 'unique', oid: 1 }),
        after: constraint('u', 'D', { kind: 'unique', oid: 2 })
      })
    ];

    expect(lines).toEqual([
      'Foreign key `x` on `t` is made again, the same rule.',
      'Unique constraint `u` on `t` is made again, the same rule.'
    ]);
  });

  test('tells a unique constraint made again under two names as dropped and added again', () => {
    const line = changeLine({
      type: 'constraint-made-again',
      table: at('t'),
      before: constraint('u', 'D', { kind: 'unique', oid: 1 }),
      after: constraint('v', 'D', { kind: 'unique', oid: 2 })
    });

    expect(line).toBe(
      'Unique constraint `u` on `t` is dropped and added again as `v`, the same rule.'
    );
  });

  test('says NOT ENFORCED for a constraint added, as NOT ENFORCED and not as NOT VALID, and not for one removed', () => {
    const notEnforced = constraint('ck', 'CHECK ((a > 0)) NOT ENFORCED', {
      kind: 'check',
      enforced: false,
      validated: false
    });

    expect(changeLine({ type: 'constraint-added', table: at('t'), constraint: notEnforced })).toBe(
      'Check constraint `ck` on `t` is added as NOT ENFORCED: `CHECK ((a > 0)) NOT ENFORCED`.'
    );
    expect(
      changeLine({ type: 'constraint-removed', table: at('t'), constraint: notEnforced })
    ).toBe('Check constraint `ck` on `t` is removed: `CHECK ((a > 0)) NOT ENFORCED`.');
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
    const span2 = '``a`b\\n# @xx``';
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
        type: 'constraint-made-again',
        table: at(hostile),
        before: constraint(hostile, hostile),
        after: constraint(hostile, hostile, { oid: 2 })
      }),
      changeLine({
        type: 'index-added',
        table: at(hostile),
        index: indexOf(hostile, hostile)
      }),
      changeLine({
        type: 'constraint-changed',
        table: at(hostile),
        before: constraint(hostile, hostile),
        after: constraint(hostile, `${hostile}x`, { deferrable: true }),
        fields: ['definition', 'deferrable']
      }),
      changeLine({
        type: 'index-changed',
        table: at(hostile),
        before: indexOf(hostile, hostile),
        after: indexOf(hostile, `${hostile}x`, { valid: false }),
        fields: ['definition', 'valid']
      })
    ];

    expect(lines).toEqual([
      `Enum type ${span} is added with ${span}.`,
      `Label ${span} is removed from enum type ${span}.`,
      `Constraint ${span} on ${span} is renamed to ${span}.`,
      `Unique constraint ${span} on ${span} is added: ${span}.`,
      `Unique constraint ${span} on ${span} is made again, the same rule.`,
      `Index ${span} on ${span} is added: ${span}.`,
      `Unique constraint ${span} on ${span} changes: definition changes from ${span} to ${span2}; it becomes deferrable.`,
      `Index ${span} on ${span} changes: definition changes from ${span} to ${span2}; it becomes INVALID.`
    ]);
  });

  // A change made after a rename holds the earlier name in `before`; the line names the object by
  // the later name in `after`
  test('names a renamed and changed constraint or index by its later name', () => {
    const lines = [
      changeLine({
        type: 'constraint-changed',
        table: at('pet'),
        before: constraint('old', 'D'),
        after: constraint('new', 'D', { deferrable: true }),
        fields: ['deferrable']
      }),
      changeLine({
        type: 'index-changed',
        table: at('pet'),
        before: indexOf('old', 'D'),
        after: indexOf('new', 'D', { valid: false }),
        fields: ['valid']
      })
    ];

    expect(lines).toEqual([
      'Unique constraint `new` on `pet` changes: it becomes deferrable.',
      'Index `new` on `pet` changes: it becomes INVALID.'
    ]);
  });

  test('shows a column added NOT NULL NOT VALID, and one virtual, in its traits', () => {
    const lines = [
      changeLine({
        type: 'column-added',
        table: at('users'),
        column: { ...column('age'), notNull: true, notNullValidated: false }
      }),
      changeLine({
        type: 'column-added',
        table: at('users'),
        column: { ...column('total'), generated: 'a + b', generatedKind: 'virtual' }
      }),
      changeLine({
        type: 'column-added',
        table: at('users'),
        column: {
          ...column('both'),
          notNull: true,
          notNullValidated: false,
          generated: 'a + b',
          generatedKind: 'virtual'
        }
      }),
      changeLine({
        type: 'column-added',
        table: at('users'),
        column: { ...column('kept'), generated: 'a + b', generatedKind: 'stored' }
      })
    ];

    expect(lines).toEqual([
      'Column `users.age` is added (`integer`, NOT NULL (NOT VALID)).',
      'Column `users.total` is added (`integer`, generated, virtual).',
      'Column `users.both` is added (`integer`, NOT NULL (NOT VALID), generated, virtual).',
      'Column `users.kept` is added (`integer`).'
    ]);
  });

  test('tells a NOT NULL added NOT VALID as such, and one added plain without it', () => {
    const notValid = changeLine({
      type: 'column-changed',
      table: at('users'),
      column: 'age',
      fields: { notNull: { before: false, after: true } },
      notNullNotValid: true
    });
    const plain = changeLine({
      type: 'column-changed',
      table: at('users'),
      column: 'age',
      fields: { notNull: { before: false, after: true } }
    });

    expect([notValid, plain]).toEqual([
      'Column `users.age` changes: NOT NULL is added as NOT VALID.',
      'Column `users.age` changes: NOT NULL is added.'
    ]);
  });

  test('tells the validity of a NOT NULL that moves while the column stays NOT NULL', () => {
    const lines = [true, false].map((after) =>
      changeLine({
        type: 'column-changed',
        table: at('users'),
        column: 'age',
        fields: { notNullValidated: { before: !after, after } }
      })
    );

    expect(lines).toEqual([
      'Column `users.age` changes: NOT NULL is validated.',
      'Column `users.age` changes: NOT NULL becomes NOT VALID.'
    ]);
  });

  test('tells a generation that goes from stored to virtual, a sentence of its own', () => {
    const line = changeLine({
      type: 'column-changed',
      table: at('orders'),
      column: 'total',
      fields: { generatedKind: { before: 'stored', after: 'virtual' } }
    });

    expect(line).toBe('Column `orders.total` changes: generation changes from stored to virtual.');
  });

  test('tells an expression added or dropped as virtual where the column is, and one changed plainly', () => {
    const lines = [
      changeLine({
        type: 'column-changed',
        table: at('orders'),
        column: 'total',
        fields: {
          generated: { before: null, after: 'a + b' },
          generatedKind: { before: null, after: 'virtual' }
        }
      }),
      changeLine({
        type: 'column-changed',
        table: at('orders'),
        column: 'total',
        fields: {
          generated: { before: 'a + b', after: null },
          generatedKind: { before: 'virtual', after: null }
        }
      }),
      changeLine({
        type: 'column-changed',
        table: at('orders'),
        column: 'total',
        fields: {
          generated: { before: null, after: 'a + b' },
          generatedKind: { before: null, after: 'stored' }
        }
      }),
      changeLine({
        type: 'column-changed',
        table: at('orders'),
        column: 'total',
        fields: { generated: { before: 'a + b', after: 'a * b' } }
      }),
      changeLine({
        type: 'column-changed',
        table: at('orders'),
        column: 'total',
        fields: {
          generated: { before: 'a + b', after: 'a * b' },
          generatedKind: { before: 'stored', after: 'virtual' }
        }
      })
    ];

    expect(lines).toEqual([
      'Column `orders.total` changes: virtual expression is added: `a + b`.',
      'Column `orders.total` changes: virtual expression is dropped: `a + b`.',
      'Column `orders.total` changes: expression is added: `a + b`.',
      'Column `orders.total` changes: expression changes from `a + b` to `a * b`.',
      'Column `orders.total` changes: expression changes from `a + b` to `a * b`; generation changes from stored to virtual.'
    ]);
  });

  test('shows a column added with no extras by its type alone', () => {
    const line = changeLine({ type: 'column-added', table: at('users'), column: column('age') });

    expect(line).toBe('Column `users.age` is added (`integer`).');
  });
});
