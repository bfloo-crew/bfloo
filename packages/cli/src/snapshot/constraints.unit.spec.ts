// `constraintOf` and `constraintTreesOf` on hand-built catalog rows: every code PostgreSQL writes
// turned into its word, the numbers pg may type as strings turned into numbers, the empty lists,
// a code it does not write refused, and the trees and the operator ids a row gives (as of
// 2026-12-10)

import { describe, expect, test } from 'bun:test';

import type { ConstraintRow } from './catalog.ts';
import { constraintOf, constraintTreesOf } from './constraints.ts';
import { readExpression, type StoredExpression, treeReaderOf } from './trees.ts';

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
    column_names: ['a'],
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
    on_delete_column_names: null,
    match_type: null,
    check_tree: null,
    check_printed: null,
    equality_types: null,
    no_inherit: false,
    backing_index_oid: 9,
    primary_foreign_equality: null,
    primary_equality: null,
    foreign_equality: null,
    exclusion: null,
    ref_column_names: null,
    backing_method: null,
    backing_includes: null,
    backing_expressions_tree: null,
    backing_predicate_tree: null,
    backing_operator_classes: null,
    backing_collations: null,
    backing_key_options: null,
    backing_class_options: null,
    backing_nulls_not_distinct: null,
    backing_options: null,
    backing_printed_keys: null,
    backing_printed_predicate: null,
    period: false,
    ...rest
  };
}

// The constraint of a row whose expressions, if it has some, were read with no tree
function constraintWithoutTree(constraintRow: ConstraintRow) {
  return constraintOf(constraintRow, null, null, null);
}

// The check `a > 5` over the first column as a snapshot reads it from the text PostgreSQL 16
// stores, or the test fails because the text is none
function checkExpression(): StoredExpression {
  const read = readExpression(
    '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ' +
      ':args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 ' +
      ':varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 :location -1} ' +
      '{CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ' +
      ':constisnull false :location -1 :constvalue 4 [ 5 0 0 0 0 0 0 0 ]}) :location -1}',
    treeReaderOf(16)
  );
  if (read === null) {
    throw new Error('the expression is none');
  }
  return read;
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
    ref_column_names: ['id'],
    on_update: 'a',
    on_delete: 'a',
    match_type: 's',
    ...rest
  });
}

describe('constraintOf', () => {
  test('turns each constraint type letter into its kind', () => {
    const letters = ['p', 'u', 'f', 'c', 'x'];

    const kinds = letters.map((contype) => constraintWithoutTree(foreignKeyRow({ contype })).kind);

    expect(kinds).toEqual(['primary-key', 'unique', 'foreign-key', 'check', 'exclusion']);
  });

  test('turns each action letter into its action, for update and for delete', () => {
    const letters = ['a', 'r', 'c', 'n', 'd'];

    const read = letters.map(
      (letter) =>
        constraintWithoutTree(foreignKeyRow({ on_update: letter, on_delete: letter })).references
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
    const read = constraintWithoutTree(
      foreignKeyRow({ on_update: 'c', on_delete: 'n' })
    ).references;

    expect([read?.onUpdate, read?.onDelete]).toEqual(['cascade', 'set null']);
  });

  test('turns each match letter into its match type', () => {
    const letters = ['s', 'f', 'p'];

    const read = letters.map(
      (match_type) => constraintWithoutTree(foreignKeyRow({ match_type })).references?.match
    );

    expect(read).toEqual(['simple', 'full', 'partial']);
  });

  test('gives a foreign key its reference, the columns in the order PostgreSQL gives them', () => {
    const read = constraintWithoutTree(
      foreignKeyRow({
        columns: [2, 1],
        column_names: ['b', 'a'],
        ref_columns: [4, 3],
        ref_column_names: ['d', 'c']
      })
    );

    expect({ columns: read.columns, references: read.references }).toEqual({
      columns: [2, 1],
      references: {
        tableOid: 50,
        namespace: 'other',
        name: 'parent',
        columns: [4, 3],
        columnNames: ['d', 'c'],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      }
    });
  });

  test('gives a foreign key the columns of its ON DELETE action, in order, or none', () => {
    const named = constraintWithoutTree(
      foreignKeyRow({ on_delete_columns: [3, 2], on_delete_column_names: ['c', 'b'] })
    );
    const unnamed = constraintWithoutTree(foreignKeyRow({ on_delete_columns: null }));

    expect([
      named.references?.onDeleteColumns,
      named.references?.onDeleteColumnNames,
      unnamed.references?.onDeleteColumns,
      unnamed.references?.onDeleteColumnNames
    ]).toEqual([[3, 2], ['c', 'b'], [], []]);
  });

  test('gives the names of the covered columns in the key’s order, beside their numbers', () => {
    const read = constraintWithoutTree(row({ columns: [3, 1], column_names: ['c', 'a'] }));

    expect([read.columns, read.columnNames]).toEqual([
      [3, 1],
      ['c', 'a']
    ]);
  });

  test('names an exclusion constraint’s expression, the 0 of its columns, as the row prints it', () => {
    const read = constraintWithoutTree(
      row({ contype: 'x', columns: [1, 0], column_names: ['a', 'lower(b)'] })
    );

    expect(read.columnNames).toEqual(['a', 'lower(b)']);
  });

  test('throws when the names of the covered columns are not as many as their numbers', () => {
    expect(() => constraintWithoutTree(row({ columns: [1, 2], column_names: ['a'] }))).toThrow(
      'the columns of constraint u'
    );
  });

  test('throws when the names of the referenced columns are not as many as their numbers', () => {
    expect(() =>
      constraintWithoutTree(foreignKeyRow({ ref_columns: [1, 2], ref_column_names: ['id'] }))
    ).toThrow('the referenced columns of constraint u');
  });

  test('throws when the names of the ON DELETE columns are not as many as their numbers', () => {
    expect(() =>
      constraintWithoutTree(
        foreignKeyRow({ on_delete_columns: [1, 2], on_delete_column_names: ['a'] })
      )
    ).toThrow('the ON DELETE columns of constraint u');
  });

  test('gives no reference to a row of another type, even with the reference fields filled', () => {
    const read = constraintWithoutTree(foreignKeyRow({ contype: 'u' }));

    expect(read.references).toBeNull();
  });

  test('gives no reference to a foreign key row with no table named', () => {
    const read = constraintWithoutTree(foreignKeyRow({ ref_namespace: null }));

    expect(read.references).toBeNull();
  });

  test('gives no columns for a check over no column', () => {
    const read = constraintWithoutTree(row({ contype: 'c', columns: null, column_names: null }));

    expect([read.columns, read.columnNames]).toEqual([[], []]);
  });

  test('gives no columns for a foreign key row with no referenced columns', () => {
    const read = constraintWithoutTree(
      foreignKeyRow({ ref_columns: null, ref_column_names: null })
    );

    expect([read.references?.columns, read.references?.columnNames]).toEqual([[], []]);
  });

  test('turns the numbers pg may type as strings into numbers', () => {
    // The interface types them as numbers, which pg may not give; the assignment is how a test
    // hands over strings without a cast
    const typedAsStrings = Object.assign(foreignKeyRow(), {
      oid: '7',
      columns: ['1', '2'],
      column_names: ['a', 'b'],
      ref_oid: '50',
      ref_columns: ['3', '4'],
      ref_column_names: ['c', 'd']
    });
    const read = constraintWithoutTree(typedAsStrings);

    expect([read.oid, read.columns, read.references?.tableOid, read.references?.columns]).toEqual([
      7,
      [1, 2],
      50,
      [3, 4]
    ]);
  });

  test('carries the name, the printed definition, the flags, a check’s review form and NO INHERIT', () => {
    const check = checkExpression();

    const read = constraintOf(
      row({
        name: 'ck',
        contype: 'c',
        definition: 'CHECK ((a > 0)) NOT VALID',
        deferrable: true,
        deferred: true,
        validated: false,
        check_tree: '{OPEXPR}',
        no_inherit: true,
        backing_index_oid: null
      }),
      check,
      null,
      null
    );

    expect(read).toEqual({
      oid: 7,
      name: 'ck',
      kind: 'check',
      definition: 'CHECK ((a > 0)) NOT VALID',
      columns: [1],
      columnNames: ['a'],
      deferrable: true,
      deferred: true,
      validated: false,
      enforced: true,
      references: null,
      checkStored: check.review,
      noInherit: true,
      backingIndexOid: null,
      backingStored: null
    });
  });

  test('carries what the index behind a key stores of the other columns, numbers though pg gave strings', () => {
    const stored = checkExpression();
    const typedAsString = Object.assign(row({ contype: 'x' }), { backing_includes: ['3', '2'] });

    expect([
      constraintOf(typedAsString, null, stored, stored).backingStored,
      constraintWithoutTree(row()).backingStored
    ]).toEqual([
      { includes: [3, 2], expressions: stored.review, predicate: stored.review },
      { includes: [], expressions: null, predicate: null }
    ]);
  });

  test('carries whether the constraint is enforced beside whether it is validated', () => {
    const notEnforced = constraintWithoutTree(row({ enforced: false, validated: false }));
    const notValid = constraintWithoutTree(row({ enforced: true, validated: false }));

    expect([
      [notEnforced.enforced, notEnforced.validated],
      [notValid.enforced, notValid.validated],
      [constraintWithoutTree(row()).enforced, constraintWithoutTree(row()).validated]
    ]).toEqual([
      [false, false],
      [true, false],
      [true, true]
    ]);
  });

  test('carries the oid of the backing index, converted when pg types it as a string', () => {
    const typedAsString = Object.assign(row(), { backing_index_oid: '12' });

    expect([
      constraintWithoutTree(row()).backingIndexOid,
      constraintWithoutTree(typedAsString).backingIndexOid
    ]).toEqual([9, 12]);
  });

  test('throws, naming the field, for a constraint type PostgreSQL does not write', () => {
    expect(() => constraintWithoutTree(row({ contype: 'z' }))).toThrow('constraint type: z');
  });

  test('throws, naming the field, for an ON UPDATE action PostgreSQL does not write', () => {
    expect(() => constraintWithoutTree(foreignKeyRow({ on_update: 'q' }))).toThrow(
      'ON UPDATE action: q'
    );
  });

  test('throws, naming the field, for a foreign key with no ON DELETE action', () => {
    expect(() => constraintWithoutTree(foreignKeyRow({ on_delete: null }))).toThrow(
      'ON DELETE action: null'
    );
  });

  test('throws, naming the field, for a match type PostgreSQL does not write', () => {
    expect(() => constraintWithoutTree(foreignKeyRow({ match_type: 'x' }))).toThrow(
      'match type: x'
    );
  });
});

describe('constraintTreesOf', () => {
  test('carries the name and the check’s tree, and none for a constraint that is no check', () => {
    const expression = checkExpression();

    const check = constraintTreesOf(row({ name: 'ck', contype: 'c' }), expression, null, null);
    const unique = constraintTreesOf(row(), null, null, null);

    expect([check.name, check.check, unique.name, unique.check]).toEqual([
      'ck',
      expression.tree,
      'u',
      null
    ]);
  });

  test('gives the operators of a foreign key and of an exclusion constraint, in order', () => {
    const read = constraintTreesOf(
      row({
        primary_foreign_equality: [96, 97],
        primary_equality: [98],
        foreign_equality: [99, 100],
        exclusion: [1752]
      }),
      null,
      null,
      null
    );

    expect([
      read.primaryForeignEquality,
      read.primaryEquality,
      read.foreignEquality,
      read.exclusion
    ]).toEqual([[96, 97], [98], [99, 100], [1752]]);
  });

  test('gives no operator for a row that has none, and converts what pg types as strings', () => {
    const typedAsStrings = Object.assign(row(), { exclusion: ['1752'] });

    expect([
      constraintTreesOf(row(), null, null, null).primaryForeignEquality,
      constraintTreesOf(typedAsStrings, null, null, null).exclusion
    ]).toEqual([[], [1752]]);
  });

  test('gives the names of the referenced columns in order, and none for any other constraint', () => {
    const foreign = constraintTreesOf(
      foreignKeyRow({ ref_column_names: ['b', 'a'] }),
      null,
      null,
      null
    );

    expect([
      foreign.referencedColumns,
      constraintTreesOf(row(), null, null, null).referencedColumns
    ]).toEqual([['b', 'a'], []]);
  });

  test('gives the index behind a key as the snapshot holds it, and none for a constraint with no index', () => {
    const expressions = checkExpression();
    const backed = row({
      backing_method: 'gist',
      backing_includes: [3],
      backing_expressions_tree: '{E}',
      backing_predicate_tree: null,
      backing_operator_classes: [10_010, 10_020],
      backing_collations: [0, 100],
      backing_key_options: [0, 3],
      backing_class_options: [['siglen=64'], []],
      backing_nulls_not_distinct: true,
      backing_options: ['fillfactor=70'],
      backing_printed_keys: ['lower(n)', null],
      backing_printed_predicate: 'n IS NOT NULL'
    });

    const read = constraintTreesOf(backed, null, expressions, null);

    expect([read.backing, constraintTreesOf(row(), null, null, null).backing]).toEqual([
      {
        method: 'gist',
        includes: [3],
        nullsNotDistinct: true,
        operatorClasses: [10_010, 10_020],
        collations: [0, 100],
        keyOptions: [0, 3],
        classOptions: [['siglen=64'], []],
        options: ['fillfactor=70'],
        expressions: expressions.tree,
        predicate: null,
        printed: { keys: ['lower(n)', null], predicate: 'n IS NOT NULL', references: [] }
      },
      null
    ]);
  });

  test('gives no storage options for a backing index that has none', () => {
    const plain = row({ backing_method: 'btree', backing_options: null });

    expect(constraintTreesOf(plain, null, null, null).backing?.options).toBeNull();
  });

  test('gives no printed key for a backing index whose row holds none', () => {
    const plain = row({ backing_method: 'btree', backing_printed_keys: null });

    expect(constraintTreesOf(plain, null, null, null).backing?.printed).toEqual({
      keys: [],
      predicate: null,
      references: []
    });
  });

  test('carries a check’s print, a foreign key’s equality per column and no reference yet', () => {
    const check = constraintTreesOf(
      row({ contype: 'c', check_printed: 'public.positive(v)' }),
      null,
      null,
      null
    );
    const foreign = constraintTreesOf(
      foreignKeyRow({
        equality_types: [
          {
            referenced: 'bigint',
            referencing: 'integer',
            operator: { schema: 'pg_catalog', name: '=' }
          },
          {
            referenced: 'ext.citext',
            referencing: 'ext.citext',
            operator: { schema: 'ext', name: '=' }
          }
        ]
      }),
      null,
      null,
      null
    );

    expect([check.printed, foreign.printed]).toEqual([
      { check: 'public.positive(v)', equality: [], references: [] },
      {
        check: null,
        equality: [
          {
            referenced: 'bigint',
            referencing: 'integer',
            operator: { schema: 'pg_catalog', name: '=' }
          },
          {
            referenced: 'ext.citext',
            referencing: 'ext.citext',
            operator: { schema: 'ext', name: '=' }
          }
        ],
        references: []
      }
    ]);
  });

  test('keeps a null side and a null operator of an equality, the pseudo-type or the operator the catalog lacks', () => {
    const foreign = constraintTreesOf(
      foreignKeyRow({
        equality_types: [
          { referenced: null, referencing: null, operator: null },
          {
            referenced: 'text',
            referencing: null,
            operator: { schema: 'pg_catalog', name: '=' }
          }
        ]
      }),
      null,
      null,
      null
    );

    expect(foreign.printed.equality).toEqual([
      { referenced: null, referencing: null, operator: null },
      { referenced: 'text', referencing: null, operator: { schema: 'pg_catalog', name: '=' } }
    ]);
  });

  test('refuses an equality the query could not have made, as a bug', () => {
    const notAnArray = foreignKeyRow({ equality_types: 'bigint' });
    const notAnObject = foreignKeyRow({ equality_types: ['bigint'] });
    const notText = foreignKeyRow({
      equality_types: [{ referenced: 5, referencing: null, operator: null }]
    });
    const noOperator = foreignKeyRow({ equality_types: [{ referenced: null, referencing: null }] });
    const notAName = foreignKeyRow({
      equality_types: [{ referenced: null, referencing: null, operator: { schema: 'pg_catalog' } }]
    });

    expect(() => constraintTreesOf(notAnArray, null, null, null)).toThrow('no array');
    expect(() => constraintTreesOf(notAnObject, null, null, null)).toThrow('no object');
    expect(() => constraintTreesOf(noOperator, null, null, null)).toThrow('no object');
    expect(() => constraintTreesOf(notText, null, null, null)).toThrow('no text');
    expect(() => constraintTreesOf(notAName, null, null, null)).toThrow('no name');
  });

  test('prints nothing for a constraint that is neither a check nor a foreign key', () => {
    expect(constraintTreesOf(row(), null, null, null).printed).toEqual({
      check: null,
      equality: [],
      references: []
    });
  });

  test('says whether the constraint is over a period, false where the row says so', () => {
    expect([
      constraintTreesOf(row({ period: true }), null, null, null).period,
      constraintTreesOf(row({ period: false }), null, null, null).period
    ]).toEqual([true, false]);
  });

  test('converts the ids of the backing index that pg types as strings', () => {
    const typedAsStrings = Object.assign(
      row({ backing_method: 'btree', backing_includes: [], backing_nulls_not_distinct: false }),
      {
        backing_operator_classes: ['10010'],
        backing_collations: ['100'],
        backing_key_options: ['3'],
        backing_includes: ['4']
      }
    );

    const read = constraintTreesOf(typedAsStrings, null, null, null).backing;

    expect([read?.operatorClasses, read?.collations, read?.keyOptions, read?.includes]).toEqual([
      [10_010],
      [100],
      [3],
      [4]
    ]);
  });
});
