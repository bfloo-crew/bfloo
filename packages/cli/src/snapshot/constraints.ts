// A constraint row of the catalog made into the snapshot's constraint and its trees: PostgreSQL's
// one-letter codes turned into words, its numbers into numbers

import type { ConstraintRow } from './catalog.ts';
import { namesOf } from './column-names.ts';
import type { StoredExpression } from './trees.ts';
import type {
  BackingIndexTrees,
  ConstraintKind,
  ConstraintReference,
  ConstraintTrees,
  MatchType,
  PrintedEquality,
  ReferentialAction,
  SnapshotConstraint
} from './types.ts';

// The kind each `contype` letter stands for; the query selects only these five
const KINDS = new Map<string, ConstraintKind>([
  ['p', 'primary-key'],
  ['u', 'unique'],
  ['f', 'foreign-key'],
  ['c', 'check'],
  ['x', 'exclusion']
]);

// The action each `confupdtype` and `confdeltype` letter stands for
const ACTIONS = new Map<string, ReferentialAction>([
  ['a', 'no action'],
  ['r', 'restrict'],
  ['c', 'cascade'],
  ['n', 'set null'],
  ['d', 'set default']
]);

// The match type each `confmatchtype` letter stands for
const MATCHES = new Map<string, MatchType>([
  ['s', 'simple'],
  ['f', 'full'],
  ['p', 'partial']
]);

// What a catalog letter stands for in a table of them; a letter outside it is a bug, as PostgreSQL
// writes no other
function wordOf<T>(words: Map<string, T>, letter: string | null, what: string): T {
  const word = letter === null ? undefined : words.get(letter);
  if (word === undefined) {
    throw new Error(`PostgreSQL gave an unknown ${what}: ${String(letter)}`);
  }
  return word;
}

// A foreign key's reference, or null for a constraint that is not one
function referenceOf(row: ConstraintRow): ConstraintReference | null {
  if (row.contype !== 'f' || row.ref_namespace === null || row.ref_name === null) {
    return null;
  }
  // The numbers, which `namesOf` holds the names of the same row to, one name for each
  const columns = (row.ref_columns ?? []).map(Number);
  const onDeleteColumns = (row.on_delete_columns ?? []).map(Number);
  return {
    tableOid: Number(row.ref_oid),
    namespace: row.ref_namespace,
    name: row.ref_name,
    columns,
    columnNames: namesOf(
      row.ref_column_names,
      columns,
      `the referenced columns of constraint ${row.name}`
    ),
    onUpdate: wordOf(ACTIONS, row.on_update, 'ON UPDATE action'),
    onDelete: wordOf(ACTIONS, row.on_delete, 'ON DELETE action'),
    onDeleteColumns,
    onDeleteColumnNames: namesOf(
      row.on_delete_column_names,
      onDeleteColumns,
      `the ON DELETE columns of constraint ${row.name}`
    ),
    match: wordOf(MATCHES, row.match_type, 'match type')
  };
}

/**
 * A constraint row as the snapshot holds it, its numbers converted explicitly as pg may type them.
 *
 * @param row - A row of the constraints query (`CONSTRAINTS`).
 * @param check - The check's expression as `readExpression` read it; `null` for a constraint
 * that is no check.
 * @param backingExpressions - The backing index's expressions as `readExpression` read them;
 * `null` for a constraint with none.
 * @param backingPredicate - The backing index's `WHERE` condition as `readExpression` read it;
 * `null` for none.
 * @returns The constraint.
 * @throws {Error} When the row holds a code PostgreSQL does not write, or a list of names that
 * does not fit its numbers one for one (a bug: both come from one catalog row).
 */
export function constraintOf(
  row: ConstraintRow,
  check: StoredExpression | null,
  backingExpressions: StoredExpression | null,
  backingPredicate: StoredExpression | null
): SnapshotConstraint {
  // The covered columns' numbers, which their names of the same row must fit
  const columns = (row.columns ?? []).map(Number);
  return {
    oid: Number(row.oid),
    name: row.name,
    kind: wordOf(KINDS, row.contype, 'constraint type'),
    definition: row.definition,
    columns,
    columnNames: namesOf(row.column_names, columns, `the columns of constraint ${row.name}`),
    deferrable: row.deferrable,
    deferred: row.deferred,
    validated: row.validated,
    enforced: row.enforced,
    references: referenceOf(row),
    checkStored: check?.review ?? null,
    noInherit: row.no_inherit,
    // Converted only when there is one: pg may type the oid as a string
    backingIndexOid: row.backing_index_oid === null ? null : Number(row.backing_index_oid),
    backingStored:
      row.backing_index_oid === null
        ? null
        : {
            includes: (row.backing_includes ?? []).map(Number),
            expressions: backingExpressions?.review ?? null,
            predicate: backingPredicate?.review ?? null
          }
  };
}

// The backing index of a primary key, unique or exclusion constraint as the snapshot holds it for a
// comparison across two databases, with its keys and condition as printed and no reference yet
// (`readPrintedReferences` puts them in), or null for any other constraint
function backingOf(
  row: ConstraintRow,
  expressions: StoredExpression | null,
  predicate: StoredExpression | null
): BackingIndexTrees | null {
  if (row.backing_method === null) {
    return null;
  }
  return {
    method: row.backing_method,
    includes: (row.backing_includes ?? []).map(Number),
    nullsNotDistinct: row.backing_nulls_not_distinct === true,
    operatorClasses: (row.backing_operator_classes ?? []).map(Number),
    collations: (row.backing_collations ?? []).map(Number),
    keyOptions: (row.backing_key_options ?? []).map(Number),
    classOptions: row.backing_class_options ?? [],
    options: row.backing_options,
    expressions: expressions?.tree ?? null,
    predicate: predicate?.tree ?? null,
    printed: {
      keys: row.backing_printed_keys ?? [],
      predicate: row.backing_printed_predicate,
      references: []
    }
  };
}

// One side of an equality as the row holds it: the type's text, or null for a pseudo-type or an
// operator the catalog lacks; anything else is a bug of the query
function equalitySideOf(side: unknown): string | null {
  if (side === null || typeof side === 'string') {
    return side;
  }
  throw new Error(`PostgreSQL gave an equality type that is no text: ${JSON.stringify(side)}`);
}

// An equality operator's schema and name as the row holds them, or null for an operator the catalog
// lacks; anything else is a bug of the query
function equalityOperatorOf(operator: unknown): PrintedEquality['operator'] {
  if (operator === null) {
    return null;
  }
  if (
    typeof operator === 'object' &&
    'schema' in operator &&
    'name' in operator &&
    typeof operator.schema === 'string' &&
    typeof operator.name === 'string'
  ) {
    return { schema: operator.schema, name: operator.name };
  }
  throw new Error(
    `PostgreSQL gave an equality operator that is no name: ${JSON.stringify(operator)}`
  );
}

// A foreign key's equality operators by their name and the types on each side, one entry per key
// column in key order (as of 2026-12-12), narrowed at run time from the row's `jsonb`; empty for a
// constraint that is not a foreign key
function printedEqualityOf(row: ConstraintRow): PrintedEquality[] {
  // 1. A constraint that is no foreign key has none
  if (row.equality_types === null) {
    return [];
  }

  // 2. The array the query builds, one object for each key column
  if (!Array.isArray(row.equality_types)) {
    throw new Error('PostgreSQL gave foreign key equality types that are no array');
  }
  return row.equality_types.map((entry: unknown) => {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('referenced' in entry) ||
      !('referencing' in entry) ||
      !('operator' in entry)
    ) {
      throw new Error('PostgreSQL gave a foreign key equality that is no object');
    }
    return {
      referenced: equalitySideOf(entry.referenced),
      referencing: equalitySideOf(entry.referencing),
      operator: equalityOperatorOf(entry.operator)
    };
  });
}

/**
 * A constraint row's trees and ids as the snapshot holds them for a comparison across two
 * databases (as of 2026-12-10): whether it is over a period, the check's tree, the lists of
 * operators, the referenced columns' names and the backing index's, converted explicitly as pg
 * may type them. The backing index's printed keys and condition are carried over, with no
 * reference yet: `readPrintedReferences` puts them in, once the trees of every table are read
 * (as of 2026-12-11); so are the check's print and the foreign key's equality types, which carry
 * their references the same way (as of 2026-12-12).
 *
 * @param row - A row of the constraints query (`CONSTRAINTS`).
 * @param check - The check's expression as `readExpression` read it; `null` for a constraint
 * that is no check.
 * @param backingExpressions - The backing index's expressions as `readExpression` read them;
 * `null` for a constraint with none.
 * @param backingPredicate - The backing index's `WHERE` condition as `readExpression` read it;
 * `null` for none.
 * @returns The constraint's trees.
 */
export function constraintTreesOf(
  row: ConstraintRow,
  check: StoredExpression | null,
  backingExpressions: StoredExpression | null,
  backingPredicate: StoredExpression | null
): ConstraintTrees {
  return {
    name: row.name,
    period: row.period,
    check: check?.tree ?? null,
    referencedColumns: row.ref_column_names ?? [],
    backing: backingOf(row, backingExpressions, backingPredicate),
    primaryForeignEquality: (row.primary_foreign_equality ?? []).map(Number),
    primaryEquality: (row.primary_equality ?? []).map(Number),
    foreignEquality: (row.foreign_equality ?? []).map(Number),
    exclusion: (row.exclusion ?? []).map(Number),
    printed: {
      check: row.check_printed,
      equality: printedEqualityOf(row),
      references: []
    }
  };
}
