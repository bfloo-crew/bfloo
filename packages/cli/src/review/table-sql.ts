// The SQL of the changes of tables and partitions: a table made with its columns, keys and indexes,
// dropped, renamed, moved to another schema, and a partition attached, detached or given other
// bounds

import type {
  PartitionAttached,
  PartitionBoundChanged,
  PartitionDetached,
  PartitionKeyChanged,
  TableAdded,
  TableKindChanged,
  TableMoved,
  TableName,
  TableRemoved,
  TableRenamed
} from '../diff/types.ts';
import { qualified, quoteIdent } from '../lib/sql-names.ts';
import type { SnapshotConstraint, SnapshotTable } from '../snapshot/types.ts';
import { columnDefinition } from './column-definition.ts';
import { SQL_PHASES } from './constants.ts';
import { constraintAddition, indexCreation } from './constraint-sql.ts';
import { cannotWrite, holdsName, laterTable, nameHeld, step } from './sql-steps.ts';
import { createRank, dropRank, inDropCycle } from './table-order.ts';
import type { SqlContext, SqlStep } from './types.ts';

// The statement that makes a table, and the statements that must follow it for what the statement
// cannot say: `CREATE TABLE` with the columns, or `PARTITION OF` its parent with its bounds, and
// `PARTITION BY` for a partitioned table. Or why the table cannot be written
function creationOf(table: SnapshotTable): { sql: string; after: string[] } | { problem: string } {
  const name = qualified(table);
  const split = table.partitionKey === null ? '' : ` PARTITION BY ${table.partitionKey}`;

  // 1. A partition takes its columns from its parent
  if (table.partitionOf !== null) {
    const parent = qualified(table.partitionOf);
    return {
      sql: `CREATE TABLE ${name} PARTITION OF ${parent} ${table.partitionOf.bound}${split};`,
      after: []
    };
  }

  // 2. Any other table lists its columns; a NOT NULL that is NOT VALID follows the table
  const definitions: string[] = [];
  const after: string[] = [];
  for (const column of table.columns) {
    const definition = columnDefinition(table, column);
    if ('problem' in definition) return definition;
    definitions.push(definition.sql);
    if (definition.notValid) {
      after.push(`ALTER TABLE ${name} ADD NOT NULL ${quoteIdent(column.name)} NOT VALID;`);
    }
  }
  return { sql: `CREATE TABLE ${name} (${definitions.join(', ')})${split};`, after };
}

// The constraints a new table has of its own: a partition's copies of its parent's checks, which
// `PARTITION OF` makes, are left out
function ownConstraintsOf(table: SnapshotTable, context: SqlContext): SnapshotConstraint[] {
  const parent =
    table.partitionOf === null
      ? undefined
      : context.after.tables.find((candidate) => candidate.oid === table.partitionOf?.oid);
  return table.constraints.filter(
    (constraint) =>
      parent?.constraints.some(
        (inherited) =>
          inherited.name === constraint.name && inherited.definition === constraint.definition
      ) !== true
  );
}

/**
 * Writes the SQL of a table added: `CREATE TABLE` with its columns (a partition: `PARTITION OF`
 * its parent with its bounds), then each constraint as `ADD CONSTRAINT` and each index as its
 * definition, the way PostgreSQL's own dump writes them. A column that draws its default from a
 * sequence `serial` would not make cannot be written, and an index that is not valid cannot be
 * made so: each is told in a comment line.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps.
 */
export function tableAddedSteps(change: TableAdded, context: SqlContext): SqlStep[] {
  // 1. The table as the later snapshot has it
  const table = laterTable(context, change.table);
  if (table === undefined) {
    return cannotWrite(SQL_PHASES.createTable, 'the later schema holds no such table');
  }

  // 2. The table made, a partition after its parent
  const created = creationOf(table);
  if ('problem' in created) return cannotWrite(SQL_PHASES.createTable, created.problem);
  const rank = createRank(context.after, table);
  const steps = [
    step(SQL_PHASES.createTable, created.sql, rank),
    ...created.after.map((sql) => step(SQL_PHASES.alterColumn, sql))
  ];

  // 3. Its constraints and then its indexes, each after the tables are made
  for (const constraint of ownConstraintsOf(table, context)) {
    steps.push(constraintAddition(table, constraint));
  }
  for (const index of table.indexes) steps.push(...indexCreation(table, index));
  return steps;
}

/**
 * Writes the SQL of a table removed: `DROP TABLE`. A foreign key that points at the table is its
 * own change, run before it.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps.
 */
export function tableRemovedSteps(change: TableRemoved, context: SqlContext): SqlStep[] {
  // A table dropped after its partitions and after the tables whose keys point at it
  const table = context.before.tables.find(
    (candidate) =>
      candidate.namespace === change.table.namespace && candidate.name === change.table.name
  );
  const rank = table === undefined ? 0 : dropRank(context.before, table);

  // Tables dropped together that point at each other have no order that runs
  if (table !== undefined && inDropCycle(context.before, context.after, table)) {
    return cannotWrite(
      SQL_PHASES.dropTable,
      `the table ${change.table.name} and tables dropped with it point at each other with foreign keys`
    );
  }
  return [step(SQL_PHASES.dropTable, `DROP TABLE ${qualified(change.table)};`, rank)];
}

// Whether the earlier snapshot has a table other than `own` under a name in its schema: the name a
// rename or a move gives it
function tableNameHeld(context: SqlContext, own: TableName, given: TableName): boolean {
  const earlier = context.before.tables;
  const mine = earlier.find(
    (table) => table.namespace === own.namespace && table.name === own.name
  );
  return holdsName(
    earlier.filter((table) => table.namespace === given.namespace),
    given.name,
    mine
  );
}

/**
 * Writes the SQL of a table renamed: `RENAME TO`.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when another table of the schema, as it was, has the name it
 * is given (a swap of names, a chain of renames, a table dropped).
 */
export function tableRenamedSteps(change: TableRenamed, context: SqlContext): SqlStep[] {
  // 1. A name another table of the earlier schema holds, which renames and drops free only later
  const { before, after } = change;
  if (tableNameHeld(context, before, after)) {
    return nameHeld(SQL_PHASES.renameTable, 'table', after.name);
  }

  // 2. The rename
  return [
    step(
      SQL_PHASES.renameTable,
      `ALTER TABLE ${qualified(change.before)} RENAME TO ${quoteIdent(change.after.name)};`
    )
  ];
}

/**
 * Writes the SQL of a table moved to another schema: `SET SCHEMA`, after a `RENAME TO` when it
 * was renamed too.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps; a comment line when another table, as it was, has the name the table is given
 * in the schema it leaves (when renamed) or in the schema it moves to.
 */
export function tableMovedSteps(change: TableMoved, context: SqlContext): SqlStep[] {
  // 1. A name another table of the earlier schemas holds, which renames and drops free only later
  const { before, after } = change;
  const renamed = before.name !== after.name;
  if (
    tableNameHeld(context, before, { namespace: after.namespace, name: after.name }) ||
    (renamed && tableNameHeld(context, before, { namespace: before.namespace, name: after.name }))
  ) {
    return nameHeld(SQL_PHASES.renameTable, 'table', after.name);
  }

  // 2. The rename, and the move
  const steps: SqlStep[] = [];
  if (renamed) {
    steps.push(
      step(
        SQL_PHASES.renameTable,
        `ALTER TABLE ${qualified(before)} RENAME TO ${quoteIdent(after.name)};`
      )
    );
  }
  steps.push(
    step(
      SQL_PHASES.renameTable,
      `ALTER TABLE ${qualified({ namespace: before.namespace, name: after.name })} SET SCHEMA ${quoteIdent(after.namespace)};`
    )
  );
  return steps;
}

/**
 * Says that a table cannot be changed between plain and partitioned: PostgreSQL has no `ALTER` for
 * it, and making the table again would lose what it holds.
 *
 * @param change - The change.
 * @returns The comment line.
 */
export function tableKindChangedSteps(change: TableKindChanged): SqlStep[] {
  return cannotWrite(
    SQL_PHASES.createTable,
    `PostgreSQL cannot make the table ${change.table.name} ${change.tableKind.after === 'partitioned' ? 'partitioned' : 'plain'} in place`
  );
}

/**
 * Says that a partitioned table's key cannot be changed in place: PostgreSQL has no `ALTER` for
 * it, and making the table again would lose what it holds. A review never has this change (within
 * one database a changed key is a table removed and one added); only a comparison of two databases
 * gives it, and the gate writes no SQL for its drift.
 *
 * @param change - The change.
 * @returns The comment line.
 */
export function partitionKeyChangedSteps(change: PartitionKeyChanged): SqlStep[] {
  return cannotWrite(
    SQL_PHASES.createTable,
    `PostgreSQL cannot change the key of the table ${change.table.name} to ${change.partitionKey.after} in place`
  );
}

// The statement that attaches a table to its parent, with its bounds as printed, after the
// partitions above it
function attachStep(
  table: TableName,
  parent: TableName,
  bound: string,
  context: SqlContext
): SqlStep {
  const later = laterTable(context, table);
  const rank = later === undefined ? 0 : createRank(context.after, later);
  return step(
    SQL_PHASES.attach,
    `ALTER TABLE ${qualified(parent)} ATTACH PARTITION ${qualified(table)} ${bound};`,
    rank
  );
}

// The statement that detaches a table from its parent
function detachStep(table: TableName, parent: TableName): SqlStep {
  return step(
    SQL_PHASES.detach,
    `ALTER TABLE ${qualified(parent)} DETACH PARTITION ${qualified(table)};`
  );
}

/**
 * Writes the SQL of a table attached as a partition: `ATTACH PARTITION` with the bounds as
 * printed.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps.
 */
export function partitionAttachedSteps(change: PartitionAttached, context: SqlContext): SqlStep[] {
  return [attachStep(change.table, change.parent, change.bound, context)];
}

/**
 * Writes the SQL of a partition detached: `DETACH PARTITION`.
 *
 * @param change - The change.
 * @returns The steps.
 */
export function partitionDetachedSteps(change: PartitionDetached): SqlStep[] {
  return [detachStep(change.table, change.parent)];
}

/**
 * Writes the SQL of a partition given other bounds: `DETACH PARTITION` and then `ATTACH
 * PARTITION` with the later bounds, as PostgreSQL has no way to change them in place.
 *
 * @param change - The change.
 * @param context - The two snapshots.
 * @returns The steps.
 */
export function partitionBoundChangedSteps(
  change: PartitionBoundChanged,
  context: SqlContext
): SqlStep[] {
  return [
    detachStep(change.table, change.parent),
    attachStep(change.table, change.parent, change.bound.after, context)
  ];
}
