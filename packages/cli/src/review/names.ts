// Tables and columns as the comment names them: without `public.`, with any other schema, each in
// one code span

import type { TableName } from '../diff/types.ts';
import { inlineCode } from './inline-code.ts';

// The schema `public.` is left off a name: a team writes `users`, not `public.users`
const DEFAULT_NAMESPACE = 'public';

// A schema, table or column name as a person writes it in SQL where it holds a dot: in double
// quotes, inner quotes doubled, so `"audit.events"` is told from `audit.events`. Any other name is
// left as it is.
function identifierText(part: string): string {
  return part.includes('.') ? `"${part.replaceAll('"', '""')}"` : part;
}

/**
 * Writes a table as a person writes it: `users`, or `audit.events` in another schema. A schema or
 * table name that holds a dot is in double quotes, so `public."audit.events"` and `audit.events`
 * are told apart.
 *
 * @param table - The table.
 * @returns The plain text, not yet in a code span.
 */
export function tableText(table: TableName): string {
  const name = identifierText(table.name);
  return table.namespace === DEFAULT_NAMESPACE
    ? name
    : `${identifierText(table.namespace)}.${name}`;
}

/**
 * Puts a table in a code span.
 *
 * @param table - The table.
 * @returns The span, such as `` `users` `` or `` `audit.events` ``.
 */
export function tableCode(table: TableName): string {
  return inlineCode(tableText(table));
}

/**
 * Puts a column with its table in one code span. A column name that holds a dot is in double
 * quotes, as a table's is.
 *
 * @param table - The column's table.
 * @param column - The column's name.
 * @returns The span, such as `` `users.email` `` or `` `audit.events.id` ``.
 */
export function columnCode(table: TableName, column: string): string {
  return inlineCode(`${tableText(table)}.${identifierText(column)}`);
}
