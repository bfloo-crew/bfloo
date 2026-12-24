// The SQL of the changes of constraints and indexes: added, removed, renamed, made again and
// changed. A definition PostgreSQL printed is used as printed; the name of what a change drops or
// renames is the name it has once the renames before it have run (`SQL_PHASES`)

import type {
  ConstraintAdded,
  ConstraintChanged,
  ConstraintMadeAgain,
  ConstraintRemoved,
  ConstraintRenamed,
  IndexAdded,
  IndexChanged,
  IndexRemoved,
  IndexRenamed,
  TableName
} from '../diff/types.ts';
import { portableLiteral, qualified, quoteIdent } from '../lib/sql-names.ts';
import type { SnapshotConstraint, SnapshotIndex, SnapshotTable } from '../snapshot/types.ts';
import { FOREIGN_KEY_DROP_RANK, KEY_DROP_RANK, SQL_PHASES } from './constants.ts';
import {
  cannotWrite,
  earlierTable,
  holdsName,
  inheritedConstraint,
  keepsParentConstraint,
  nameHeld,
  step
} from './sql-steps.ts';
import type { SqlContext, SqlStep } from './types.ts';

// The phase a constraint is added in: a foreign key last, as it needs every table, column and key
// it points at
function addPhaseOf(constraint: SnapshotConstraint): number {
  return constraint.kind === 'foreign-key' ? SQL_PHASES.addForeignKey : SQL_PHASES.addConstraint;
}

// An index of a table as the name `DROP INDEX` and `ALTER INDEX` take: in the table's schema
function indexName(table: TableName, name: string): string {
  return qualified({ namespace: table.namespace, name });
}

// `ALTER TABLE t ADD CONSTRAINT name <definition>`, without its `;`
function addedConstraint(constraint: SnapshotConstraint): string {
  return `ADD CONSTRAINT ${quoteIdent(constraint.name)} ${constraint.definition}`;
}

// A foreign key of the earlier snapshot, with the table it is on
interface Pointing {
  table: SnapshotTable;
  constraint: SnapshotConstraint;
}

// Finds a foreign key of any table of the earlier snapshot that points at a primary key or unique
// constraint of a table, by the table's oid and the columns' attnums (as a set: a key may be
// referred to in another order); `undefined` for any other constraint, and for a key none points at
function pointedAtBy(
  context: SqlContext,
  table: TableName,
  key: SnapshotConstraint
): Pointing | undefined {
  // 1. Only these two kinds are what a foreign key refers to
  if (key.kind !== 'primary-key' && key.kind !== 'unique') return undefined;
  const earlier = earlierTable(context, table);
  if (earlier === undefined) return undefined;

  // 2. A foreign key to the table, over the same columns
  const wanted = [...key.columns].sort((a, b) => a - b).join(',');
  for (const holder of context.before.tables) {
    for (const candidate of holder.constraints) {
      const refers = candidate.references;
      if (candidate.kind !== 'foreign-key' || refers === null) continue;
      if (refers.tableOid !== earlier.oid) continue;
      if ([...refers.columns].sort((a, b) => a - b).join(',') === wanted) {
        return { table: holder, constraint: candidate };
      }
    }
  }
  return undefined;
}

// The comment line for a key that is dropped and added again while a foreign key points at it
function keyPointedAt(phase: number, key: SnapshotConstraint, holder: Pointing): SqlStep[] {
  return cannotWrite(
    phase,
    `the constraint ${key.name} is pointed at by the foreign key ${holder.constraint.name} of ${holder.table.name}, and PostgreSQL does not let a key go while a foreign key points at it`
  );
}

/**
 * Writes the statement that adds a constraint, as PostgreSQL's own dump does: `ADD CONSTRAINT`
 * with the name and the definition as `pg_get_constraintdef` printed it, `NOT VALID`, `NOT
 * ENFORCED` and `DEFERRABLE` included.
 *
 * @param table - The constraint's table, by its later name.
 * @param constraint - The constraint as the later snapshot has it.
 * @returns The statement, in the phase of a foreign key or of any other constraint.
 */
export function constraintAddition(table: TableName, constraint: SnapshotConstraint): SqlStep {
  return step(
    addPhaseOf(constraint),
    `ALTER TABLE ${qualified(table)} ${addedConstraint(constraint)};`
  );
}

/**
 * Writes the statement that makes an index, as `pg_get_indexdef` printed it. An index that is not
 * valid cannot be made so, unless it is the index of a partitioned table that has none yet on its
 * partitions, which `ON ONLY` in its definition makes: any other is told in a comment line.
 *
 * @param table - The index's table, by its later name.
 * @param index - The index as the later snapshot has it.
 * @returns The statement, or the comment line that says it cannot be written.
 */
export function indexCreation(table: TableName, index: SnapshotIndex): SqlStep[] {
  if (!index.valid && !index.definition.includes(' ON ONLY ')) {
    return cannotWrite(
      SQL_PHASES.addConstraint,
      `the index ${index.name} on ${table.name} is INVALID, which CREATE INDEX cannot make`
    );
  }
  return [step(SQL_PHASES.addConstraint, `${index.definition};`)];
}

/**
 * Writes the SQL of a constraint added: `ADD CONSTRAINT` with its definition.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the constraint is a partition's copy of its parent's and
 * the parent's change makes it.
 */
export function constraintAddedSteps(change: ConstraintAdded, context: SqlContext): SqlStep[] {
  const { table, constraint } = change;
  if (keepsParentConstraint(context, table, constraint.name, 'after')) {
    return inheritedConstraint(addPhaseOf(constraint));
  }
  return [constraintAddition(table, constraint)];
}

/**
 * Writes the SQL of a constraint removed: `DROP CONSTRAINT`. A foreign key is dropped before any
 * other constraint or index, as it depends on the key it points at.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the constraint is a partition's copy of its parent's and
 * the parent's change drops it.
 */
export function constraintRemovedSteps(change: ConstraintRemoved, context: SqlContext): SqlStep[] {
  if (keepsParentConstraint(context, change.table, change.constraint.name, 'before')) {
    return inheritedConstraint(SQL_PHASES.dropConstraint);
  }
  const rank = change.constraint.kind === 'foreign-key' ? FOREIGN_KEY_DROP_RANK : KEY_DROP_RANK;
  return [
    step(
      SQL_PHASES.dropConstraint,
      `ALTER TABLE ${qualified(change.table)} DROP CONSTRAINT ${quoteIdent(change.constraint.name)};`,
      rank
    )
  ];
}

/**
 * Writes the SQL of a constraint renamed: `RENAME CONSTRAINT`.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when another constraint of the table, as it was, has the name
 * it is given (a swap of names, a chain of renames, a constraint dropped).
 */
export function constraintRenamedSteps(change: ConstraintRenamed, context: SqlContext): SqlStep[] {
  // 1. A constraint that is the parent's, which its parent's change renames too
  if (keepsParentConstraint(context, change.table, change.after, 'after')) {
    return inheritedConstraint(SQL_PHASES.renameObject);
  }

  // 2. A name another constraint of the earlier table holds, which renames and drops free only later
  const constraints = earlierTable(context, change.table)?.constraints ?? [];
  const own = constraints.find((candidate) => candidate.oid === change.oid);
  if (holdsName(constraints, change.after, own)) {
    return nameHeld(SQL_PHASES.renameObject, 'constraint', change.after);
  }

  // 3. The rename
  return [
    step(
      SQL_PHASES.renameObject,
      `ALTER TABLE ${qualified(change.table)} RENAME CONSTRAINT ${quoteIdent(change.before)} TO ${quoteIdent(change.after)};`
    )
  ];
}

/**
 * Writes the SQL of a constraint made again as the same rule: one `ALTER TABLE` that drops it by
 * the name it had and adds it under the name it has, with the definition as printed.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when it is a primary key or a unique constraint that a foreign
 * key points at, which PostgreSQL does not let go.
 */
export function constraintMadeAgainSteps(
  change: ConstraintMadeAgain,
  context: SqlContext
): SqlStep[] {
  // 1. A constraint that is the parent's, which its parent's change makes again too
  const { table, before, after } = change;
  if (keepsParentConstraint(context, table, after.name, 'after')) {
    return inheritedConstraint(addPhaseOf(after));
  }

  // 2. A key a foreign key points at, which cannot be dropped
  const holder = pointedAtBy(context, table, before);
  if (holder !== undefined) return keyPointedAt(addPhaseOf(after), before, holder);

  // 3. The constraint dropped and added in one statement
  return [
    step(
      addPhaseOf(after),
      `ALTER TABLE ${qualified(table)} DROP CONSTRAINT ${quoteIdent(before.name)}, ${addedConstraint(after)};`
    )
  ];
}

// The words that make a foreign key deferrable or not and deferred or immediate at the start
function deferralOf(constraint: SnapshotConstraint): string {
  if (!constraint.deferrable) return 'NOT DEFERRABLE';
  return `DEFERRABLE INITIALLY ${constraint.deferred ? 'DEFERRED' : 'IMMEDIATE'}`;
}

// What `ALTER TABLE ... ALTER CONSTRAINT` or `VALIDATE CONSTRAINT` does for the fields that
// changed, in the changes it can do it for; `undefined` for any other, which is dropped and added
function inPlaceOf(change: ConstraintChanged): string | undefined {
  const { before, after, fields } = change;
  const name = quoteIdent(after.name);

  // A constraint checked at last: the rows already there are validated
  if (fields.length === 1 && fields[0] === 'validated' && after.validated) {
    return `VALIDATE CONSTRAINT ${name}`;
  }

  // Enforced or not, which only a foreign key takes in place (as of PostgreSQL 18); enforced again,
  // it is validated too, so a key that stays NOT VALID is made again instead
  if (
    fields.length === 1 &&
    fields[0] === 'enforced' &&
    after.kind === 'foreign-key' &&
    (!after.enforced || after.validated)
  ) {
    return `ALTER CONSTRAINT ${name} ${after.enforced ? 'ENFORCED' : 'NOT ENFORCED'}`;
  }

  // When a foreign key is checked, which only a foreign key can change in place
  const deferral = fields.every((field) => field === 'deferrable' || field === 'deferred');
  if (deferral && after.kind === 'foreign-key' && before.kind === 'foreign-key') {
    return `ALTER CONSTRAINT ${name} ${deferralOf(after)}`;
  }
  return undefined;
}

/**
 * Writes the SQL of a constraint changed: `VALIDATE CONSTRAINT` for one validated at last,
 * `ALTER CONSTRAINT` for a foreign key's deferral and for a foreign key enforced or not enforced
 * (a check is dropped and added again), and for any other change one `ALTER TABLE` that drops the constraint and adds it again
 * with the later definition, as PostgreSQL has no way to change a rule in place.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the constraint must be dropped and added again and is a
 * primary key or a unique constraint that a foreign key points at, which PostgreSQL does not let go.
 */
export function constraintChangedSteps(change: ConstraintChanged, context: SqlContext): SqlStep[] {
  // 1. A constraint that is the parent's, which its parent's change makes too
  const { table, before, after } = change;
  const phase = addPhaseOf(after);
  if (keepsParentConstraint(context, table, after.name, 'after')) {
    return inheritedConstraint(phase);
  }

  // 2. A change in place
  const inPlace = inPlaceOf(change);
  if (inPlace !== undefined) return [step(phase, `ALTER TABLE ${qualified(table)} ${inPlace};`)];

  // 3. A key a foreign key points at, which cannot be dropped
  const holder = pointedAtBy(context, table, before);
  if (holder !== undefined) return keyPointedAt(phase, before, holder);

  // 4. The constraint dropped and added again
  return [
    step(
      phase,
      `ALTER TABLE ${qualified(table)} DROP CONSTRAINT ${quoteIdent(after.name)}, ${addedConstraint(after)};`
    )
  ];
}

/**
 * Writes the SQL of an index added: its definition as printed.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function indexAddedSteps(change: IndexAdded): SqlStep[] {
  return indexCreation(change.table, change.index);
}

/**
 * Writes the SQL of an index removed: `DROP INDEX`.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function indexRemovedSteps(change: IndexRemoved): SqlStep[] {
  return [
    step(
      SQL_PHASES.dropConstraint,
      `DROP INDEX ${indexName(change.table, change.index.name)};`,
      KEY_DROP_RANK
    )
  ];
}

/**
 * Writes the SQL of an index renamed: `ALTER INDEX ... RENAME TO`.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when another index of the table, as it was, has the name it is
 * given (a swap of names, a chain of renames, an index dropped).
 */
export function indexRenamedSteps(change: IndexRenamed, context: SqlContext): SqlStep[] {
  // 1. A name another index of the earlier table holds, which renames and drops free only later
  const indexes = earlierTable(context, change.table)?.indexes ?? [];
  const own = indexes.find((candidate) => candidate.oid === change.oid);
  if (holdsName(indexes, change.after, own)) {
    return nameHeld(SQL_PHASES.renameObject, 'index', change.after);
  }

  // 2. The rename
  return [
    step(
      SQL_PHASES.renameObject,
      `ALTER INDEX ${indexName(change.table, change.before)} RENAME TO ${quoteIdent(change.after)};`
    )
  ];
}

// An index's storage options as a map of each option's name to its text: `fillfactor=70` is
// `fillfactor` and `70`
function optionsOf(index: SnapshotIndex): Map<string, string> {
  const options = new Map<string, string>();
  for (const option of index.options ?? []) {
    const at = option.indexOf('=');
    options.set(option.slice(0, at), option.slice(at + 1));
  }
  return options;
}

// The statements that give an index the storage options it has later: `SET` for each that is new
// or other, `RESET` for each it no longer has
function optionSteps(change: IndexChanged): SqlStep[] {
  const name = indexName(change.table, change.after.name);
  const before = optionsOf(change.before);
  const after = optionsOf(change.after);
  const set = [...after].filter(([key, value]) => before.get(key) !== value);
  const reset = [...before.keys()].filter((key) => !after.has(key));

  // Each statement in its own step, `SET` first
  const steps: SqlStep[] = [];
  if (set.length > 0) {
    const pairs = set
      .map(([key, value]) => `${quoteIdent(key)} = ${portableLiteral(value)}`)
      .join(', ');
    steps.push(step(SQL_PHASES.addConstraint, `ALTER INDEX ${name} SET (${pairs});`));
  }
  if (reset.length > 0) {
    const names = reset.map(quoteIdent).join(', ');
    steps.push(step(SQL_PHASES.addConstraint, `ALTER INDEX ${name} RESET (${names});`));
  }
  return steps;
}

/**
 * Writes the SQL of an index changed: `SET` and `RESET` for a change of its storage options
 * alone, and for any other change `DROP INDEX` and then the later definition, as PostgreSQL has no
 * way to change an index in place. An index that was made again but cannot be made so (it is
 * INVALID) is told in a comment line, with no drop.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function indexChangedSteps(change: IndexChanged): SqlStep[] {
  // 1. Storage options alone, set or reset in place
  if (change.fields.length === 1 && change.fields[0] === 'options') return optionSteps(change);

  // 2. Any other change: the index dropped and made again, if it can be made as it is later
  const created = indexCreation(change.table, change.after);
  if (created.some((one) => one.sql.startsWith('--'))) return created;
  return [
    step(
      SQL_PHASES.dropConstraint,
      `DROP INDEX ${indexName(change.table, change.after.name)};`,
      KEY_DROP_RANK
    ),
    ...created
  ];
}
