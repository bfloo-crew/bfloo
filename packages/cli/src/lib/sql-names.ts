// Names and text as PostgreSQL's SQL takes them: an identifier in double quotes where `quote_ident`
// quotes it, a table or a type with its schema, and a string as a literal (a plain one, or an escape
// string that reads the same on every server)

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

/**
 * Writes a value in a statement meant for a person to run as a string literal that reads the same
 * whatever the server's `standard_conforming_strings`: a plain literal ({@link literal}) for text
 * with no backslash, which both settings read alike, and an escape string
 * ({@link escapedLiteral}) for text with one, so a backslash and a quote next to it never end the
 * literal early (as of 2026-12-24).
 *
 * @param text - Any text, such as an enum label or a storage option's value.
 * @returns The literal, ready to put in a statement.
 */
export function portableLiteral(text: string): string {
  return text.includes('\\') ? escapedLiteral(text) : literal(text);
}

/**
 * Writes a name as a string literal the server reads the same whatever its
 * `standard_conforming_strings`: an escape string (`E'…'`), each backslash and each single quote
 * inside doubled. A plain literal would read a backslash in a name as an escape where that setting
 * is off (as of 2026-12-10).
 *
 * @param text - The name.
 * @returns The literal.
 */
export function escapedLiteral(text: string): string {
  return `E'${text.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;
}
