// Whether a text that PostgreSQL printed (a check's expression, a unique key's expression or its
// condition) may be sent to the target as part of a count's statement (as of 2026-12-24). The text
// came from the throwaway database the migrations ran on, and is compared only through the stored
// tree beside it, never as text, so it is read here as PostgreSQL's scanner would read it and let
// through only when it is one expression of the kind PostgreSQL prints: no second statement, no
// comment, no query, no parameter, and no function, operator, type or collation of a schema that
// the stored tree does not refer to. Pure

import type { PrintedCatalog, PrintedReference } from '../snapshot/types.ts';

// One piece of a printed text, as PostgreSQL's scanner cuts it: an unquoted word folded to lower
// case, a quoted name as it is written between the quotes, a string or a number (whose content
// nothing here reads), or a symbol (a bracket, a comma, a dot, `::` or a run of operator
// characters)
type Token =
  | { kind: 'word'; text: string }
  | { kind: 'quoted'; text: string }
  | { kind: 'string' }
  | { kind: 'number' }
  | { kind: 'symbol'; text: string };

// What the stored tree refers to, by what it is: the name of each, its schema and its own, in one
// text (`nameKey`)
type Known = Record<PrintedCatalog, Set<string>>;

// The characters PostgreSQL's scanner reads as space on every major. Any other character that some
// language or program shows as space is a letter of a name to PostgreSQL
const SPACE = ' \t\n\r\f';

// The characters an operator is written with, which the scanner reads as one run
const OPERATOR_CHARACTERS = '+-*/<>=~!@#%^&|?';

// A number as the scanner reads it: digits with a fraction and an exponent, or a fraction alone
const NUMBER = /(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?/y;

// An unquoted word, of ASCII alone: PostgreSQL prints a name that holds any other character, or a
// `$`, between quotes, and the text is refused where one stands outside them
const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;

// What a word is that may stand right before `(` without being a function's name: the words of
// SQL's own syntax, the constructors of JSON and XML among them, which PostgreSQL's grammar always
// reads as that syntax, a function of the catalog's own or a node of its own (`COALESCE(a, b)`,
// `EXTRACT(epoch FROM t)`, `x IN (1, 2)`). A word outside it is a function called by name
const SYNTAX_BEFORE_PARENTHESIS = new Set(
  `all and any asymmetric at between both case coalesce collation content current_time
  current_timestamp default distinct document else escape extract for from greatest ilike in is json
  json_array json_exists json_object json_query json_scalar json_serialize json_value least leading
  like localtime localtimestamp normalize not nullif or overlaps overlay passing placing position
  row similar some substring symmetric then to trailing trim variadic when xmlattributes xmlconcat
  xmlelement xmlexists xmlforest xmlparse xmlpi xmlroot xmlserialize zone`.split(/\s+/)
);

// The words that go on a type's name (`character varying`, `double precision`, `timestamp(3) with
// time zone`, `interval day to second(3)`), so that what follows them in parentheses is read as the
// type's modifier and no function's call
const TYPE_WORDS = new Set(
  `day hour minute month precision second time to varying with without year zone`.split(/\s+/)
);

// The words a type's name comes after in a printed text, beside `::`: the type a function of JSON
// returns, and the one XML is written as. A label after `AS` (`XMLFOREST(s AS a)`) is read as a
// type without a schema, which any is let through as
const WORDS_BEFORE_TYPE = new Set(['as', 'returning']);

// The words a printed text never holds outside quotes: each begins a query, which a text read as
// an expression has no place for
const QUERY_WORDS = new Set(['select', 'table', 'values']);

// Whether a token is a word that begins a query, in any case
function beginsQuery(token: Token): boolean {
  return token.kind === 'word' && QUERY_WORDS.has(token.text);
}

// Whether a token is the symbol given
function isSymbol(token: Token | undefined, text: string): boolean {
  return token?.kind === 'symbol' && token.text === text;
}

// Where the quote that ends a string or a quoted name is, from the character after the one that
// opens it: the index after the closing quote, or -1 for a quote left open. A doubled quote is one
// quote of the content; where `escapes` is true (an escape string, `E'...'`), a backslash makes
// the next character content too
function endOfQuoted(text: string, from: number, quote: string, escapes: boolean): number {
  let at = from;
  while (at < text.length) {
    const char = text[at];
    if (escapes && char === '\\') {
      at += 2;
    } else if (char !== quote) {
      at += 1;
    } else if (text[at + 1] === quote) {
      at += 2;
    } else {
      return at + 1;
    }
  }
  return -1;
}

// A quoted name's content: what is between its quotes, a doubled quote as one
function unquoted(written: string): string {
  return written.slice(1, -1).replaceAll('""', '"');
}

// Cuts a text into tokens as PostgreSQL's scanner would, or returns undefined when it holds
// something a printed expression never does: a `;`, a comment (`--`, `/*`), a `$` outside quotes
// (a dollar quote or a parameter), a quote left open, a string or a name with Unicode escapes
// (`U&'...'`), or a character no expression has outside quotes, which any beyond ASCII is
function tokensOf(text: string): Token[] | undefined {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);

    // 1. Space, which separates tokens and is nothing else
    if (SPACE.includes(char)) {
      at += 1;
      continue;
    }

    // 2. A string, and a quoted name: up to its closing quote, or the text is refused
    if (char === "'" || char === '"') {
      const end = endOfQuoted(text, at + 1, char, false);
      if (end === -1) return undefined;
      tokens.push(
        char === "'" ? { kind: 'string' } : { kind: 'quoted', text: unquoted(text.slice(at, end)) }
      );
      at = end;
      continue;
    }

    // 3. A number, and a word; the word `e` right before a quote begins an escape string, which
    // reads a backslash as an escape, and `u&` right before one begins a text whose escapes are
    // read later, so what it says is not what is written
    NUMBER.lastIndex = at;
    if (NUMBER.test(text)) {
      tokens.push({ kind: 'number' });
      at = NUMBER.lastIndex;
      continue;
    }
    WORD.lastIndex = at;
    if (WORD.test(text)) {
      const word = text.slice(at, WORD.lastIndex).toLowerCase();
      at = WORD.lastIndex;
      if (word === 'u' && /^&['"]/.test(text.slice(at, at + 2))) return undefined;
      if (word === 'e' && text[at] === "'") {
        const end = endOfQuoted(text, at + 1, "'", true);
        if (end === -1) return undefined;
        tokens.push({ kind: 'string' });
        at = end;
      } else {
        tokens.push({ kind: 'word', text: word });
      }
      continue;
    }

    // 4. The cast, then the brackets, the comma, the dot and the colon
    if (text.startsWith('::', at)) {
      tokens.push({ kind: 'symbol', text: '::' });
      at += 2;
      continue;
    }
    if ('()[],.:'.includes(char)) {
      tokens.push({ kind: 'symbol', text: char });
      at += 1;
      continue;
    }

    // 5. A run of operator characters, which holds no comment; any other character is refused
    if (!OPERATOR_CHARACTERS.includes(char)) return undefined;
    let end = at;
    while (end < text.length && OPERATOR_CHARACTERS.includes(text.charAt(end))) end += 1;
    const run = text.slice(at, end);
    if (run.includes('--') || run.includes('/*')) return undefined;
    tokens.push({ kind: 'symbol', text: run });
    at = end;
  }
  return tokens;
}

// Whether two strings stand side by side, which PostgreSQL reads as one string when a line ends
// between them, with the escapes of the first; it never prints two
function stringsTouch(tokens: readonly Token[]): boolean {
  return tokens.some(({ kind }, at) => kind === 'string' && tokens[at + 1]?.kind === 'string');
}

// Whether the brackets balance: every one closes the kind it opened, none closes more than were
// opened, and none is left open
function balanced(tokens: readonly Token[]): boolean {
  const open: string[] = [];
  const partner: Record<string, string> = { ')': '(', ']': '[' };
  for (const token of tokens) {
    if (token.kind !== 'symbol') continue;
    if (token.text === '(' || token.text === '[') {
      open.push(token.text);
    } else if (token.text === ')' || token.text === ']') {
      if (open.pop() !== partner[token.text]) return false;
    }
  }
  return open.length === 0;
}

// Whether a token is a name part: a word or a quoted name
function isName(token: Token | undefined): token is Token & { kind: 'word' | 'quoted' } {
  return token?.kind === 'word' || token?.kind === 'quoted';
}

// Reads the name that starts at a token: its parts, dotted (`public.normalize`), and the index
// after it. A dot that no name follows (`public.` before an operator, `w.` before `*`) is left for
// the caller
function nameAt(tokens: readonly Token[], from: number): { parts: string[]; next: number } {
  const parts: string[] = [];
  let at = from;
  for (;;) {
    const token = tokens[at];
    if (!isName(token)) return { parts, next: at };
    parts.push(token.text);
    if (isSymbol(tokens[at + 1], '.') && isName(tokens[at + 2])) {
      at += 2;
    } else {
      return { parts, next: at + 1 };
    }
  }
}

// A name's parts as one text, which no other parts give
function nameKey(parts: readonly string[]): string {
  return JSON.stringify(parts);
}

// Everything the stored tree refers to, by what it is and its name. A type is also known by the
// name its signature is written with: an array's is its element's (`public.mood[]` for the type
// `_mood`), which is how a text names it
function knownOf(references: readonly PrintedReference[]): Known {
  const known: Known = {
    function: new Set(),
    operator: new Set(),
    type: new Set(),
    collation: new Set()
  };
  for (const { catalog, schema, name, signature } of references) {
    known[catalog].add(nameKey([schema, name]));
    if (catalog === 'type') {
      known.type.add(nameKey(nameAt(tokensOf(signature) ?? [], 0).parts));
    }
  }
  return known;
}

// Whether a type or a collation written by these parts may stand: one without a schema, which the
// read finds in `pg_catalog`, or one the stored tree refers to
function mayStand(parts: readonly string[], known: ReadonlySet<string>): boolean {
  return parts.length === 1 || (parts.length === 2 && known.has(nameKey(parts)));
}

// Reads a type's modifier that stands at a token, a list of numbers and plain words (`(3)`,
// `(5,-2)`, `(Point,4326)`): the index after it, or undefined when what stands there is none
function modifierAt(tokens: readonly Token[], from: number): number | undefined {
  if (!isSymbol(tokens[from], '(')) return undefined;
  let at = from + 1;
  for (;;) {
    if (isSymbol(tokens[at], '-')) at += 1;
    const value = tokens[at];
    if (value?.kind !== 'number' && value?.kind !== 'word') return undefined;
    if (isSymbol(tokens[at + 1], ')')) return at + 2;
    if (!isSymbol(tokens[at + 1], ',')) return undefined;
    at += 2;
  }
}

// Reads a type: its name, which must be one that may stand, the words that go on it, and a modifier
// after any of them. Returns the index after the type, or undefined when what stands there is no
// type or one the stored tree does not refer to
function typeAt(
  tokens: readonly Token[],
  from: number,
  types: ReadonlySet<string>
): number | undefined {
  // 1. The name
  const { parts, next } = nameAt(tokens, from);
  if (!mayStand(parts, types)) return undefined;

  // 2. The words and the modifiers after it. A `(` that opens no modifier is none of PostgreSQL's
  let at = next;
  for (;;) {
    const token = tokens[at];
    const modified = modifierAt(tokens, at);
    if (modified !== undefined) {
      at = modified;
    } else if (token?.kind === 'word' && TYPE_WORDS.has(token.text)) {
      at += 1;
    } else {
      return isSymbol(token, '(') ? undefined : at;
    }
  }
}

// Reads what follows the word `OPERATOR`: the operator with its schema in parentheses, as
// PostgreSQL prints one (`OPERATOR(public.###)`). Returns the index after it, or undefined when it
// is written in another way or the stored tree does not refer to it
function operatorAt(
  tokens: readonly Token[],
  from: number,
  operators: ReadonlySet<string>
): number | undefined {
  const [opening, schema, dot, operator, closing] = tokens.slice(from, from + 5);
  if (!isSymbol(opening, '(') || !isSymbol(dot, '.') || !isSymbol(closing, ')')) return undefined;
  if (!isName(schema) || operator?.kind !== 'symbol') return undefined;
  return operators.has(nameKey([schema.text, operator.text])) ? from + 5 : undefined;
}

// Reads a name that is no type, operator or collation: a column, which PostgreSQL prints without
// its table, a word of SQL's syntax, or a function before `(`. Returns the index after it, or
// undefined for a function the stored tree does not refer to and for any other name with a schema
function nameOrCallAt(
  tokens: readonly Token[],
  from: number,
  functions: ReadonlySet<string>
): number | undefined {
  // 1. A name that calls nothing is one part
  const { parts, next } = nameAt(tokens, from);
  const [first, second, ...more] = parts;
  if (!isSymbol(tokens[next], '(')) return second === undefined ? next : undefined;

  // 2. SQL's own syntax before `(`
  if (first === undefined || more.length > 0) return undefined;
  const syntax = tokens[from]?.kind === 'word' && SYNTAX_BEFORE_PARENTHESIS.has(first);
  if (second === undefined && syntax) return next;

  // 3. A function: one written without a schema is one of `pg_catalog`, where the read finds it
  const called = second === undefined ? ['pg_catalog', first] : [first, second];
  return functions.has(nameKey(called)) ? next : undefined;
}

// Whether everything a text names may stand in it: each function, operator, type and collation is
// one the stored tree refers to or, but for a function, one of `pg_catalog` written without a schema
function namesOnlyKnown(tokens: readonly Token[], known: Known): boolean {
  let at = 0;
  while (at < tokens.length) {
    const token = tokens[at];
    const word = token?.kind === 'word' ? token.text : '';

    // Each kind of name is read whole by the words or the symbol before it, and gives the index
    // after it; any other token names nothing
    let after: number | undefined = at + 1;
    if (isSymbol(token, '::') || WORDS_BEFORE_TYPE.has(word)) {
      after = typeAt(tokens, at + 1, known.type);
    } else if (word === 'operator' && isSymbol(tokens[at + 1], '(')) {
      // The word alone is a column by that name, which PostgreSQL prints without quotes
      after = operatorAt(tokens, at + 1, known.operator);
    } else if (word === 'collate') {
      const { parts, next } = nameAt(tokens, at + 1);
      after = mayStand(parts, known.collation) ? next : undefined;
    } else if (isName(token)) {
      after = nameOrCallAt(tokens, at, known.function);
    }
    if (after === undefined) return false;
    at = after;
  }
  return true;
}

/**
 * Says whether a printed text may be sent to the target (as of 2026-12-24): one expression of the
 * kind PostgreSQL prints, which holds nothing that ends the expression or the statement around it,
 * and names nothing its stored tree does not. The text is read as PostgreSQL's scanner reads it
 * (quoted strings and names, escape strings, numbers, words, operators, brackets), and is let
 * through only when:
 *
 * - the brackets balance, none closing more than it opened;
 * - it holds no `;`, no comment (`--`, `/*`), no dollar quote or parameter (`$`), no character
 *   beyond ASCII and no space but the scanner's own outside quotes, no quote left open, no text
 *   with Unicode escapes (`U&'...'`) and no two strings side by side, none of which PostgreSQL
 *   prints;
 * - it holds no word `select`, `values` or `table` outside quotes, in any case, so no query;
 * - every function it calls, a name right before `(` that is no SQL syntax, is one the stored tree
 *   refers to (`references`): of the schema written, or of `pg_catalog` when none is;
 * - every operator (`OPERATOR(public.###)`), type (after `::`, `RETURNING` and `AS`) and collation
 *   written with a schema is one the stored tree refers to, and no other name has a schema. A type
 *   or a collation without one is PostgreSQL's own, as a read of the target finds it in
 *   `pg_catalog`.
 *
 * A `;`, a comment mark or a word of a query inside a string or a quoted name is part of it and
 * lets the text through. A text refused is not counted, as one whose stored tree cannot be read is.
 *
 * @param text - The text as PostgreSQL printed it.
 * @param references - What the printed text refers to, as its stored tree does.
 * @returns Whether the text may be sent.
 */
export function mayBeSent(text: string, references: readonly PrintedReference[]): boolean {
  const tokens = tokensOf(text);
  if (tokens === undefined || stringsTouch(tokens) || !balanced(tokens)) return false;
  return !tokens.some(beginsQuery) && namesOnlyKnown(tokens, knownOf(references));
}
