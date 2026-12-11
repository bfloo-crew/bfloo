// A column as `CREATE TABLE` and `ADD COLUMN` write it: its name, type, collation, identity or
// default or generated expression, and NOT NULL, from what a snapshot knows of it

import type { TableName } from '../diff/types.ts';
import { literal, qualified, quoteIdent } from '../lib/sql-names.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';

// The pseudo-types PostgreSQL makes a sequence-backed column from, by the type it ends up with
const SERIAL_TYPES = new Map([
  ['smallint', 'smallserial'],
  ['integer', 'serial'],
  ['bigint', 'bigserial']
]);

// Whether a default draws from a sequence, which the snapshot does not hold
const SEQUENCE_DEFAULT = /\bnextval\(/;

/**
 * Tells whether a column's default draws from a sequence, which the snapshot does not hold.
 *
 * @param column - The column.
 * @returns Whether its default calls `nextval`.
 */
export function drawsFromSequence(column: SnapshotColumn): boolean {
  return column.default !== null && SEQUENCE_DEFAULT.test(column.default);
}

/** A column's definition, and whether its NOT NULL has to be added NOT VALID after it. */
export interface ColumnDefinition {
  /** The definition as it follows `CREATE TABLE t (` or `ADD COLUMN`. */
  sql: string;
  /**
   * Whether the column's NOT NULL is NOT VALID (PostgreSQL 18): no definition can say it, so it is
   * added after the column, as `ADD NOT NULL col NOT VALID`.
   */
  notValid: boolean;
}

// The pseudo-type a column's default makes it, when the column is what `serial` makes: an integer
// NOT NULL with the default `nextval` of the sequence `serial` names (`<table>_<column>_seq` in the
// table's schema); `null` for any other column
function serialOf(table: TableName, column: SnapshotColumn): string | null {
  const word = SERIAL_TYPES.get(column.type);
  if (word === undefined || !column.notNull || column.identity !== null) return null;
  if (column.generated !== null || column.collation !== null) return null;
  const sequence = qualified({
    namespace: table.namespace,
    name: `${table.name}_${column.name}_seq`
  });
  return column.default === `nextval(${literal(sequence)}::regclass)` ? word : null;
}

/**
 * Writes a column as the statement that makes a table or adds a column takes it: name, type,
 * collation, identity, default, generated expression and NOT NULL, in that order. A column that
 * `serial` would make is written as `serial`, `bigserial` or `smallserial`, which makes its
 * sequence; any other default that draws from a sequence cannot be written, as the snapshot does
 * not hold the sequence.
 *
 * @param table - The table the column is in, by its later name.
 * @param column - The column as the later snapshot has it.
 * @returns The definition; or `{ problem }`, why the column cannot be written.
 */
export function columnDefinition(
  table: TableName,
  column: SnapshotColumn
): ColumnDefinition | { problem: string } {
  // 1. A column `serial` makes, written as it, which implies its default and NOT NULL
  const serial = serialOf(table, column);
  if (serial !== null) return { sql: `${quoteIdent(column.name)} ${serial}`, notValid: false };

  // 2. A default drawn from a sequence the snapshot does not hold cannot be written
  if (drawsFromSequence(column)) {
    return {
      problem: `the column ${column.name} draws its default from a sequence the schema compared does not hold`
    };
  }

  // 3. The words, in the order PostgreSQL's own dump writes them
  const words = [quoteIdent(column.name), column.type];
  if (column.collation !== null) words.push(`COLLATE ${column.collation}`);
  if (column.identity !== null) {
    words.push(`GENERATED ${column.identity === 'always' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY`);
  }
  if (column.default !== null) words.push(`DEFAULT ${column.default}`);
  if (column.generated !== null) {
    const kind = column.generatedKind === 'virtual' ? 'VIRTUAL' : 'STORED';
    words.push(`GENERATED ALWAYS AS (${column.generated}) ${kind}`);
  }

  // 4. NOT NULL, which an identity column has already; one NOT VALID is added after the column
  const notValid = column.notNull && !column.notNullValidated;
  if (column.notNull && !notValid && column.identity === null) words.push('NOT NULL');
  return { sql: words.join(' '), notValid };
}
