// A definition PostgreSQL printed on several lines, put on one: the blank space between its words
// made one space, and what a string or a quoted name holds left as it is

// The characters that are blank space in SQL: a space, a tab, the line breaks, the form feed and
// the vertical tab
const BLANK = /[ \t\r\n\f\v]/;

// A character a word of SQL is made of, which an `E` that ends a word is not an escape string's
// prefix after
const WORD_CHARACTER = /[A-Za-z0-9_$]/;

// Whether the single quote at `at` opens an escape string (`E'...'`): the quote follows an `E` that
// starts a word, and inside an escape string a backslash escapes the character after it
function opensEscapeString(sql: string, at: number): boolean {
  if (sql[at] !== "'" || (sql[at - 1] !== 'E' && sql[at - 1] !== 'e')) return false;
  const before = sql[at - 2];
  return before === undefined || !WORD_CHARACTER.test(before);
}

// Where the quoted text that opens at `start` ends: the index after its closing quote, a doubled
// quote inside it being part of it, and in an escape string a backslash and the character after it
// too. A quote never closed runs to the end of the text
function quotedEnd(sql: string, start: number, escapes: boolean): number {
  const quote = sql[start];
  let at = start + 1;
  while (at < sql.length) {
    if (escapes && sql[at] === '\\') {
      // A backslash and the character it escapes, which may be a quote; none is left after a
      // backslash that ends the text
      at = Math.min(at + 2, sql.length);
    } else if (sql[at] === quote && sql[at + 1] === quote) {
      // A doubled quote is one quote of the text, not its end
      at += 2;
    } else if (sql[at] === quote) {
      // The closing quote
      return at + 1;
    } else {
      // Any other character of the text
      at += 1;
    }
  }
  return sql.length;
}

/**
 * Puts a definition PostgreSQL printed on several lines on one, to show it in a row of a tree. A
 * generated column's `CASE`, as `pg_get_expr` prints it, runs over lines that the terminal would
 * otherwise have to show as `\u000a`.
 *
 * **Rules:**
 * - Each run of blank space (spaces, tabs, line breaks, form feeds and vertical tabs) outside a
 *   quoted string or a quoted name becomes one space, and the blank space at either end of the
 *   text is dropped.
 * - Inside a string (`'...'`, a doubled `''` being part of it, and an escape string `E'...'`, where
 *   a backslash escapes the character after it) and inside a quoted name (`"..."`, a doubled `""`
 *   likewise) nothing changes: a line break in a string is part of its value. PostgreSQL's
 *   printers never write an escape string in an expression; it is read for any text given.
 * - A quote that is never closed keeps everything after it as it is.
 * - A dollar sign is a character like any other: PostgreSQL's printer never writes a dollar-quoted
 *   string in an expression.
 * - Other control characters stay, for the terminal's own escaping (`printable`).
 *
 * @param sql - A definition as PostgreSQL prints it, such as a default, a generation expression, a
 * constraint's or an index's; or a whole statement that holds some.
 * @param quoted - Writes a string or a quoted name, given with its quotes and whether it is the
 * part of an escape string after its `E`; left out: it stays as it is.
 * @returns The definition on one line.
 */
export function sqlOnOneLine(
  sql: string,
  quoted: (text: string, escapes: boolean) => string = (text) => text
): string {
  let out = '';
  // Whether blank space was met since the last character that is none, written as one space before
  // the next one
  let blank = false;
  let at = 0;
  while (at < sql.length) {
    const char = sql.charAt(at);
    // 1. Blank space, held back until a character that is none follows it: then it is one space,
    // and none at the start of the text
    if (BLANK.test(char)) {
      blank = true;
      at += 1;
      continue;
    }
    if (blank && out !== '') out += ' ';
    blank = false;

    // 2. A string or a quoted name, whole to its closing quote
    if (char === "'" || char === '"') {
      const escapes = opensEscapeString(sql, at);
      const end = quotedEnd(sql, at, escapes);
      out += quoted(sql.slice(at, end), escapes);
      at = end;
      continue;
    }

    // 3. Any other character
    out += char;
    at += 1;
  }
  return out;
}
