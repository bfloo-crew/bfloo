// The SQL of the changes of enum types: a type added, dropped, renamed or moved to another schema,
// a label added or renamed, and the two changes PostgreSQL has no statement for, a label dropped
// and the labels put in another order, which make the type again and move the columns that use it
// to the new one

import type {
  EnumAdded,
  EnumLabelAdded,
  EnumLabelRemoved,
  EnumLabelRenamed,
  EnumLabelsReordered,
  EnumMoved,
  EnumName,
  EnumRemoved,
  EnumRenamed
} from '../diff/types.ts';
import { portableLiteral, qualified, quoteIdent } from '../lib/sql-names.ts';
import type { SnapshotEnum } from '../snapshot/types.ts';
import { SQL_PHASES } from './constants.ts';
import { cannotWrite, holdsName, laterEnum, nameHeld, step } from './sql-steps.ts';
import type { SqlContext, SqlStep } from './types.ts';

// The labels as the list `AS ENUM (...)` takes
function labelList(labels: readonly string[]): string {
  return labels.map(portableLiteral).join(', ');
}

/**
 * Writes the SQL of an enum type added: `CREATE TYPE ... AS ENUM` with its labels in their order.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function enumAddedSteps(change: EnumAdded): SqlStep[] {
  return [
    step(
      SQL_PHASES.createType,
      `CREATE TYPE ${qualified(change.enumType)} AS ENUM (${labelList(change.labels)});`
    )
  ];
}

/**
 * Writes the SQL of an enum type dropped: `DROP TYPE`, after the columns that used it.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function enumRemovedSteps(change: EnumRemoved): SqlStep[] {
  return [step(SQL_PHASES.dropType, `DROP TYPE ${qualified(change.enumType)};`)];
}

// Whether the earlier snapshot has an enum type other than `own` under a name in its schema: the
// name a rename or a move gives it
function enumNameHeld(context: SqlContext, own: EnumName, given: EnumName): boolean {
  const earlier = context.before.enums;
  const mine = earlier.find((type) => type.namespace === own.namespace && type.name === own.name);
  return holdsName(
    earlier.filter((type) => type.namespace === given.namespace),
    given.name,
    mine
  );
}

/**
 * Writes the SQL of an enum type renamed: `RENAME TO`.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when another type of the schema, as it was, has the name it is
 * given (a swap of names, a chain of renames, a type dropped).
 */
export function enumRenamedSteps(change: EnumRenamed, context: SqlContext): SqlStep[] {
  // 1. A name another type of the earlier schema holds, which renames and drops free only later
  if (enumNameHeld(context, change.before, change.after)) {
    return nameHeld(SQL_PHASES.renameType, 'enum type', change.after.name);
  }

  // 2. The rename
  return [
    step(
      SQL_PHASES.renameType,
      `ALTER TYPE ${qualified(change.before)} RENAME TO ${quoteIdent(change.after.name)};`
    )
  ];
}

/**
 * Writes the SQL of an enum type moved to another schema: `SET SCHEMA`, after a `RENAME TO` when
 * it was renamed too.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when another type, as it was, has the name the type is given in
 * the schema it leaves (when renamed) or in the schema it moves to.
 */
export function enumMovedSteps(change: EnumMoved, context: SqlContext): SqlStep[] {
  // 1. A name another type of the earlier schemas holds, which renames and drops free only later
  const { before, after } = change;
  const renamed = before.name !== after.name;
  if (
    enumNameHeld(context, before, after) ||
    (renamed && enumNameHeld(context, before, { namespace: before.namespace, name: after.name }))
  ) {
    return nameHeld(SQL_PHASES.renameType, 'enum type', after.name);
  }

  // 2. The rename, and the move
  const steps: SqlStep[] = [];
  if (renamed) {
    steps.push(
      step(
        SQL_PHASES.renameType,
        `ALTER TYPE ${qualified(before)} RENAME TO ${quoteIdent(after.name)};`
      )
    );
  }
  steps.push(
    step(
      SQL_PHASES.renameType,
      `ALTER TYPE ${qualified({ namespace: before.namespace, name: after.name })} SET SCHEMA ${quoteIdent(after.namespace)};`
    )
  );
  return steps;
}

// The type as the earlier snapshot has it: the same type as the later one by its oid within one
// database, else by its name. A type is never in two schemas of one name
function earlierEnum(context: SqlContext, later: SnapshotEnum): SnapshotEnum | undefined {
  return (
    context.before.enums.find((type) => type.oid === later.oid) ??
    context.before.enums.find(
      (type) => type.namespace === later.namespace && type.name === later.name
    )
  );
}

/**
 * Writes the SQL of a label added: `ADD VALUE` after the label before it, or, for the first label,
 * before the first label after it that the earlier type has too (the labels added with it follow
 * the one before them, so they are made in order; a type with no such label takes a plain `ADD
 * VALUE`).
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the label comes first and the later type is not found.
 */
export function enumLabelAddedSteps(change: EnumLabelAdded, context: SqlContext): SqlStep[] {
  const type = qualified(change.enumType);
  const added = `ALTER TYPE ${type} ADD VALUE ${portableLiteral(change.label)}`;

  // 1. After the label before it
  if (change.precededBy !== null) {
    return [step(SQL_PHASES.createType, `${added} AFTER ${portableLiteral(change.precededBy)};`)];
  }

  // 2. First: before the first label after it that the earlier type has too, as the labels added
  // with it are not there yet
  const later = laterEnum(context, change.enumType);
  if (later === undefined) {
    return cannotWrite(SQL_PHASES.createType, 'the later schema holds no such enum type');
  }
  const earlier = earlierEnum(context, later);
  if (earlier === undefined) {
    return cannotWrite(SQL_PHASES.createType, 'the earlier schema holds no such enum type');
  }
  const held = new Set(earlier.labels.map((label) => label.oid));
  const next = later.labels.slice(change.index + 1).find((label) => held.has(label.oid));
  return [
    step(
      SQL_PHASES.createType,
      next === undefined ? `${added};` : `${added} BEFORE ${portableLiteral(next.label)};`
    )
  ];
}

/**
 * Writes the SQL of a label renamed: `RENAME VALUE`.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function enumLabelRenamedSteps(change: EnumLabelRenamed): SqlStep[] {
  return [
    step(
      SQL_PHASES.createType,
      `ALTER TYPE ${qualified(change.enumType)} RENAME VALUE ${portableLiteral(change.before)} TO ${portableLiteral(change.after)};`
    )
  ];
}

// The statements of one table that move its columns of the enum type to the new type: each column's
// default dropped first and given back after, as PostgreSQL cannot cast it, and the column
// converted through text (an array column through an array of text). Or why it cannot be written
function movedColumnsOf(
  context: SqlContext,
  earlier: SnapshotEnum,
  next: EnumName
): { statements: string[] } | { problem: string } {
  // The type as a column's type reads in the earlier snapshot, and as an array of it
  const written = qualified(earlier);
  const statements: string[] = [];
  for (const table of context.before.tables) {
    // A table the later snapshot lacks is dropped before, and one kept is named as it is later
    const kept = context.after.tables.find((candidate) => candidate.oid === table.oid);
    if (kept === undefined) continue;

    // A partition's columns move with its parent's: `ALTER COLUMN TYPE` on an inherited column
    // fails
    if (table.partitionOf !== null) continue;
    const actions: string[] = [];
    for (const column of table.columns) {
      const array = column.type === `${written}[]`;
      if (column.type !== written && !array) continue;

      // A column the later snapshot lacks is dropped later, and is named as it is later
      const stays = kept.columns.find((candidate) => candidate.attnum === column.attnum);
      if (stays === undefined) continue;
      if (column.generated !== null) {
        return { problem: `the generated column ${column.name} uses the type` };
      }
      const name = quoteIdent(stays.name);
      const target = array ? `${qualified(next)}[]` : qualified(next);
      const through = array ? 'text[]' : 'text';
      if (column.default !== null) actions.push(`ALTER COLUMN ${name} DROP DEFAULT`);
      actions.push(`ALTER COLUMN ${name} TYPE ${target} USING ${name}::${through}::${target}`);
      // The default is given back only when it stays as it was: another one is set by the
      // column's own change, and the earlier one may name a label the new type lacks
      if (column.default !== null && stays.default === column.default)
        actions.push(`ALTER COLUMN ${name} SET DEFAULT ${column.default}`);
    }
    if (actions.length > 0)
      statements.push(`ALTER TABLE ${qualified(kept)} ${actions.join(', ')};`);
  }
  return { statements };
}

// The type made again with the labels the later snapshot has, in its order: the old type renamed
// out of the way, the new one made, the columns that used the old one moved to it, the old one
// dropped. PostgreSQL has no `DROP VALUE` and no way to reorder labels
function rebuildSteps(enumType: EnumName, context: SqlContext): SqlStep[] {
  const phase = SQL_PHASES.rebuildType;

  // 1. The type as both snapshots have it
  const later = laterEnum(context, enumType);
  if (later === undefined) return cannotWrite(phase, 'the later schema holds no such enum type');
  const earlier = earlierEnum(context, later);
  if (earlier === undefined)
    return cannotWrite(phase, 'the earlier schema holds no such enum type');

  // 2. The name the old type waits under (the type has its later name by now, as renames come
  // first), which no enum type of the schema may have
  const waiting = `${enumType.name}_old`;
  const taken = [...context.before.enums, ...context.after.enums].some(
    (type) => type.namespace === enumType.namespace && type.name === waiting
  );
  if (taken) {
    return cannotWrite(
      phase,
      `a type named ${waiting} is there already, where the old type would wait`
    );
  }

  // 3. The columns moved to the new type
  const moved = movedColumnsOf(context, earlier, enumType);
  if ('problem' in moved) return cannotWrite(phase, moved.problem);

  // 4. The statements in the order they run
  return [
    step(phase, `ALTER TYPE ${qualified(enumType)} RENAME TO ${quoteIdent(waiting)};`),
    step(
      phase,
      `CREATE TYPE ${qualified(enumType)} AS ENUM (${labelList(later.labels.map((one) => one.label))});`
    ),
    ...moved.statements.map((sql) => step(phase, sql)),
    // The old type is dropped last, once the columns the later snapshot lacks, which still use it,
    // are dropped
    step(
      SQL_PHASES.dropType,
      `DROP TYPE ${qualified({ namespace: enumType.namespace, name: waiting })};`
    )
  ];
}

/**
 * Writes the SQL of a label dropped: PostgreSQL has no `DROP VALUE`, so the type is renamed out of
 * the way, made again with the labels the later snapshot has, every column that used it moved to
 * the new type through text, and the old type dropped.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the type, or a column that uses it, cannot be written.
 */
export function enumLabelRemovedSteps(change: EnumLabelRemoved, context: SqlContext): SqlStep[] {
  return rebuildSteps(change.enumType, context);
}

/**
 * Writes the SQL of the labels of a type put in another order: the same as a label dropped, as
 * PostgreSQL has no way to reorder them.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the type, or a column that uses it, cannot be written.
 */
export function enumLabelsReorderedSteps(
  change: EnumLabelsReordered,
  context: SqlContext
): SqlStep[] {
  return rebuildSteps(change.enumType, context);
}
