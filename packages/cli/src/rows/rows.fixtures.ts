// Test only: the questions of a count, built by hand under the names a target has, for the specs of
// the rights, the leaves, the check of a key on the target, the SQL, the findings' rows, the
// questions and the count (rights.unit.spec.ts, leaves.unit.spec.ts, same-on-target.unit.spec.ts,
// sql.unit.spec.ts, finding-rows.unit.spec.ts, questions.unit.spec.ts, count.unit.spec.ts,
// count.integration.spec.ts, count-pooler.docker.spec.ts), among them, as of 2026-12-12, the
// questions about a check and about a foreign key, and, as of 2026-12-18, one about an enum label,
// and, as of 2026-12-20, one about a narrower type, with the sequence of an identity column

import { expect } from 'bun:test';

import { openWatchedSession } from '@bfloo/database/connection/watched';
import { eventually } from '@bfloo/test-harness';

import type { TableName } from '../diff/types.ts';
import type { Narrowing } from '../findings/type-changes.ts';
import type { NamedIdentity } from '../snapshot/types.ts';
import type {
  AllQuestion,
  CheckedAgain,
  CheckQuestion,
  CheckReading,
  DroppedTableQuestion,
  DropQuestion,
  DropReading,
  DuplicateQuestion,
  ForeignKeyEquality,
  ForeignKeyQuestion,
  GroupedKey,
  GroupedQuestion,
  KeyColumn,
  LabelQuestion,
  NotFittingQuestion,
  NullQuestion,
  ReadyCheckQuestion,
  ReadyDropQuestion,
  ReadyForeignKeyQuestion,
  SequenceRange,
  ValueQuestion
} from './types.ts';

// How a scan of the rows starts, a table's (`tableScanSql`), a key's (`duplicateScanSql`) or a
// check's (`checkScanSql`, as of 2026-12-12), as against the reads of the catalog, which go on with
// `WITH` or name their columns
const SCAN_STARTS = ['SELECT count(*)', 'SELECT coalesce(sum(n), 0)'];

/**
 * Runs a schema change while a count that lingers (`lingeringScans`) holds its lock, as one
 * arrives during a count of a large table: it waits until a statement of the database sleeps in a
 * scan's transaction, then makes the change, which queues behind the scan's lock, so the count has
 * to give way for it to go through.
 *
 * @typeParam Result - What the count answers.
 * @param counting - The count, already started.
 * @param asleep - How many statements of the database sleep now (`pg_sleep`), asked of the
 * database itself.
 * @param change - Makes the schema change, which finishes once it has the lock.
 * @returns What the count answered, once the change is done.
 */
export async function changeWhileCounting<Result>(
  counting: Promise<Result>,
  asleep: () => Promise<number>,
  change: () => Promise<unknown>
): Promise<Result> {
  // 1. The scan has taken its lock once its transaction sleeps
  await eventually(async () => {
    expect(await asleep()).toBe(1);
  });

  // 2. The change, which goes through only when the count gives way, and the count's answer
  await change();
  return await counting;
}

/**
 * Opens a watched session whose scans last: each scan of a table, or of a key's duplicates, is
 * wrapped in one statement that sleeps after the scan (a read is one statement), so the scan's lock
 * on the table is held while the sleep runs and a schema change that arrives meanwhile queues
 * behind it, as one does behind a count of a table too large to read in a moment. The sleep is what
 * the watcher cancels. Every other read (the rights query, the check of how the target compares a
 * key) is as it is. A spec gives it as `countRows`'s `open`.
 *
 * @param seconds - How long each scan's transaction sleeps, if nothing cancels it.
 * @returns A replacement for `openWatchedSession`.
 */
export function lingeringScans(seconds: number): typeof openWatchedSession {
  return async (settings, options) => {
    // 1. The real session, or why it could not be opened
    const opened = await openWatchedSession(settings, options);
    if (!('session' in opened)) return opened;

    // 2. The same session, whose scans are followed by a sleep
    const { session } = opened;
    return {
      session: {
        close: () => session.close(),
        read: (sql, limits) =>
          session.read(
            SCAN_STARTS.some((start) => sql.startsWith(start))
              ? `SELECT scan.*, pg_sleep(${seconds}) AS lingered FROM (${sql}) AS scan`
              : sql,
            limits
          )
      }
    };
  };
}

/**
 * Opens a watched session that makes a change to the database right before its first scan: after the
 * rights query said what the scan's table is, and before the scan reads it by name. A spec gives it
 * as `countRows`'s `open`.
 *
 * @param change - Makes the change.
 * @returns A replacement for `openWatchedSession`.
 */
export function changingBeforeScan(change: () => Promise<unknown>): typeof openWatchedSession {
  return async (settings, options) => {
    // 1. The real session, or why it could not be opened
    const opened = await openWatchedSession(settings, options);
    if (!('session' in opened)) return opened;

    // 2. The same session, whose first scan finds the change made
    const { session } = opened;
    let changed = false;
    return {
      session: {
        close: () => session.close(),
        read: async (sql, limits) => {
          if (!changed && SCAN_STARTS.some((start) => sql.startsWith(start))) {
            changed = true;
            await change();
          }
          return await session.read(sql, limits);
        }
      }
    };
  };
}

/**
 * A table by its schema and name.
 *
 * @param name - The table's name.
 * @param namespace - The table's schema; `public` when left out.
 * @returns The table's name, as the diff and the questions hold it.
 */
export function tableOf(name: string, namespace = 'public'): TableName {
  return { namespace, name };
}

/**
 * A row of the rights query (`rightsSql`), as `pg` gives it, for a table and column the role may
 * read: every right, no row security and an estimate of 120 rows, on a PostgreSQL 16 that has
 * `pg_input_is_valid` (as of 2026-12-20); each field can be overridden by its column's name.
 *
 * @param finding - The finding the row answers.
 * @param parts - The columns to give another value.
 * @returns The row.
 */
export function rightsRow(
  finding: number,
  parts: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    finding,
    table_found: true,
    column_found: true,
    can_use_schema: true,
    can_read: true,
    row_security: false,
    tuples: 120,
    relkind: 'r',
    foreign_below: false,
    has_children: false,
    collation: null,
    column_type: null,
    type_same: true,
    has_input_check: true,
    server_major: 16,
    ...parts
  };
}

/**
 * A row of the leaves' query (`leavesSql`), as `pg` gives it, for a local table the role may read:
 * every right, no row security and an estimate of 120 rows; each field can be overridden by its
 * column's name.
 *
 * @param finding - The finding the row answers.
 * @param name - The leaf's name, in the schema `public` (`leaf_namespace` can be overridden).
 * @param parts - The columns to give another value.
 * @returns The row.
 */
export function leafRow(
  finding: number,
  name: string,
  parts: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    finding,
    leaf_namespace: 'public',
    leaf_name: name,
    can_use_schema: true,
    can_read: true,
    row_security: false,
    tuples: 120,
    detach_pending: false,
    ...parts
  };
}

/**
 * A question about the NULLs of a column, for the finding at a place.
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param column - The column, by the name the target has.
 * @param nameInTarget - The target's full name of the column when the change renames it; `null`
 * when left out.
 * @returns The question.
 */
export function nulls(
  finding: number,
  table: TableName,
  column: string,
  nameInTarget: string | null = null
): NullQuestion {
  return { finding, table, column, counted: 'null', nameInTarget };
}

/**
 * A question about the rows whose value a narrower type does not fit, for the finding at a place
 * (as of 2026-12-20).
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param column - The column, by the name the target has.
 * @param narrowing - What the pair of types narrows to.
 * @param nameInTarget - The target's full name of the column when the change renames it; `null`
 * when left out.
 * @param checkedAgain - What PostgreSQL tries again over the converted values (as of 2026-12-20);
 * none when left out.
 * @param sequence - The range the column's sequence has to stay in, for an identity column (as of
 * 2026-12-20); `null` when left out: no sequence is read.
 * @returns The question.
 */
export function notFitting(
  finding: number,
  table: TableName,
  column: string,
  narrowing: Narrowing,
  nameInTarget: string | null = null,
  checkedAgain: CheckedAgain = { again: [], overflows: [] },
  sequence: SequenceRange | null = null
): NotFittingQuestion {
  return {
    finding,
    table,
    column,
    counted: 'not_fitting',
    narrowing,
    sequence,
    checkedAgain,
    nameInTarget
  };
}

/**
 * An operator class or a collation named as a snapshot's identities name one, in a schema
 * (`pg_catalog` when left out) or of an extension.
 *
 * @param kind - `operator-class` (a btree one) or `collation`.
 * @param name - Its name.
 * @param owner - Its schema, or the extension it belongs to; `pg_catalog` when left out.
 * @returns The identity.
 */
export function namedKeyPart(
  kind: 'operator-class' | 'collation',
  name: string,
  owner: { schema: string } | { extension: string } = { schema: 'pg_catalog' }
): NamedIdentity {
  return {
    kind,
    owner,
    name,
    arguments: null,
    accessMethod: kind === 'operator-class' ? 'btree' : null
  };
}

/**
 * A key column of a question about duplicates: by default of `text_ops` and the default collation,
 * both of `pg_catalog`.
 *
 * @param column - The column by the name the target has.
 * @param parts - The class or the collation to give instead (`null` for a type with none).
 * @returns The key column.
 */
export function keyColumn(column: string, parts: Partial<KeyColumn> = {}): KeyColumn {
  return {
    source: { kind: 'column', column },
    operatorClass: namedKeyPart('operator-class', 'text_ops'),
    collation: namedKeyPart('collation', 'default'),
    ...parts
  };
}

/**
 * A key place of a question about duplicates that is an expression, as the replay printed it: by
 * default of `text_ops` and the default collation, both of `pg_catalog`.
 *
 * @param expression - The expression's print (`lower(email)`).
 * @param parts - The class or the collation to give instead (`null` for a type with none).
 * @returns The key place.
 */
export function keyExpression(expression: string, parts: Partial<KeyColumn> = {}): KeyColumn {
  return {
    source: { kind: 'expression', expression },
    operatorClass: namedKeyPart('operator-class', 'text_ops'),
    collation: namedKeyPart('collation', 'default'),
    ...parts
  };
}

/**
 * A question about the duplicates of a key, for the finding at a place, asked of the target.
 *
 * @param finding - The finding's place among the findings.
 * @param table - The key's table, by the names the target has.
 * @param columns - The key's columns, by the names the target has, each of `text_ops` and the
 * default collation, or as given.
 * @param parts - The other fields to give instead: the key's name (`<table>_key` by default),
 * `nullsNotDistinct` (false), `nameInTarget` (null), `predicate` (null), `references` (none),
 * `reads` (none) or `unasked` (null).
 * @returns The question.
 */
export function duplicates(
  finding: number,
  table: TableName,
  columns: readonly (string | KeyColumn)[],
  parts: Partial<DuplicateQuestion> = {}
): DuplicateQuestion {
  return {
    finding,
    table,
    counted: 'duplicate',
    key: `${table.name}_key`,
    columns: columns.map((column) => (typeof column === 'string' ? keyColumn(column) : column)),
    nullsNotDistinct: false,
    nameInTarget: null,
    predicate: null,
    references: [],
    reads: [],
    unasked: null,
    ...parts
  };
}

/**
 * A question about duplicates as the target groups its key: each column cast to `text` under
 * `pg_catalog."default"`, or as given.
 *
 * @param question - The question about duplicates.
 * @param grouped - How each key column is grouped; by default as above, for each of the key's
 * columns.
 * @param ownRowsOnly - Whether the key covers the table's own rows only (a plain table); `false`
 * (through the table) when left out.
 * @returns The question, ready to be counted.
 */
export function groupedAs(
  question: DuplicateQuestion,
  grouped: GroupedKey[] = question.columns.map(({ source }) => ({
    source,
    inputType: 'text',
    collation: 'pg_catalog."default"'
  })),
  ownRowsOnly = false
): GroupedQuestion {
  return { ...question, grouped, ownRowsOnly };
}

/**
 * A question about every row of a table, for the finding at a place.
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param nameInTarget - The target's full name of the table when the change renames it; `null`
 * when left out.
 * @returns The question.
 */
export function everyRow(
  finding: number,
  table: TableName,
  nameInTarget: string | null = null
): AllQuestion {
  return { finding, table, column: null, counted: 'all', dropped: false, nameInTarget };
}

/**
 * A question about the rows that hold a value in a column the change drops, for the finding at a
 * place (as of 2026-12-12).
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param column - The column, by the name the target has.
 * @param detached - The partitions the change detaches first, by the names the target has.
 * @returns The question, named in the target as the finding names it.
 */
export function lostValues(
  finding: number,
  table: TableName,
  column: string,
  detached: TableName[]
): ValueQuestion {
  return { finding, table, column, counted: 'value', nameInTarget: null, detached };
}

/**
 * A question about every row of a table the change drops, for the finding at a place (as of
 * 2026-12-12).
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table, by the names the target has.
 * @param detached - The partitions the change detaches first, by the names the target has.
 * @returns The question, named in the target as the finding names it.
 */
export function lostTable(
  finding: number,
  table: TableName,
  detached: TableName[]
): DroppedTableQuestion {
  return {
    finding,
    table,
    column: null,
    counted: 'all',
    dropped: true,
    nameInTarget: null,
    detached
  };
}

/**
 * A question about an enum label the change removes, for the finding at a place (as of 2026-12-18),
 * with the columns the migration converts, all of `public`.
 *
 * @param finding - The finding's place among the findings.
 * @param type - The enum type's name in `public`, by the name the target has.
 * @param label - The label the change removes.
 * @param converted - The columns the migration converts, each a table and a column of `public`.
 * @param parts - The fields to give another value (`nameInTarget`, `nested`, or `converted` of
 * other schemas).
 * @returns The question, named in the target as the finding names it.
 */
export function labelled(
  finding: number,
  type: string,
  label: string,
  converted: readonly (readonly [table: string, column: string])[],
  parts: Partial<LabelQuestion> = {}
): LabelQuestion {
  return {
    finding,
    counted: 'label',
    enumType: tableOf(type),
    label,
    nameInTarget: null,
    converted: converted.map(([table, column]) => ({ namespace: 'public', table, column })),
    nested: [],
    ...parts
  };
}

/**
 * A question about what a drop loses, made ready by how the catalog says its table is read (as of
 * 2026-12-12).
 *
 * @param question - The question about a dropped column or table.
 * @param reading - How the table is read.
 * @returns The question, ready to be counted.
 */
export function readAs(question: DropQuestion, reading: DropReading): ReadyDropQuestion {
  return { ...question, reading };
}

/**
 * A question about a check the change adds, for the finding at a place (as of 2026-12-12).
 *
 * @param finding - The finding's place among the findings.
 * @param table - The table the check is on, by the names the target has.
 * @param expression - The check's print (`price > 0::numeric`).
 * @param parts - The other fields to give instead: the constraint's name (`<table>_check` by
 * default), `references` (none), `reads` (none), `noInherit` (false), `alias` (the table's name),
 * `nameInTarget` (null) or `unasked` (null).
 * @returns The question.
 */
export function checking(
  finding: number,
  table: TableName,
  expression: string,
  parts: Partial<CheckQuestion> = {}
): CheckQuestion {
  return {
    finding,
    table,
    counted: 'failing_check',
    constraint: `${table.name}_check`,
    expression,
    references: [],
    reads: [],
    noInherit: false,
    alias: table.name,
    nameInTarget: null,
    unasked: null,
    ...parts
  };
}

/**
 * A question about a check, made ready by how the catalog says its table is read (as of
 * 2026-12-12).
 *
 * @param question - The question about a check.
 * @param reading - How the table is read; through it when left out.
 * @returns The question, ready to be counted.
 */
export function checkedAs(
  question: CheckQuestion,
  reading: CheckReading = 'through'
): ReadyCheckQuestion {
  return { ...question, reading };
}

/**
 * What a foreign key compares in one key column (as of 2026-12-12): by default the referenced
 * column against the referencing one by `pg_catalog.=`, both as bigint.
 *
 * @param column - The referenced column, by the name the target has.
 * @param parts - The other fields to give instead: `operator`, `referencedType`,
 * `referencingType`.
 * @returns The equality.
 */
export function equalityOf(
  column: string,
  parts: Partial<ForeignKeyEquality> = {}
): ForeignKeyEquality {
  return {
    column,
    operator: { schema: 'pg_catalog', name: '=' },
    referencedType: 'bigint',
    referencingType: 'bigint',
    ...parts
  };
}

/**
 * A question about a foreign key the change adds, for the finding at a place (as of 2026-12-12),
 * pointing at a table the target has, whose key column is `id` (`id2`, `id3` for the next ones of a
 * composite key) compared as bigint by `pg_catalog.=`.
 *
 * @param finding - The finding's place among the findings.
 * @param table - The key's table, by the names the target has.
 * @param columns - The key's columns, by the names the target has.
 * @param referenced - The table the key points at, by the names the target has.
 * @param parts - The other fields to give instead: the constraint's name (`<table>_fkey` by
 * default), `match` (`simple`), `references` (none), `referenced` (the table, as above),
 * `nameInTarget` (null) or `unasked` (null).
 * @returns The question.
 */
export function pointing(
  finding: number,
  table: TableName,
  columns: readonly string[],
  referenced: TableName,
  parts: Partial<ForeignKeyQuestion> = {}
): ForeignKeyQuestion {
  return {
    finding,
    table,
    counted: 'orphan',
    constraint: `${table.name}_fkey`,
    columns: [...columns],
    match: 'simple',
    referenced: {
      added: false,
      table: referenced,
      compared: true,
      equalities: columns.map((_, at) => equalityOf(at === 0 ? 'id' : `id${at + 1}`))
    },
    references: [],
    nameInTarget: null,
    unasked: null,
    ...parts
  };
}

/**
 * A question about a foreign key, made ready by how the catalog says its tables are read (as of
 * 2026-12-12).
 *
 * @param question - The question about a foreign key.
 * @param parts - The fields to give instead: `referencingOnly` and `referencedOnly` (both true:
 * plain tables) and `collations` (none for each column).
 * @returns The question, ready to be counted.
 */
export function pointedAs(
  question: ForeignKeyQuestion,
  parts: Partial<ReadyForeignKeyQuestion> = {}
): ReadyForeignKeyQuestion {
  return {
    ...question,
    referencingOnly: true,
    referencedOnly: true,
    collations: question.columns.map(() => null),
    ...parts
  };
}
