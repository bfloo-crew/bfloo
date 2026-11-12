// `diffSnapshots` on hand-built snapshots: every kind of change, both ways of matching (by ids in
// one database, by names across two), the order of the changes, and what is not a change

import { describe, expect, test } from 'bun:test';

import type {
  ConstraintReference,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotTable
} from '../snapshot/types.ts';
import { diffSnapshots } from './compare.ts';
import type { Change } from './types.ts';

// The oids a test column's printed types stand for; any other type gets a fixed oid of its own
const TYPE_OIDS = new Map([
  ['integer', 23],
  ['bigint', 20],
  ['text', 25]
]);

// A column with the fields a test doesn't care about at their plain values. Its stored fields
// follow its printed ones (one type, one oid; one default text, one stored form), unless the
// test sets them
function column(attnum: number, name: string, rest: Partial<SnapshotColumn> = {}): SnapshotColumn {
  const printed = { type: 'integer', default: null, generated: null, collation: null, ...rest };
  return {
    attnum,
    name,
    type: 'integer',
    notNull: false,
    default: null,
    identity: null,
    generated: null,
    collation: null,
    typeOid: TYPE_OIDS.get(printed.type) ?? 9999,
    typeModifier: -1,
    collationOid: printed.collation === null ? 0 : printed.collation === '"C"' ? 950 : 951,
    defaultStored: printed.default,
    generatedStored: printed.generated,
    ...rest
  };
}

// A table in `public` with the given columns and no constraints, unless the test says otherwise
function table(oid: number, name: string, columns: SnapshotColumn[], rest = {}): SnapshotTable {
  return { oid, namespace: 'public', name, kind: 'table', columns, constraints: [], ...rest };
}

// A unique constraint on the columns given, printed as PostgreSQL prints it, unless the test sets
// other fields; a rename of a column it uses changes the printed text and nothing else
function constraint(
  oid: number,
  name: string,
  columns: number[],
  rest: Partial<SnapshotConstraint> = {}
): SnapshotConstraint {
  return {
    oid,
    name,
    kind: 'unique',
    definition: `UNIQUE (${columns.join(', ')})`,
    columns,
    deferrable: false,
    deferred: false,
    validated: true,
    references: null,
    checkStored: null,
    ...rest
  };
}

// A foreign key from the columns given to the table `oid` 50, with PostgreSQL's default actions,
// unless the test sets other fields of its reference
function foreignKey(
  oid: number,
  name: string,
  columns: number[],
  reference: Partial<ConstraintReference> = {}
): SnapshotConstraint {
  return constraint(oid, name, columns, {
    kind: 'foreign-key',
    definition: `FOREIGN KEY (${columns.join(', ')}) REFERENCES other.parent(id)`,
    references: {
      tableOid: 50,
      namespace: 'other',
      name: 'parent',
      columns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      match: 'simple',
      ...reference
    }
  });
}

// A check on the first column, with a stored form of the test's choosing
function check(oid: number, name: string, stored: string, rest: Partial<SnapshotConstraint> = {}) {
  return constraint(oid, name, [1], {
    kind: 'check',
    definition: 'CHECK ((a > 0))',
    checkStored: stored,
    ...rest
  });
}

// The fields each constraint change of a diff names, in the diff's order
function fieldsOf(changes: Change[]) {
  return changes.map((change) => (change.type === 'constraint-changed' ? change.fields : []));
}

// A snapshot of a table `users` with one column and the constraints given
function withConstraints(...constraints: SnapshotConstraint[]): Snapshot {
  return snapshot(table(1, 'users', [column(1, 'id')], { constraints }));
}

// A snapshot of tables, as given, with nothing left out: the diff compares tables only
function snapshot(...tables: SnapshotTable[]): Snapshot {
  return { tables, leftOut: [] };
}

// The names a change of the `public.users` table carries
const users = { namespace: 'public', name: 'users' };

describe('diffSnapshots', () => {
  describe('in one database', () => {
    const same = { sameDatabase: true };

    test('gives no change for identical snapshots', () => {
      const one = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));

      expect(diffSnapshots(one, one, same)).toEqual([]);
    });

    test('gives no change for two empty snapshots', () => {
      expect(diffSnapshots(snapshot(), snapshot(), same)).toEqual([]);
    });

    test('adds a table without listing its columns', () => {
      const after = snapshot(table(1, 'users', [column(1, 'id')], { kind: 'partitioned' }));

      expect(diffSnapshots(snapshot(), after, same)).toEqual([
        { type: 'table-added', table: users, tableKind: 'partitioned' }
      ]);
    });

    test('removes a table without listing its columns', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, snapshot(), same)).toEqual([
        { type: 'table-removed', table: users, tableKind: 'table' }
      ]);
    });

    test('tells a table renamed from one dropped and added by its oid', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'people', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-renamed', before: users, after: { namespace: 'public', name: 'people' } }
      ]);
    });

    test('tells a table dropped and created again from a rename by its oid', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(2, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-removed', table: users, tableKind: 'table' },
        { type: 'table-added', table: users, tableKind: 'table' }
      ]);
    });

    test('tells a table moved to another schema', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'users', [column(1, 'id')], { namespace: 'audit' }));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-moved', before: users, after: { namespace: 'audit', name: 'users' } }
      ]);
    });

    test('gives a table moved and renamed at once as one change', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const moved = table(1, 'people', [column(1, 'id')], { namespace: 'audit' });

      expect(diffSnapshots(before, snapshot(moved), same)).toEqual([
        { type: 'table-moved', before: users, after: { namespace: 'audit', name: 'people' } }
      ]);
    });

    test('adds and removes columns, each with all its fields', () => {
      const gone = column(2, 'old', { type: 'text', notNull: true });
      const fresh = column(3, 'fresh', { default: '0' });
      const before = snapshot(table(1, 'users', [column(1, 'id'), gone]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), fresh]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-removed', table: users, column: gone },
        { type: 'column-added', table: users, column: fresh }
      ]);
    });

    test('tells a column renamed from one dropped and added by its attnum', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'mail')]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-renamed', table: users, attnum: 2, before: 'mail', after: 'email' }
      ]);
    });

    test('gives a column dropped and added again under its name as a removal and an addition', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), column(3, 'email')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-removed', table: users, column: column(2, 'email') },
        { type: 'column-added', table: users, column: column(3, 'email') }
      ]);
    });

    test('tells two columns swapped by name from their attnums', () => {
      const before = snapshot(table(1, 'users', [column(1, 'a'), column(2, 'b')]));
      const after = snapshot(table(1, 'users', [column(1, 'b'), column(2, 'a')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-renamed', table: users, attnum: 1, before: 'a', after: 'b' },
        { type: 'column-renamed', table: users, attnum: 2, before: 'b', after: 'a' }
      ]);
    });

    test('gives one change for a column with several fields changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            type: 'bigint',
            notNull: true,
            default: null,
            identity: 'always',
            generated: '(1 + 1)',
            collation: '"C"'
          })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: {
            type: { before: 'integer', after: 'bigint' },
            notNull: { before: false, after: true },
            default: { before: '1', after: null },
            identity: { before: null, after: 'always' },
            generated: { before: null, after: '(1 + 1)' },
            collation: { before: null, after: '"C"' }
          }
        }
      ]);
    });

    test('lists only the fields that changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { identity: 'always' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { identity: 'by default' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { identity: { before: 'always', after: 'by default' } }
        }
      ]);
    });

    test('tells a column whose default alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { default: '2' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { default: { before: '1', after: '2' } }
        }
      ]);
    });

    test('tells a column whose generation expression alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { generated: '(1 + 1)' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { generated: '(2 + 2)' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { generated: { before: '(1 + 1)', after: '(2 + 2)' } }
        }
      ]);
    });

    test('tells a column whose collation alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: '"C"' })]));
      const after = snapshot(table(1, 'users', [column(1, 'id', { collation: '"POSIX"' })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { collation: { before: '"C"', after: '"POSIX"' } }
        }
      ]);
    });

    test('tells a type changed by its modifier, with the printed type before and after', () => {
      const varchar20 = { type: 'character varying(20)', typeOid: 1043, typeModifier: 24 };
      const before = snapshot(table(1, 'users', [column(1, 'id', varchar20)]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', { ...varchar20, type: 'character varying(30)', typeModifier: 34 })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: {
            type: { before: 'character varying(20)', after: 'character varying(30)' }
          }
        }
      ]);
    });

    test('tells a type changed by its oid alone, with the printed type before and after', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { type: 'public.mood' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { type: 'public.mood', typeOid: 4242 })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { type: { before: 'public.mood', after: 'public.mood' } }
        }
      ]);
    });

    test('gives no change for a type, default, expression and collation printed anew', () => {
      // Each printed field follows another object's rename; what PostgreSQL stores is the same
      const stored = {
        typeOid: 4242,
        collationOid: 950,
        defaultStored: '{FUNCEXPR 1}',
        generatedStored: '{OPEXPR 1}'
      };
      const was = column(1, 'id', {
        ...stored,
        type: 'public.mood',
        default: "nextval('s1'::regclass)",
        generated: '(a * 2)',
        collation: '"C"'
      });
      const now = column(1, 'id', {
        ...stored,
        type: 'public.feeling',
        default: "nextval('s2'::regclass)",
        generated: '(b * 2)',
        collation: 's.c'
      });

      expect(
        diffSnapshots(snapshot(table(1, 'users', [was])), snapshot(table(1, 'users', [now])), same)
      ).toEqual([]);
    });

    test('tells a default changed in its stored form and its printed one', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { default: '2', defaultStored: 'other' })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { default: { before: '1', after: '2' } }
        }
      ]);
    });

    test('tells a generation expression changed in its stored form and its printed one', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { generated: '(a * 2)' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { generated: '(a * 3)', generatedStored: 'other' })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { generated: { before: '(a * 2)', after: '(a * 3)' } }
        }
      ]);
    });

    test('gives no change for a default and an expression stored anew but printed alike', () => {
      // A type cast again re-parses a default, which may store it otherwise and print it alike
      const before = snapshot(
        table(1, 'users', [column(1, 'id', { default: '1', generated: '(a * 2)' })])
      );
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            default: '1',
            defaultStored: 'other',
            generated: '(a * 2)',
            generatedStored: 'other'
          })
        ])
      );

      expect(diffSnapshots(before, after, same)).toEqual([]);
    });

    test('tells a collation changed by its oid, with the printed one before and after', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { collation: 's.c' })]));
      const after = snapshot(
        table(1, 'users', [column(1, 'id', { collation: 's.c', collationOid: 7 })])
      );

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { collation: { before: 's.c', after: 's.c' } }
        }
      ]);
    });

    test('tells a column whose nullability alone changed', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id', { notNull: true })]));
      const after = snapshot(table(1, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { notNull: { before: true, after: false } }
        }
      ]);
    });

    test('gives a column renamed and changed at once as two changes, by its new name', () => {
      const before = snapshot(table(1, 'users', [column(1, 'mail')]));
      const after = snapshot(table(1, 'users', [column(1, 'email', { notNull: true })]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'column-renamed', table: users, attnum: 1, before: 'mail', after: 'email' },
        {
          type: 'column-changed',
          table: users,
          column: 'email',
          fields: { notNull: { before: false, after: true } }
        }
      ]);
    });

    test('names the columns of a renamed table by its new name', () => {
      const people = { namespace: 'public', name: 'people' };
      const before = snapshot(table(1, 'users', [column(1, 'mail')]));
      const after = snapshot(table(1, 'people', [column(1, 'email')]));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-renamed', before: users, after: people },
        { type: 'column-renamed', table: people, attnum: 1, before: 'mail', after: 'email' }
      ]);
    });

    test('puts a table’s own change before its columns, and its columns in attnum order', () => {
      const before = snapshot(table(1, 'users', [column(1, 'a'), column(2, 'b'), column(3, 'c')]));
      const after = snapshot(
        table(1, 'people', [column(1, 'a2'), column(3, 'c', { type: 'text' }), column(4, 'd')])
      );

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        {
          type: 'table-renamed',
          before: users,
          after: { namespace: 'public', name: 'people' }
        },
        {
          type: 'column-renamed',
          table: { namespace: 'public', name: 'people' },
          attnum: 1,
          before: 'a',
          after: 'a2'
        },
        {
          type: 'column-removed',
          table: { namespace: 'public', name: 'people' },
          column: column(2, 'b')
        },
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 'people' },
          column: 'c',
          fields: { type: { before: 'integer', after: 'text' } }
        },
        {
          type: 'column-added',
          table: { namespace: 'public', name: 'people' },
          column: column(4, 'd')
        }
      ]);
    });

    test('orders tables by schema and name, whatever order they are given in', () => {
      const before = snapshot();
      const after = snapshot(
        table(1, 'users', [], { namespace: 'public' }),
        table(2, 'zebra', [], { namespace: 'audit' }),
        table(3, 'apple', [], { namespace: 'public' }),
        table(4, 'Zed', [], { namespace: 'public' })
      );

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        {
          type: 'table-added',
          table: { namespace: 'audit', name: 'zebra' },
          tableKind: 'table'
        },
        { type: 'table-added', table: { namespace: 'public', name: 'Zed' }, tableKind: 'table' },
        { type: 'table-added', table: { namespace: 'public', name: 'apple' }, tableKind: 'table' },
        { type: 'table-added', table: users, tableKind: 'table' }
      ]);
    });

    test('orders names by their UTF-8 bytes, as the snapshot is read', () => {
      const before = snapshot();
      const after = snapshot(table(1, '\u{10000}', []), table(2, '｡', []));

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        { type: 'table-added', table: { namespace: 'public', name: '｡' }, tableKind: 'table' },
        {
          type: 'table-added',
          table: { namespace: 'public', name: '\u{10000}' },
          tableKind: 'table'
        }
      ]);
    });

    test('orders a removed table by its earlier name among the kept ones', () => {
      const before = snapshot(table(1, 'b', []), table(2, 'a', []), table(3, 'c', []));
      const after = snapshot(table(1, 'b', []), table(3, 'd', []));

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        { type: 'table-removed', table: { namespace: 'public', name: 'a' }, tableKind: 'table' },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'c' },
          after: { namespace: 'public', name: 'd' }
        }
      ]);
    });

    test('orders a kept table by its later name, not its earlier', () => {
      const before = snapshot(table(1, 'a_old', []), table(2, 'm', []), table(3, 'q', []));
      const after = snapshot(table(1, 'z_new', []), table(2, 'm', []));

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        { type: 'table-removed', table: { namespace: 'public', name: 'q' }, tableKind: 'table' },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'a_old' },
          after: { namespace: 'public', name: 'z_new' }
        }
      ]);
    });

    test('orders a kept table by its later schema, not its earlier', () => {
      const before = snapshot(
        table(1, 'users', [], { namespace: 'z' }),
        table(2, 'x', [], { namespace: 'm' })
      );
      const after = snapshot(
        table(1, 'users', [], { namespace: 'a' }),
        table(2, 'y', [], { namespace: 'm' })
      );

      const changes = diffSnapshots(before, after, same);

      expect(changes).toEqual([
        {
          type: 'table-moved',
          before: { namespace: 'z', name: 'users' },
          after: { namespace: 'a', name: 'users' }
        },
        {
          type: 'table-renamed',
          before: { namespace: 'm', name: 'x' },
          after: { namespace: 'm', name: 'y' }
        }
      ]);
    });

    test('removes a partitioned table with its kind', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')], { kind: 'partitioned' }));

      expect(diffSnapshots(before, snapshot(), same)).toEqual([
        { type: 'table-removed', table: users, tableKind: 'partitioned' }
      ]);
    });

    test('tells two tables that swapped names by their oids', () => {
      const before = snapshot(table(1, 'a', []), table(2, 'b', []));
      const after = snapshot(table(1, 'b', []), table(2, 'a', []));

      expect(diffSnapshots(before, after, same)).toEqual([
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'b' },
          after: { namespace: 'public', name: 'a' }
        },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'a' },
          after: { namespace: 'public', name: 'b' }
        }
      ]);
    });

    test('puts a removed table before a kept one that took its name', () => {
      const before = snapshot(table(1, 'a', []), table(2, 'b', []));
      const after = snapshot(table(2, 'a', []));

      expect(diffSnapshots(before, after, same)).toEqual([
        { type: 'table-removed', table: { namespace: 'public', name: 'a' }, tableKind: 'table' },
        {
          type: 'table-renamed',
          before: { namespace: 'public', name: 'b' },
          after: { namespace: 'public', name: 'a' }
        }
      ]);
    });

    test('does not change the snapshots it is given', () => {
      const before = snapshot(table(1, 'users', [column(2, 'b'), column(1, 'a')]));
      const after = snapshot(table(1, 'users', [column(1, 'a')]));
      const copy = structuredClone({ before, after });

      diffSnapshots(before, after, same);

      expect({ before, after }).toEqual(copy);
    });

    describe('constraints', () => {
      test('adds a constraint to a kept table', () => {
        const added = constraint(7, 'u', [1]);

        expect(diffSnapshots(withConstraints(), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added }
        ]);
      });

      test('removes a constraint from a kept table', () => {
        const removed = constraint(7, 'u', [1]);

        expect(diffSnapshots(withConstraints(removed), withConstraints(), same)).toEqual([
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      test('gives no change for a constraint of the same name and definition with a new oid', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(constraint(8, 'u', [1]));

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('keeps a removal and an addition when the same name has another definition', () => {
        const removed = constraint(7, 'u', [1]);
        const added = constraint(8, 'u', [1, 2]);

        expect(diffSnapshots(withConstraints(removed), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: removed }
        ]);
      });

      test('renames a constraint that keeps its oid', () => {
        const before = withConstraints(constraint(7, 'old', [1]));
        const after = withConstraints(constraint(7, 'new', [1]));

        expect(diffSnapshots(before, after, same)).toEqual([
          { type: 'constraint-renamed', table: users, oid: 7, before: 'old', after: 'new' }
        ]);
      });

      test('gives no change when only the printed definition changed', () => {
        const before = withConstraints(constraint(7, 'u', [1, 2]));
        const after = withConstraints(
          constraint(7, 'u', [1, 2], { definition: 'UNIQUE (renamed, b)' })
        );

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('gives no change when only a check’s printed definition changed', () => {
        const before = withConstraints(check(7, 'c', '{A}'));
        const after = withConstraints(check(7, 'c', '{A}', { definition: 'CHECK ((aa > 0))' }));

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      test('tells a check whose stored expression changed', () => {
        const before = withConstraints(check(7, 'c', '{A}'));
        const after = withConstraints(check(7, 'c', '{B}', { definition: 'CHECK ((a > 1))' }));

        expect(diffSnapshots(before, after, same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            constraint: 'c',
            fields: ['check'],
            definition: { before: 'CHECK ((a > 0))', after: 'CHECK ((a > 1))' }
          }
        ]);
      });

      test('tells the columns a constraint covers changed', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(constraint(7, 'u', [1, 2]));

        expect(diffSnapshots(before, after, same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            constraint: 'u',
            fields: ['columns'],
            definition: { before: 'UNIQUE (1)', after: 'UNIQUE (1, 2)' }
          }
        ]);
      });

      test('tells the table or the columns a foreign key points at changed', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const otherTable = withConstraints(foreignKey(7, 'fk', [1], { tableOid: 51 }));
        const otherColumns = withConstraints(foreignKey(7, 'fk', [1], { columns: [2] }));

        expect([
          fieldsOf(diffSnapshots(before, otherTable, same)),
          fieldsOf(diffSnapshots(before, otherColumns, same))
        ]).toEqual([[['references']], [['references']]]);
      });

      test('gives no change when the table a foreign key points at is renamed or moved', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints({
          ...foreignKey(7, 'fk', [1], { name: 'renamed', namespace: 'other2' }),
          definition: 'FOREIGN KEY (1) REFERENCES other2.renamed(id)'
        });

        expect(diffSnapshots(before, after, same)).toEqual([]);
      });

      // A hand-built case: PostgreSQL never changes a constraint's kind under its oid
      test('tells a reference that appears or goes as a change of the reference', () => {
        const plain = withConstraints(constraint(7, 'fk', [1]));
        const pointing = withConstraints(foreignKey(7, 'fk', [1]));

        expect([
          fieldsOf(diffSnapshots(plain, pointing, same)),
          fieldsOf(diffSnapshots(pointing, plain, same))
        ]).toEqual([[['references']], [['references']]]);
      });

      test('tells a foreign key’s actions and match type changed, each its own field', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(
          foreignKey(7, 'fk', [1], { onUpdate: 'cascade', onDelete: 'set null', match: 'full' })
        );

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([
          ['onUpdate', 'onDelete', 'match']
        ]);
      });

      test('tells deferrable, deferred and validated changed, each its own field', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(
          constraint(7, 'u', [1], { deferrable: true, deferred: true, validated: false })
        );

        expect(fieldsOf(diffSnapshots(before, after, same))).toEqual([
          ['deferrable', 'deferred', 'validated']
        ]);
      });

      test('tells a constraint made valid as a change of validated alone', () => {
        const before = withConstraints(
          check(7, 'c', '{A}', { validated: false, definition: 'CHECK ((a > 0)) NOT VALID' })
        );
        const after = withConstraints(check(7, 'c', '{A}'));

        expect(diffSnapshots(before, after, same)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            constraint: 'c',
            fields: ['validated'],
            definition: { before: 'CHECK ((a > 0)) NOT VALID', after: 'CHECK ((a > 0))' }
          }
        ]);
      });

      test('tells a constraint dropped and added under its name with other flags as a removal and an addition', () => {
        const dropped = constraint(7, 'u', [1]);
        const added = constraint(8, 'u', [1], { deferrable: true });

        expect(diffSnapshots(withConstraints(dropped), withConstraints(added), same)).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: dropped }
        ]);
      });

      test('gives a rename and then the change of the same constraint', () => {
        const before = withConstraints(constraint(7, 'old', [1]));
        const after = withConstraints(constraint(7, 'new', [1], { deferrable: true }));

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'constraint-renamed',
          'constraint-changed'
        ]);
      });

      test('lists no constraint of a table added or removed', () => {
        const withOne = withConstraints(constraint(7, 'u', [1]));

        expect([
          diffSnapshots(snapshot(), withOne, same).map((c) => c.type),
          diffSnapshots(withOne, snapshot(), same).map((c) => c.type)
        ]).toEqual([['table-added'], ['table-removed']]);
      });

      // The kept constraint sorts by its later name, the removed one by the name it had
      test('orders constraints after the columns, by name in byte order', () => {
        const before = snapshot(
          table(1, 'users', [column(1, 'id')], {
            constraints: [constraint(1, 'a_gone', [1]), constraint(2, 'z_old', [1])]
          })
        );
        const after = snapshot(
          table(1, 'users', [column(1, 'id'), column(2, 'x')], {
            constraints: [constraint(2, 'M_new', [1]), constraint(3, 'b_added', [1])]
          })
        );

        expect(diffSnapshots(before, after, same).map((c) => c.type)).toEqual([
          'column-added',
          'constraint-renamed',
          'constraint-removed',
          'constraint-added'
        ]);
      });
    });
  });

  describe('across two databases', () => {
    const apart = { sameDatabase: false };

    test('matches tables by schema and name, whatever their oids', () => {
      const before = snapshot(table(10, 'users', [column(1, 'id')]));
      const after = snapshot(table(99, 'users', [column(1, 'id')]));

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    test('gives a table under another name as a removal and an addition, never a rename', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'people', [column(1, 'id')]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        { type: 'table-added', table: { namespace: 'public', name: 'people' }, tableKind: 'table' },
        { type: 'table-removed', table: users, tableKind: 'table' }
      ]);
    });

    test('gives a table in another schema as a removal and an addition, never a move', () => {
      const before = snapshot(table(1, 'users', []));
      const after = snapshot(table(1, 'users', [], { namespace: 'audit' }));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'table-added',
          table: { namespace: 'audit', name: 'users' },
          tableKind: 'table'
        },
        { type: 'table-removed', table: users, tableKind: 'table' }
      ]);
    });

    test('puts a table’s kind change before its columns', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(
        table(2, 'users', [column(1, 'id', { type: 'bigint' })], { kind: 'partitioned' })
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'table-kind-changed',
          table: users,
          tableKind: { before: 'table', after: 'partitioned' }
        },
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { type: { before: 'integer', after: 'bigint' } }
        }
      ]);
    });

    test('tells a table that is plain in one database and partitioned in the other', () => {
      const before = snapshot(table(1, 'users', []));
      const after = snapshot(table(2, 'users', [], { kind: 'partitioned' }));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'table-kind-changed',
          table: users,
          tableKind: { before: 'table', after: 'partitioned' }
        }
      ]);
    });

    test('matches columns by name, whatever their attnums', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id'), column(2, 'email')]));
      const after = snapshot(table(1, 'users', [column(1, 'id'), column(7, 'email')]));

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    test('gives a column under another name as an addition and a removal, never a rename', () => {
      const before = snapshot(table(1, 'users', [column(1, 'mail')]));
      const after = snapshot(table(1, 'users', [column(1, 'email')]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        { type: 'column-added', table: users, column: column(1, 'email') },
        { type: 'column-removed', table: users, column: column(1, 'mail') }
      ]);
    });

    test('puts a column removed before one added at the same attnum, by name', () => {
      const before = snapshot(table(1, 'users', [column(1, 'email')]));
      const after = snapshot(table(1, 'users', [column(1, 'mail')]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        { type: 'column-removed', table: users, column: column(1, 'email') },
        { type: 'column-added', table: users, column: column(1, 'mail') }
      ]);
    });

    test('tells a column of another type', () => {
      const before = snapshot(table(1, 'users', [column(1, 'id')]));
      const after = snapshot(table(1, 'users', [column(3, 'id', { type: 'bigint' })]));

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: { type: { before: 'integer', after: 'bigint' } }
        }
      ]);
    });

    test('compares each stored field by its text, whatever the oids and stored forms', () => {
      // Every stored field differs, as two databases' oids do, while the printed text is the same
      const printed = {
        type: 'public.mood',
        default: "nextval('s'::regclass)",
        generated: null,
        collation: '"C"'
      };
      const before = snapshot(table(1, 'users', [column(1, 'id', printed)]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            ...printed,
            typeOid: 1,
            typeModifier: 2,
            collationOid: 3,
            defaultStored: 'elsewhere',
            generatedStored: 'elsewhere'
          })
        ])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    test('tells a changed default, expression and collation by their text', () => {
      // The printed text differs while every stored field is the same
      const before = snapshot(table(1, 'users', [column(1, 'id', { default: '1' })]));
      const after = snapshot(
        table(1, 'users', [
          column(1, 'id', {
            default: '2',
            defaultStored: '1',
            generated: '(a * 2)',
            generatedStored: null,
            collation: '"C"',
            collationOid: 0
          })
        ])
      );

      expect(diffSnapshots(before, after, apart)).toEqual([
        {
          type: 'column-changed',
          table: users,
          column: 'id',
          fields: {
            default: { before: '1', after: '2' },
            generated: { before: null, after: '(a * 2)' },
            collation: { before: null, after: '"C"' }
          }
        }
      ]);
    });

    test('tells two columns swapped by name as unchanged', () => {
      const before = snapshot(table(1, 'users', [column(1, 'a'), column(2, 'b')]));
      const after = snapshot(table(1, 'users', [column(1, 'b'), column(2, 'a')]));

      expect(diffSnapshots(before, after, apart)).toEqual([]);
    });

    describe('constraints', () => {
      test('adds and removes constraints by name, whatever their oids', () => {
        const kept = constraint(7, 'kept', [1]);
        const gone = constraint(8, 'gone', [1]);
        const added = constraint(9, 'added', [1]);

        expect(
          diffSnapshots(
            withConstraints(gone, kept),
            withConstraints(added, constraint(70, 'kept', [1])),
            apart
          )
        ).toEqual([
          { type: 'constraint-added', table: users, constraint: added },
          { type: 'constraint-removed', table: users, constraint: gone }
        ]);
      });

      test('tells a constraint under another name as a removal and an addition', () => {
        const before = withConstraints(constraint(7, 'old', [1]));
        const after = withConstraints(constraint(7, 'new', [1]));

        expect(diffSnapshots(before, after, apart).map((c) => c.type)).toEqual([
          'constraint-added',
          'constraint-removed'
        ]);
      });

      test('tells a constraint whose printed definition differs', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(constraint(7, 'u', [1], { definition: 'UNIQUE (id, x)' }));

        expect(diffSnapshots(before, after, apart)).toEqual([
          {
            type: 'constraint-changed',
            table: users,
            constraint: 'u',
            fields: ['definition'],
            definition: { before: 'UNIQUE (1)', after: 'UNIQUE (id, x)' }
          }
        ]);
      });

      test('tells deferrable, deferred and validated changed, beside the definition', () => {
        const before = withConstraints(constraint(7, 'u', [1]));
        const after = withConstraints(
          constraint(7, 'u', [1], {
            definition: 'UNIQUE (1) DEFERRABLE INITIALLY DEFERRED NOT VALID',
            deferrable: true,
            deferred: true,
            validated: false
          })
        );

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([
          ['definition', 'deferrable', 'deferred', 'validated']
        ]);
      });

      test('ignores the stored fields, which differ between two databases', () => {
        const before = withConstraints(check(7, 'c', '{A}', { columns: [1] }));
        const after = withConstraints(check(70, 'c', '{B}', { columns: [2] }));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      // A foreign key's table oid and columns differ between two databases by construction
      test('ignores the table and the columns a foreign key points at, which differ between two databases', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints(foreignKey(70, 'fk', [1], { tableOid: 99, columns: [5] }));

        expect(diffSnapshots(before, after, apart)).toEqual([]);
      });

      test('tells a foreign key’s action changed only as part of its printed definition', () => {
        const before = withConstraints(foreignKey(7, 'fk', [1]));
        const after = withConstraints({
          ...foreignKey(70, 'fk', [1], { tableOid: 99, columns: [5], onDelete: 'cascade' }),
          definition: 'FOREIGN KEY (1) REFERENCES other.parent(id) ON DELETE CASCADE'
        });

        expect(fieldsOf(diffSnapshots(before, after, apart))).toEqual([['definition']]);
      });

      test('orders constraints by name in byte order', () => {
        const [b, a, upper] = [
          constraint(1, 'b', [1]),
          constraint(2, 'a', [1]),
          constraint(3, 'B', [1])
        ];

        expect(diffSnapshots(withConstraints(b), withConstraints(a, upper), apart)).toEqual([
          { type: 'constraint-added', table: users, constraint: upper },
          { type: 'constraint-added', table: users, constraint: a },
          { type: 'constraint-removed', table: users, constraint: b }
        ]);
      });
    });
  });
});
