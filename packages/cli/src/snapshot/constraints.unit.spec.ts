// `constraintOf` on hand-built catalog rows: every code PostgreSQL writes turned into its word,
// the numbers pg may type as strings turned into numbers, the empty lists, and a code it does not
// write refused

import { describe, expect, test } from 'bun:test';

import type { ConstraintRow } from './catalog.ts';
import { constraintOf } from './constraints.ts';

// A row of a unique constraint with the fields a test doesn't care about at their plain values,
// unless the test sets them
function row(rest: Partial<ConstraintRow> = {}): ConstraintRow {
  return {
    table_oid: 1,
    oid: 7,
    name: 'u',
    contype: 'u',
    definition: 'UNIQUE (a)',
    columns: [1],
    deferrable: false,
    deferred: false,
    validated: true,
    enforced: true,
    ref_oid: 0,
    ref_namespace: null,
    ref_name: null,
    ref_columns: null,
    on_update: null,
    on_delete: null,
    on_delete_columns: null,
    match_type: null,
    check_stored: null,
    no_inherit: false,
    backing_index_oid: 9,
    ...rest
  };
}

// A foreign key row to `other.parent`, with PostgreSQL's default actions unless the test sets
// other fields
function foreignKeyRow(rest: Partial<ConstraintRow> = {}): ConstraintRow {
  return row({
    contype: 'f',
    ref_oid: 50,
    ref_namespace: 'other',
    ref_name: 'parent',
    ref_columns: [1],
    on_update: 'a',
    on_delete: 'a',
    match_type: 's',
    ...rest
  });
}

describe('constraintOf', () => {
  test('turns each constraint type letter into its kind', () => {
    const letters = ['p', 'u', 'f', 'c', 'x'];

    const kinds = letters.map((contype) => constraintOf(foreignKeyRow({ contype })).kind);

    expect(kinds).toEqual(['primary-key', 'unique', 'foreign-key', 'check', 'exclusion']);
  });

  test('turns each action letter into its action, for update and for delete', () => {
    const letters = ['a', 'r', 'c', 'n', 'd'];

    const read = letters.map(
      (letter) => constraintOf(foreignKeyRow({ on_update: letter, on_delete: letter })).references
    );

    expect(read.map((reference) => [reference?.onUpdate, reference?.onDelete])).toEqual([
      ['no action', 'no action'],
      ['restrict', 'restrict'],
      ['cascade', 'cascade'],
      ['set null', 'set null'],
      ['set default', 'set default']
    ]);
  });

  test('keeps the update and the delete action apart', () => {
    const read = constraintOf(foreignKeyRow({ on_update: 'c', on_delete: 'n' })).references;

    expect([read?.onUpdate, read?.onDelete]).toEqual(['cascade', 'set null']);
  });

  test('turns each match letter into its match type', () => {
    const letters = ['s', 'f', 'p'];

    const read = letters.map(
      (match_type) => constraintOf(foreignKeyRow({ match_type })).references?.match
    );

    expect(read).toEqual(['simple', 'full', 'partial']);
  });

  test('gives a foreign key its reference, the columns in the order PostgreSQL gives them', () => {
    const read = constraintOf(foreignKeyRow({ columns: [2, 1], ref_columns: [4, 3] }));

    expect({ columns: read.columns, references: read.references }).toEqual({
      columns: [2, 1],
      references: {
        tableOid: 50,
        namespace: 'other',
        name: 'parent',
        columns: [4, 3],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        match: 'simple'
      }
    });
  });

  test('gives a foreign key the columns of its ON DELETE action, in order, or none', () => {
    const named = constraintOf(foreignKeyRow({ on_delete_columns: [3, 2] }));
    const unnamed = constraintOf(foreignKeyRow({ on_delete_columns: null }));

    expect([named.references?.onDeleteColumns, unnamed.references?.onDeleteColumns]).toEqual([
      [3, 2],
      []
    ]);
  });

  test('gives no reference to a row of another type, even with the reference fields filled', () => {
    const read = constraintOf(foreignKeyRow({ contype: 'u' }));

    expect(read.references).toBeNull();
  });

  test('gives no reference to a foreign key row with no table named', () => {
    const read = constraintOf(foreignKeyRow({ ref_namespace: null }));

    expect(read.references).toBeNull();
  });

  test('gives no columns for a check over no column', () => {
    const read = constraintOf(row({ contype: 'c', columns: null }));

    expect(read.columns).toEqual([]);
  });

  test('gives no columns for a foreign key row with no referenced columns', () => {
    const read = constraintOf(foreignKeyRow({ ref_columns: null }));

    expect(read.references?.columns).toEqual([]);
  });

  test('turns the numbers pg may type as strings into numbers', () => {
    // The interface types them as numbers, which pg may not give; the assignment is how a test
    // hands over strings without a cast
    const typedAsStrings = Object.assign(foreignKeyRow(), {
      oid: '7',
      columns: ['1', '2'],
      ref_oid: '50',
      ref_columns: ['3', '4']
    });
    const read = constraintOf(typedAsStrings);

    expect([read.oid, read.columns, read.references?.tableOid, read.references?.columns]).toEqual([
      7,
      [1, 2],
      50,
      [3, 4]
    ]);
  });

  test('carries the name, the printed definition, the flags, a check’s stored form and NO INHERIT', () => {
    const read = constraintOf(
      row({
        name: 'ck',
        contype: 'c',
        definition: 'CHECK ((a > 0)) NOT VALID',
        deferrable: true,
        deferred: true,
        validated: false,
        check_stored: '{OPEXPR}',
        no_inherit: true,
        backing_index_oid: null
      })
    );

    expect(read).toEqual({
      oid: 7,
      name: 'ck',
      kind: 'check',
      definition: 'CHECK ((a > 0)) NOT VALID',
      columns: [1],
      deferrable: true,
      deferred: true,
      validated: false,
      enforced: true,
      references: null,
      checkStored: '{OPEXPR}',
      noInherit: true,
      backingIndexOid: null
    });
  });

  test('carries whether the constraint is enforced beside whether it is validated', () => {
    const notEnforced = constraintOf(row({ enforced: false, validated: false }));
    const notValid = constraintOf(row({ enforced: true, validated: false }));

    expect([
      [notEnforced.enforced, notEnforced.validated],
      [notValid.enforced, notValid.validated],
      [constraintOf(row()).enforced, constraintOf(row()).validated]
    ]).toEqual([
      [false, false],
      [true, false],
      [true, true]
    ]);
  });

  test('carries the oid of the backing index, converted when pg types it as a string', () => {
    const typedAsString = Object.assign(row(), { backing_index_oid: '12' });

    expect([
      constraintOf(row()).backingIndexOid,
      constraintOf(typedAsString).backingIndexOid
    ]).toEqual([9, 12]);
  });

  test('throws, naming the field, for a constraint type PostgreSQL does not write', () => {
    expect(() => constraintOf(row({ contype: 'z' }))).toThrow('constraint type: z');
  });

  test('throws, naming the field, for an ON UPDATE action PostgreSQL does not write', () => {
    expect(() => constraintOf(foreignKeyRow({ on_update: 'q' }))).toThrow('ON UPDATE action: q');
  });

  test('throws, naming the field, for a foreign key with no ON DELETE action', () => {
    expect(() => constraintOf(foreignKeyRow({ on_delete: null }))).toThrow(
      'ON DELETE action: null'
    );
  });

  test('throws, naming the field, for a match type PostgreSQL does not write', () => {
    expect(() => constraintOf(foreignKeyRow({ match_type: 'x' }))).toThrow('match type: x');
  });
});
