// Names and text as PostgreSQL's SQL takes them: an identifier in double quotes where `quote_ident`
// quotes it, a table or a type with its schema, and a string as a literal

import { QUOTED_KEYWORDS } from './sql-keywords.ts';

// An identifier PostgreSQL writes without quotes: a lower-case letter or an underscore, then
// lower-case letters, digits and underscores
const PLAIN_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/**
 * Writes a name as an identifier the way PostgreSQL's `quote_ident` does: as it is when it is
 * lower-case letters, digits and underscores, does not start with a digit and is no keyword that
 * needs quotes; else in double quotes, each double quote inside doubled.
 *
 * @param name - A schema, table, column, constraint, index or type name.
 * @returns The identifier, ready to put in a statement.
 */
export function quoteIdent(name: string): string {
  if (PLAIN_IDENTIFIER.test(name) && !QUOTED_KEYWORDS.has(name)) return name;
  return `"${name.replaceAll('"', '""')}"`;
}

/**
 * Writes a table or a type with its schema, each part as `quoteIdent` writes it.
 *
 * @param name - The object, by its schema and its name.
 * @param name.namespace - The schema's name.
 * @param name.name - The object's name.
 * @returns `schema.name`, quoted where a part needs it.
 */
export function qualified(name: { namespace: string; name: string }): string {
  return `${quoteIdent(name.namespace)}.${quoteIdent(name.name)}`;
}

/**
 * Writes text as a string literal: in single quotes, each single quote inside doubled.
 *
 * @param text - Any text, such as an enum label.
 * @returns The literal, ready to put in a statement.
 */
export function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}
