// The one rule that tells whether two constraints of one name mean the same in two databases: their
// kind, columns, actions and flags are compared by name and by value, and what they refer to (a
// table, an operator, a function, an operator class, a collation) by what each database names it
// (as of 2026-12-10)

import type { TreesByName } from '../snapshot/trees-by-name.ts';
import type { ConstraintTrees, SnapshotConstraint } from '../snapshot/types.ts';
import { type KeyedIndex, sameKeysAcross } from './index-keys-across.ts';
import {
  type AcrossTables,
  differsAs,
  sameColumnNamesAcross,
  sameIdentitiesAcross,
  sameStoredAcross,
  type Told,
  unreadable
} from './same-across.ts';
import { shapeAcross } from './shape-across.ts';

// What a constraint's own row says that is no object of another database: its kind, whether a
// check is NO INHERIT, and a foreign key's actions and match type. The columns, and the table a
// foreign key points at, are told apart by name, as they need the tables and the identities
function sameOwnValues(before: SnapshotConstraint, after: SnapshotConstraint): boolean {
  if (before.kind !== after.kind || before.noInherit !== after.noInherit) {
    return false;
  }
  const old = before.references;
  const now = after.references;
  if (old === null || now === null) {
    return old === now;
  }
  return old.onUpdate === now.onUpdate && old.onDelete === now.onDelete && old.match === now.match;
}

// The index behind a primary key, unique or exclusion constraint as `sameKeysAcross` compares it:
// `undefined` for a constraint with none, which the comparison then names as a side with no entry
function backingOf(constraint: SnapshotConstraint, trees: ConstraintTrees): KeyedIndex | undefined {
  if (trees.backing === null) {
    return undefined;
  }
  const { method, includes, nullsNotDistinct, options, ...keys } = trees.backing;
  return { method, columns: constraint.columns, includes, nullsNotDistinct, options, keys };
}

/**
 * Whether a constraint is the same in two databases, matched by its name (as of 2026-12-10). Told
 * apart from its own row and trees, and only as far as the first difference: the kind and the
 * values the row holds, the columns it covers by name (a check's as a set, as PostgreSQL keeps
 * them sorted by number), then what it refers to by what each database names it:
 *
 * - a foreign key's referenced table by identity, its referenced columns by name, its columns of
 *   `ON DELETE SET NULL (...)`, and the operators it compares by (`conpfeqop`, `conppeqop`,
 *   `conffeqop`) by identity;
 * - a check's stored expression, walked with each database's own names (`sameStoredAcross`);
 * - an exclusion constraint's operators (`conexclop`) by identity, and those a key `WITHOUT
 *   OVERLAPS` has;
 * - for a primary key, unique or exclusion constraint, the index behind it (`sameKeysAcross`): its
 *   method, storage options, operator classes, collations, key and operator class options,
 *   `NULLS NOT DISTINCT`, expressions, condition and `INCLUDE` columns.
 *
 * Whether it is over a period (`conperiod`, PostgreSQL 18) is compared too. The flags
 * (`deferrable`, `deferred`, `validated`, `enforced`) are not compared here: a change lists each as
 * a field of its own. What is not compared is not read: a check's tree on a constraint of another
 * kind never is, so an unreadable one is no problem beside that drift. A part a side cannot read is
 * a problem, the earlier side's said first, never a guess.
 *
 * What differs is named as far as the rule goes (as of 2026-12-10): an id that differs (a foreign
 * key's table, an operator, an operator class or collation behind a key) by its identity, a check's
 * leaves by `differencesOf`, and any other part (the kind, the columns, the actions, whether it is
 * over a period, the referenced columns, the index's method or options) by the constraint's
 * `shape`, its whole definition on each side.
 *
 * @param before - The constraint in the earlier snapshot.
 * @param after - The constraint in the later snapshot.
 * @param tables - The table in each snapshot with its snapshot.
 * @param trees - Each snapshot's trees of the table, by name (`treesByName`).
 * @param trees.before - The earlier table's.
 * @param trees.after - The later table's.
 * @returns Whether it is the same, and what differs; or the problem of the side that could not be
 * read.
 */
export function sameConstraintAcross(
  before: SnapshotConstraint,
  after: SnapshotConstraint,
  tables: AcrossTables,
  trees: { before: TreesByName; after: TreesByName }
): Told {
  const name = after.name;
  // The part the problem is said with: a check's own, or the constraint's
  const part = after.kind === 'check' ? 'check' : 'constraint';
  // The constraint's whole definition on each side, which tells a part no leaf can be named for,
  // made only where the constraint differs; a check is a part of its own
  const shape = () =>
    shapeAcross(tables, { part: after.kind === 'check' ? 'check' : 'constraint', name });

  // 1. The values of the rows, and then the columns by name
  if (!sameOwnValues(before, after)) {
    return differsAs(shape);
  }
  const columns = sameColumnNamesAcross(
    part,
    name,
    { before: before.columns, after: after.columns },
    tables,
    after.kind === 'check',
    shape
  );
  if ('problem' in columns) return columns;
  if (!columns.same) {
    // A check whose columns differ differs in its expression, which names them: what differs there
    // is told. An expression that cannot be read, or that is the same, leaves the columns' own
    // difference, never a problem behind a difference
    const told =
      after.kind === 'check'
        ? sameStoredAcross(
            part,
            name,
            {
              before: trees.before.constraints.get(before.name)?.check,
              after: trees.after.constraints.get(after.name)?.check
            },
            tables,
            shape
          )
        : columns;
    return 'problem' in told || told.same ? columns : told;
  }
  const deleted = sameColumnNamesAcross(
    part,
    name,
    {
      before: before.references?.onDeleteColumns ?? [],
      after: after.references?.onDeleteColumns ?? []
    },
    tables,
    true,
    shape
  );
  if ('problem' in deleted || !deleted.same) return deleted;

  // 2. The trees of both, a side with none a problem
  const was = trees.before.constraints.get(before.name);
  const is = trees.after.constraints.get(after.name);
  if (was === undefined) {
    return unreadable(
      'before',
      part,
      tables.before.table,
      name,
      'the snapshot holds no entry for it'
    );
  }
  if (is === undefined) {
    return unreadable(
      'after',
      part,
      tables.after.table,
      name,
      'the snapshot holds no entry for it'
    );
  }

  // 3. Whether it is over a period (a foreign key with `PERIOD`, a key `WITHOUT OVERLAPS`)
  if (was.period !== is.period) {
    return differsAs(shape);
  }

  // 4. A foreign key's referenced table by identity (an extension's own table is named by the
  // extension, wherever it sits, any other by its schema and name, never by its id), and its
  // referenced columns by name
  const referenced = sameIdentitiesAcross(
    part,
    name,
    'relation',
    {
      before: before.references === null ? [] : [before.references.tableOid],
      after: after.references === null ? [] : [after.references.tableOid]
    },
    tables,
    shape
  );
  if ('problem' in referenced || !referenced.same) return referenced;
  if (
    was.referencedColumns.length !== is.referencedColumns.length ||
    !was.referencedColumns.every((column, at) => column === is.referencedColumns[at])
  ) {
    return differsAs(shape);
  }

  // 5. The four lists of operators, each by identity
  const lists = [
    [was.primaryForeignEquality, is.primaryForeignEquality],
    [was.primaryEquality, is.primaryEquality],
    [was.foreignEquality, is.foreignEquality],
    [was.exclusion, is.exclusion]
  ];
  for (const [earlier, later] of lists) {
    const operators = sameIdentitiesAcross(
      part,
      name,
      'operator',
      { before: earlier ?? [], after: later ?? [] },
      tables,
      shape
    );
    if ('problem' in operators || !operators.same) return operators;
  }

  // 6. A check's expression
  if (after.kind === 'check') {
    return sameStoredAcross(part, name, { before: was.check, after: is.check }, tables, shape);
  }

  // 7. The index behind a primary key, a unique or an exclusion constraint
  if (after.kind === 'foreign-key') {
    return { same: true };
  }
  return sameKeysAcross(
    'constraint',
    name,
    { before: backingOf(before, was), after: backingOf(after, is) },
    tables,
    shape
  );
}
