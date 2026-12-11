// The SQL of the changes of columns: added, dropped, renamed and changed. A column changed gets one
// `ALTER TABLE` with an action for each field that moved, the way a person writes it; what
// PostgreSQL cannot change in place, how a column is generated, is made by dropping the column and
// adding it again, with a comment line that says so

import type { ColumnAdded, ColumnChanged, ColumnRemoved, ColumnRenamed } from '../diff/types.ts';
import { qualified, quoteIdent } from '../lib/sql-names.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';
import { columnDefinition, drawsFromSequence } from './column-definition.ts';
import { SET_EXPRESSION_MAJOR, SQL_PHASES } from './constants.ts';
import {
  cannotWrite,
  earlierTable,
  holdsName,
  inheritedColumn,
  keepsParentColumns,
  laterColumn,
  nameHeld,
  step
} from './sql-steps.ts';
import type { SqlContext, SqlStep } from './types.ts';

// What is said before a column that is made again, where PostgreSQL has no way to change it in
// place: the column moves to the end of the table's columns, what it holds is lost, and so are the
// indexes and constraints over it, which the changes of a schema never list (as of 2026-11-30)
const MADE_AGAIN_NOTE =
  "-- PostgreSQL cannot do this change in place: the column is dropped and added again, which loses what it holds, moves it after the table's other columns and drops the indexes and constraints over it, which the changes do not list.";

/**
 * Writes the SQL of a column added: `ADD COLUMN` with its type, collation, identity, default,
 * generated expression and NOT NULL, and `ADD NOT NULL ... NOT VALID` for a NOT NULL that is NOT
 * VALID (PostgreSQL 18), in the same statement.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the column cannot be written, or when it is a partition's
 * and the partitioned table's change makes it.
 */
export function columnAddedSteps(change: ColumnAdded, context: SqlContext): SqlStep[] {
  if (keepsParentColumns(context, change.table)) return inheritedColumn(SQL_PHASES.alterColumn);
  const definition = columnDefinition(change.table, change.column);
  if ('problem' in definition) return cannotWrite(SQL_PHASES.alterColumn, definition.problem);
  const notValid = definition.notValid
    ? `, ADD NOT NULL ${quoteIdent(change.column.name)} NOT VALID`
    : '';
  return [
    step(
      SQL_PHASES.alterColumn,
      `ALTER TABLE ${qualified(change.table)} ADD COLUMN ${definition.sql}${notValid};`
    )
  ];
}

/**
 * Writes the SQL of a column dropped: `DROP COLUMN`.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the column is a partition's and the partitioned table's
 * change drops it.
 */
export function columnRemovedSteps(change: ColumnRemoved, context: SqlContext): SqlStep[] {
  if (keepsParentColumns(context, change.table)) return inheritedColumn(SQL_PHASES.alterColumn);
  return [
    step(
      SQL_PHASES.alterColumn,
      `ALTER TABLE ${qualified(change.table)} DROP COLUMN ${quoteIdent(change.column.name)};`
    )
  ];
}

/**
 * Writes the SQL of a column renamed: `RENAME COLUMN`.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when the column is a partition's and the partitioned table's
 * change renames it, or when another column of the table, as it was, has the name it is given
 * (two columns swapping names, a chain of renames, a column dropped).
 */
export function columnRenamedSteps(change: ColumnRenamed, context: SqlContext): SqlStep[] {
  // 1. A column of a partition that stays attached, which its parent's change renames too
  if (keepsParentColumns(context, change.table)) return inheritedColumn(SQL_PHASES.renameObject);

  // 2. A name another column of the earlier table holds, which renames and drops free only later
  const columns = earlierTable(context, change.table)?.columns ?? [];
  const own = columns.find((candidate) => candidate.attnum === change.attnum);
  if (holdsName(columns, change.after, own)) {
    return nameHeld(SQL_PHASES.renameObject, 'column', change.after);
  }

  // 3. The rename
  return [
    step(
      SQL_PHASES.renameObject,
      `ALTER TABLE ${qualified(change.table)} RENAME COLUMN ${quoteIdent(change.before)} TO ${quoteIdent(change.after)};`
    )
  ];
}

// Whether PostgreSQL cannot make the change of how the column is generated in place: it can change
// a generated column's expression (a virtual one's always, a stored one's from PostgreSQL 17) and
// drop a stored one's expression, and nothing else, so a column that becomes generated, stops being
// a virtual one or changes between stored and virtual is made again
function needsMakingAgain(change: ColumnChanged, major: number): boolean {
  const { generated, generatedKind } = change.fields;
  if (generated === undefined) return generatedKind !== undefined;

  // The expression changed on a column that stays generated, in the kind it has
  if (generated.before !== null && generated.after !== null) {
    if (generatedKind !== undefined) return true;
    return change.generation?.kind === 'stored' && major < SET_EXPRESSION_MAJOR;
  }

  // The expression dropped: in place only for a stored column
  if (generated.before !== null) return generatedKind?.before !== 'stored';
  return true;
}

// The columns made again as the later snapshot has them: its drop and its addition in one
// statement, after a note that says why
function madeAgainSteps(change: ColumnChanged, column: SnapshotColumn): SqlStep[] {
  const definition = columnDefinition(change.table, column);
  if ('problem' in definition) return cannotWrite(SQL_PHASES.alterColumn, definition.problem);
  const notValid = definition.notValid ? `, ADD NOT NULL ${quoteIdent(column.name)} NOT VALID` : '';
  return [
    step(SQL_PHASES.alterColumn, MADE_AGAIN_NOTE),
    step(
      SQL_PHASES.alterColumn,
      `ALTER TABLE ${qualified(change.table)} DROP COLUMN ${quoteIdent(column.name)}, ADD COLUMN ${definition.sql}${notValid};`
    )
  ];
}

// The actions of the one `ALTER TABLE` that makes the changed fields of a column, in the order
// they must run: the default dropped before the type changes, the type (or the collation, which
// only a type change sets), the default set again, NOT NULL, identity, and the expression
function actionsOf(change: ColumnChanged, column: SnapshotColumn): string[] {
  const { fields } = change;
  const name = quoteIdent(change.column.name);
  const actions: string[] = [];

  // 1. A column whose type changes loses its default for the change and gets it back after, as
  // PostgreSQL has to cast the default too; it is the later default that is set
  const later = column.default;
  const typed = fields.type !== undefined;
  const hadDefault = fields.default !== undefined && fields.default.before !== null;
  if (typed && (later !== null || hadDefault)) actions.push(`ALTER COLUMN ${name} DROP DEFAULT`);

  // 2. The type, or the collation, which `TYPE` sets and, without `COLLATE`, resets to the type's
  // own: so the later collation is always written. A generated column takes no `USING`
  if (fields.type !== undefined || fields.collation !== undefined) {
    const collate = column.collation === null ? '' : ` COLLATE ${column.collation}`;
    const using =
      fields.type !== undefined && column.generated === null
        ? ` USING ${name}::${column.type}`
        : '';
    actions.push(`ALTER COLUMN ${name} TYPE ${column.type}${collate}${using}`);
  }

  // 3. The default: given back after a type change, else set or dropped as it moved
  if (typed) {
    if (later !== null) actions.push(`ALTER COLUMN ${name} SET DEFAULT ${later}`);
  } else if (fields.default !== undefined) {
    const { after } = fields.default;
    actions.push(
      after === null
        ? `ALTER COLUMN ${name} DROP DEFAULT`
        : `ALTER COLUMN ${name} SET DEFAULT ${after}`
    );
  }

  // 4. NOT NULL: dropped, set, or added NOT VALID, and a NOT NULL that moves from valid to NOT
  // VALID (or the other way) while the column stays NOT NULL
  if (fields.notNull !== undefined) {
    if (!fields.notNull.after) actions.push(`ALTER COLUMN ${name} DROP NOT NULL`);
    else if (change.notNullNotValid === true) actions.push(`ADD NOT NULL ${name} NOT VALID`);
    else actions.push(`ALTER COLUMN ${name} SET NOT NULL`);
  }
  if (fields.notNullValidated !== undefined) {
    if (fields.notNullValidated.after) actions.push(`ALTER COLUMN ${name} SET NOT NULL`);
    else actions.push(`ALTER COLUMN ${name} DROP NOT NULL`, `ADD NOT NULL ${name} NOT VALID`);
  }

  // 5. Identity: added, dropped or changed between ALWAYS and BY DEFAULT
  if (fields.identity !== undefined) {
    const { before, after } = fields.identity;
    if (after === null) {
      actions.push(`ALTER COLUMN ${name} DROP IDENTITY`);
    } else {
      const kind = after === 'always' ? 'ALWAYS' : 'BY DEFAULT';
      actions.push(
        before === null
          ? `ALTER COLUMN ${name} ADD GENERATED ${kind} AS IDENTITY`
          : `ALTER COLUMN ${name} SET GENERATED ${kind}`
      );
    }
  }

  // 6. The generated expression, changed or dropped in place (the other changes are made again)
  if (fields.generated !== undefined) {
    const { after } = fields.generated;
    actions.push(
      after === null
        ? `ALTER COLUMN ${name} DROP EXPRESSION`
        : `ALTER COLUMN ${name} SET EXPRESSION AS (${after})`
    );
  }
  return actions;
}

/**
 * Writes the SQL of a column changed: one `ALTER TABLE` with an action for each field that
 * moved, written from the column as the later snapshot has it (a type change takes `USING` with a
 * cast and gives a default back after it; a collation is set with `TYPE ... COLLATE`). A column
 * that becomes generated, stops being a virtual one or changes between stored and virtual, or has
 * its stored expression changed before PostgreSQL 17, is dropped and added again, with a comment
 * line that says it loses what it holds.
 *
 * @param change - The change.
 * @param context - The two snapshots and the PostgreSQL major.
 * @returns The steps; a comment line when the later snapshot has no such column, when the column
 * is a partition's and the partitioned table's change makes it, or when the later default draws
 * from a sequence the snapshot does not hold.
 */
export function columnChangedSteps(change: ColumnChanged, context: SqlContext): SqlStep[] {
  // 1. The column as the later snapshot has it, which holds what the change's fields do not
  const column = laterColumn(context, change.table, change.column.name);
  if (column === undefined) {
    return cannotWrite(SQL_PHASES.alterColumn, 'the later schema holds no such column');
  }

  // 2. A column of a partition that stays attached, which its parent's change makes too
  if (keepsParentColumns(context, change.table)) return inheritedColumn(SQL_PHASES.alterColumn);

  // 3. A new default drawn from a sequence, which the snapshot does not hold
  if (change.fields.default !== undefined && drawsFromSequence(column)) {
    return cannotWrite(
      SQL_PHASES.alterColumn,
      `the column ${column.name} draws its default from a sequence the schema compared does not hold`
    );
  }

  // 4. A change PostgreSQL cannot make in place
  if (needsMakingAgain(change, context.major)) return madeAgainSteps(change, column);

  // 5. One statement with the actions of the fields that moved
  const actions = actionsOf(change, column);
  if (actions.length === 0) {
    return cannotWrite(SQL_PHASES.alterColumn, 'no field of the column differs');
  }
  return [
    step(SQL_PHASES.alterColumn, `ALTER TABLE ${qualified(change.table)} ${actions.join(', ')};`)
  ];
}
