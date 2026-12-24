// The Equivalent SQL of the pull request comment (as of 2026-11-30): the script of every change, in
// an order that runs, as one `sql` block in a closed dropdown, each statement under a comment that
// names the item it belongs to (`-- Danger 1`), so a reader can match a statement to the item above

import { sqlOnOneLine } from '../lib/sql-on-one-line.ts';
import { isSqlComment } from '../review/sql-script.ts';
import type { RecordChange, ScriptLine } from '../review/types.ts';
import { foldLines } from './comment-fold.ts';
import { changeKey, type CommentItems } from './comment-items.ts';
import { COMMENT_GROUPS, JOB_SUMMARY_WORDS, SQL_NOTE_LINES } from './constants.ts';
import { codeFence, isUnseen } from './markdown-words.ts';
import { wordFor } from './plural.ts';

/** One line of the script and the item it is listed under. */
export interface SqlStatement {
  /** The statement ending with `;`, or a `--` comment line the script holds. */
  sql: string;
  /** The item's label, as the comment numbers it: `Danger 1`, `Added 3`. */
  label: string;
}

// The label of each item's changes, by the change's key: the group's word and the item's number
// in its group, the numbers the groups draw. A change two items hold takes the first's label
function labelsOf(groups: readonly CommentItems[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const { group, items } of groups) {
    items.forEach((item, index) => {
      for (const change of item.changes) {
        const key = changeKey(change);
        if (!labels.has(key)) labels.set(key, `${COMMENT_GROUPS[group].singular} ${index + 1}`);
      }
    });
  }
  return labels;
}

/**
 * Pairs each line of the record's script with the item it is for: the item that holds the change
 * that wrote it. A line of a change no item shows has no place in the comment and is left out.
 *
 * @param script - The record's script, in the order it runs (`recordScript`).
 * @param changes - The record's changes, which the script's lines point into.
 * @param groups - The comment's groups, whose items hold the changes they stand for.
 * @returns The statements in the script's order.
 */
export function sqlStatements(
  script: readonly ScriptLine[],
  changes: readonly RecordChange[],
  groups: readonly CommentItems[]
): SqlStatement[] {
  // 1. Which item each change belongs to
  const labels = labelsOf(groups);

  // 2. Each line with its item's label, in the script's order
  return script.flatMap((line): SqlStatement[] => {
    const change = changes[line.change];
    const label = change === undefined ? undefined : labels.get(changeKey(change));
    return label === undefined ? [] : [{ sql: line.sql, label }];
  });
}

// The script's lines in units the cut keeps or drops whole: a comment line the
// Bfloo CLI wrote belongs to the statement that follows it, and stands alone only when no statement
// of its item follows it
function sqlUnits(statements: readonly SqlStatement[]): SqlStatement[][] {
  const units: SqlStatement[][] = [];
  let pending: SqlStatement[] = [];
  for (const statement of statements) {
    // 1. Comments waiting for a statement of another item stand alone
    if (pending.length > 0 && pending.at(0)?.label !== statement.label) {
      units.push(pending);
      pending = [];
    }

    // 2. A comment waits for its statement; a statement closes the unit it ends
    pending.push(statement);
    if (!isSqlComment(statement.sql)) {
      units.push(pending);
      pending = [];
    }
  }
  if (pending.length > 0) units.push(pending);
  return units;
}

/**
 * Counts the units of the script the cut keeps or drops whole: each statement with the comment
 * lines before it, and a comment line no statement of its item follows by itself.
 *
 * @param statements - The script's statements with their items (`sqlStatements`).
 * @returns How many units there are; the `shown` of `sqlFold` counts them.
 */
export function sqlUnitCount(statements: readonly SqlStatement[]): number {
  return sqlUnits(statements).length;
}

// A string or a quoted name of a statement, the characters the block can't show written by their
// codes in the way SQL reads back: a string as an escape string (`E'a\u200db'`), a name as
// `U&"a\200db"`. One that holds none is as it was
function seenQuoted(text: string, escapes: boolean): string {
  // 1. Every character of it can be shown
  if (![...text].some(isUnseen)) return text;

  // 2. How this kind of text names a character: four digits, or more above the first plane
  const isName = text.startsWith('"');
  const codeOf = (char: string): string => {
    const code = (char.codePointAt(0) ?? 0).toString(16);
    if (isName)
      return code.length > 4 ? `\\+${code.padStart(6, '0')}` : `\\${code.padStart(4, '0')}`;
    return code.length > 4 ? `\\U${code.padStart(8, '0')}` : `\\u${code.padStart(4, '0')}`;
  };

  // 3. Its characters, a backslash of an escape string with the one it escapes; any other backslash
  // is doubled, as it starts a code now
  const parts = text.match(escapes ? /\\[\s\S]|[\s\S]/gu : /[\s\S]/gu) ?? [];
  const written = parts.map((part) => {
    const last = [...part].at(-1) ?? '';
    if (isUnseen(last)) return codeOf(last);
    return part === '\\' ? '\\\\' : part;
  });

  // 4. The prefix that makes it one read with codes; an escape string has its own already
  const prefix = isName ? 'U&' : escapes ? '' : 'E';
  return `${prefix}${written.join('')}`;
}

/**
 * Draws the Equivalent SQL: a closed dropdown holding one `sql` block. Its first lines are a SQL
 * comment saying the Bfloo CLI wrote the script from the difference between the two schemas, in
 * an order that runs, and that it is not what the migrations ran. Then each statement, a
 * `-- <Group> N` line before the first of each run of statements of one item, a blank line before
 * each such line, the first included. A comment line the Bfloo CLI wrote (`-- PostgreSQL cannot
 * make the table x partitioned in place`) stays with the statement after it, so the cut never
 * shows one without the other. A script cut to its first units ends with `-- and 3 more
 * statements, in this run's job summary` (a code block holds no link), or, in the job summary's
 * own text, `-- and 3 more statements`; only statements are counted, never a comment line.
 *
 * A statement is on one line (`sqlOnOneLine`), and a character of a string or a name the block can't
 * show is written by its code as SQL reads it, so a copied statement makes what the change holds.
 *
 * @param statements - The script's statements with their items (`sqlStatements`).
 * @param shown - How many units to show (`sqlUnitCount`); the rest are counted.
 * @param inSummary - Whether the text is the job summary's, whose closing comment only counts;
 * left out: the comment's.
 * @returns The lines of the dropdown; none when there is no statement.
 */
export function sqlFold(
  statements: readonly SqlStatement[],
  shown: number,
  inSummary: boolean = false
): string[] {
  // 1. A comment with no statements has no dropdown
  if (statements.length === 0) return [];

  // 2. The units shown, a label before the first of each run of one item's
  const units = sqlUnits(statements);
  const count = Math.min(shown, units.length);
  const body: string[] = [];
  let label: string | undefined;
  for (const statement of units.slice(0, count).flat()) {
    if (statement.label !== label) {
      body.push('', `-- ${statement.label}`);
      label = statement.label;
    }
    // A comment line holds words, whose apostrophes open no string
    const { sql } = statement;
    body.push(isSqlComment(sql) ? sql : sqlOnOneLine(sql, seenQuoted));
  }

  // 3. What was cut, the statements counted
  const left = units
    .slice(count)
    .flat()
    .filter((statement) => !isSqlComment(statement.sql)).length;
  const where = inSummary ? '' : `, in ${JOB_SUMMARY_WORDS}`;
  const more = left === 0 ? [] : ['', `-- and ${left} more ${wordFor(left, 'statement')}${where}`];

  // 4. The dropdown around the block
  return foldLines('Equivalent SQL', [
    ...codeFence([...SQL_NOTE_LINES, ...body, ...more], 'sql'),
    ''
  ]);
}
