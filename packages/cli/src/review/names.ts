// Tables, columns and enum types as the comment names them: without `public.`, with any other
// schema, each in one code span

import type { EnumName, TableName } from '../diff/types.ts';
import { inlineCode } from './inline-code.ts';

// The schema `public.` is left off a name: a team writes `users`, not `public.users`
const DEFAULT_NAMESPACE = 'public';

/**
 * Writes a schema, table or column name as a person writes it in SQL where it holds a dot: in
 * double quotes, inner quotes doubled, so `"audit.events"` is told from `audit.events`. Any other
 * name is left as it is. The comment's items, which name a table without its schema (as of
 * 2026-11-30), write the table's own name with it.
 *
 * @param part - The name.
 * @returns The plain text, not yet in a code span.
 */
export function identifierText(part: string): string {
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
 * Puts an enum type in a code span, named as a table is (a type and a table share a schema's
 * names, and a type is written the same way in SQL).
 *
 * @param enumType - The enum type.
 * @returns The span, such as `` `status` `` or `` `billing.method` ``.
 */
export function enumCode(enumType: EnumName): string {
  return inlineCode(tableText(enumType));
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
