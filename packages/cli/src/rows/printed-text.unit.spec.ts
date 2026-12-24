// `mayBeSent` (as of 2026-12-24): the prints PostgreSQL makes of a check, a key's expression and a
// key's condition, which it lets through, and the texts it refuses: those that are no one
// expression (a second statement, a comment, a query, a parameter, a quote left open, brackets that
// do not balance), those written in a way PostgreSQL never prints, and those that name a function,
// an operator, a type or a collation the stored tree does not refer to. The prints a server makes
// are held by `printed-text.integration.spec.ts`

import { describe, expect, test } from 'bun:test';

import type { PrintedReference } from '../snapshot/types.ts';
import { mayBeSent } from './printed-text.ts';

// A function the stored tree refers to, by its schema and name
function called(schema: string, name: string): PrintedReference {
  const signature = `${schema}.${name}(text)`;
  return { catalog: 'function', schema, name, signature, candidates: [signature] };
}

// An operator the stored tree refers to, by its schema and name
function compared(schema: string, name: string): PrintedReference {
  const signature = `${schema}.${name}(integer,integer)`;
  return { catalog: 'operator', schema, name, signature, candidates: [signature] };
}

// A type the stored tree refers to, by its schema, its own name and its signature
function typed(schema: string, name: string, signature: string): PrintedReference {
  return { catalog: 'type', schema, name, signature, candidates: null };
}

// What the prints below name, as the stored trees of their checks and keys refer to it
const REFERENCES: PrintedReference[] = [
  called('pg_catalog', 'lower'),
  called('pg_catalog', 'length'),
  called('pg_catalog', 'left'),
  called('pg_catalog', 'date_trunc'),
  called('public', 'positive'),
  called('public', 'Mixed Name'),
  called('public', 'cast'),
  called('public', String.raw`\0065vil`),
  compared('public', '###'),
  compared('pg_catalog', '='),
  typed('public', 'mood', 'public.mood'),
  typed('public', '_level', 'public.level[]'),
  typed('public', 'Dom T', 'public."Dom T"'),
  typed('public', 'geometry', 'public.geometry'),
  {
    catalog: 'collation',
    schema: 'public',
    name: 'ci',
    signature: 'public.ci',
    candidates: null
  }
];

// Prints as PostgreSQL makes them, each of a kind a check or a key holds
const PRINTS = [
  'price > 0::numeric',
  'lower(email)',
  'length((name)::text) <= 40',
  '(code)::character varying(20)',
  '((code)::character varying(20))::text',
  '(amount)::numeric(10,2) > 0::numeric',
  '(amount)::numeric(5,-2) > 0::numeric',
  "(created_at)::timestamp(3) with time zone < date_trunc('day'::text, created_at)",
  '((a)::time without time zone)::time(3) with time zone',
  '(span)::interval day to second(3)',
  '(ratio)::double precision > 0::double precision',
  'EXTRACT(epoch FROM created_at) > 0::numeric',
  "SUBSTRING(code FROM 1 FOR 2) = 'ab'::text",
  'COALESCE(a, b, 0) > 0',
  'NULLIF(a, 0) IS NOT NULL',
  'GREATEST(a, b) < LEAST(c, d)',
  "status = ANY (ARRAY['a'::text, 'b'::text])",
  'status <> ALL (ARRAY[1, 2, 3])',
  'kind IN (1, 2)',
  'CASE WHEN (a > 0) THEN b ELSE c END > 0',
  "CASE kind WHEN 1 THEN 'x'::text ELSE 'y'::text END = 'x'::text",
  "\nCASE m\n    WHEN 'a'::public.mood THEN 1\n    ELSE 0\nEND = 1",
  'name COLLATE "C" > \'a\'::text',
  "(name COLLATE public.ci) > 'a'::text",
  '(a OPERATOR(public.###) 1)',
  '(a OPERATOR(pg_catalog.=) b)',
  "operator = '='::text AND (operator)::text <> ''::text",
  "TRIM(BOTH (a || 'x'::text) FROM a) <> ''::text",
  'NOT (a IS NULL)',
  '(a IS DISTINCT FROM b)',
  "((a)::text ~~ 'x%'::text)",
  'ROW(a, b) = ROW(1, 2)',
  'public.positive(v)',
  'public."positive"(v)',
  '"left"(code, 2) = \'ab\'::text',
  'public."Mixed Name"(v)',
  "m = 'a'::public.mood",
  "levels <> '{a}'::public.level[]",
  '(name)::public."Dom T" <> \'x\'::text',
  '(place)::public.geometry(Point,4326) IS NOT NULL AND b = \'101\'::"bit"',
  '(item).price > 0',
  "created_at > '2020-01-01 00:00:00+00'::timestamp with time zone",
  "created_at > (CURRENT_TIMESTAMP(3) - '1 day'::interval)",
  'a > 1.5e-3 AND b < .5',
  'arr[1] > 0 AND arr[2:3] IS NOT NULL',
  '(x)::integer[] IS NOT NULL',
  'w.* IS NOT NULL',
  '"weird (name; --" IS NULL AND ("col[1]")."field(" > 0',
  "note <> 'a; DROP TABLE t -- /* select values table $1 '::text",
  "note <> E'it\\'s ; -- '::text",
  "note <> 'back\\slash'::text",
  "note <> 'it''s ; --'::text",
  'note <> \'é\u00a0\u2003 ; --\'::text AND "é\u00a0(" > 0',
  '"select" > 0 AND "values" < 1 AND "table" = 2',
  '"a;b" > 0 AND "c--d" > 1 AND "e/*f" > 2 AND "$1" > 3 AND "x""(y" > 4',
  'u & "left" > 0',
  // PostgreSQL 16 and 17 print the constructors of JSON and XML as the standard writes them
  'JSON_EXISTS(data, \'$."k"\')',
  'JSON_VALUE(data, \'$."k"\' RETURNING numeric(10,2)) > 1::numeric',
  'JSON_VALUE(data, \'$."k"\' RETURNING public."Dom T" DEFAULT \'x\'::text::public."Dom T" ON EMPTY)::text <> \'y\'::text',
  'JSON_QUERY(data, \'$."k"\' RETURNING jsonb WITHOUT WRAPPER KEEP QUOTES) IS NOT NULL',
  'JSON_SCALAR(n) IS NOT NULL AND JSON(js) IS NOT NULL',
  "JSON_OBJECT('k' : n RETURNING json) IS NOT NULL",
  'JSON_ARRAY(n, s RETURNING json) IS NOT NULL',
  "JSON_SERIALIZE(j RETURNING character varying(20))::text <> ''::text",
  "XMLEXISTS(('//a'::text) PASSING (x))",
  'XMLELEMENT(NAME foo, XMLATTRIBUTES(s AS href), s) IS NOT NULL',
  'XMLFOREST(s AS a, n AS "B c") IS NOT NULL AND XMLCONCAT(x, x) IS NOT NULL',
  "XMLPI(NAME php, s) IS NOT NULL AND XMLROOT(x, VERSION '1.0'::text, STANDALONE YES) IS NOT NULL",
  "XMLSERIALIZE(CONTENT XMLPARSE(DOCUMENT s STRIP WHITESPACE) AS text NO INDENT) <> ''::text"
];

// Texts that are no one expression of the kind PostgreSQL prints
const REFUSED = [
  ['a second statement', 'a > 0; DROP TABLE t'],
  ['a COMMIT', 'a > 0) ; COMMIT; SELECT (1'],
  ['a line comment', 'a > 0 -- and the rest'],
  ['a block comment', 'a > 0 /* and the rest'],
  ['a comment inside an operator run', 'a >-- 0'],
  ['a dollar quote', '$$ a > 0 $$'],
  ['a tagged dollar quote', '$tag$ a > 0 $tag$'],
  ['a parameter', 'a > $1'],
  ['a dollar in a word', 'a$b > 0'],
  ['a quote left open', "a > 'x"],
  ['an escape string left open by its backslash', "a > E'x\\'"],
  ['a quoted name left open', 'a > "x'],
  ['a bracket never closed', 'lower(a'],
  ['a bracket closed twice', 'lower(a))'],
  ['a bracket closed first', ') a > 0 ('],
  ['brackets of two kinds crossed', 'a[(1])'],
  ['a select', '(SELECT 1)'],
  ['a select in lower case', '(select 1) > 0'],
  ['a select in mixed case', '(SeLeCt 1) > 0'],
  ['values', '(VALUES (1)) IS NULL'],
  ['table', '(TABLE t) IS NULL'],
  ['a query after a type', 'a::select'],
  ['a query in a constructor', 'JSON_ARRAY(SELECT 1)'],
  ['a function the tree does not refer to', 'pg_sleep(10) IS NULL'],
  ['a function of another schema', 'other.positive(v)'],
  ['a function by another name of its schema', 'public.negative(v)'],
  ['a function with three parts', 'a.b.c(v)'],
  ['a function in upper case that is no syntax', "EVIL(a) = 'x'::text"],
  ['a function of a schema, called without it', 'positive(v)'],
  ['an expression as a type’s modifier', 'a::text(b || c)'],
  ['a call as a type’s modifier', 'a::numeric(pg_sleep(1))'],
  ['a character no expression has', 'a > 0 \\gset'],
  ['a brace', '{ a > 0 }'],

  // Names other than a function's
  ['an operator the tree does not refer to', 'a OPERATOR(public.##) 1'],
  ['an operator of another schema', 'a OPERATOR(other.###) 1'],
  ['an operator named without its schema', 'a OPERATOR(=) 1'],
  ['an operator behind a name of three parts', 'a OPERATOR(x.public.###) 1'],
  ['a type the tree does not refer to', '(1)::public.other > 0'],
  ['a type of another schema', "a = 'a'::other.mood"],
  ['a quoted type the tree does not refer to', '(1)::public."dom t" > 0'],
  ['a type before its literal', "a = public.other 'a'"],
  ['a type after RETURNING', "JSON_VALUE(a, '$' RETURNING public.other)"],
  ['a type after AS', 'XMLSERIALIZE(CONTENT x AS public.other)'],
  ['a type in a cast of its own', 'cast(a AS public.mood)'],
  ['a collation the tree does not refer to', 'a COLLATE public.other > b'],
  ['a type where a function stands', 'public.mood(a)'],
  ['a function where a type stands', 'a::public.positive'],
  ['a column of another table', 'public.secrets > 0'],

  // What PostgreSQL reads in another way than a reader of its prints would
  ['two strings side by side', "a <> E'x'\n'\\' || evil() || '"],
  ['a string with Unicode escapes', "a = U&'\\0061'"],
  ['a name with Unicode escapes', String.raw`public.U&"\0065vil"(a)`],
  ['a name with Unicode escapes, in lower case', String.raw`u&"\0065vil"(a)`],
  ['a letter that folds to one of ASCII', 'public.positive(a) AND public.\u212Aey(a)'],
  ['a vertical tab', 'a >\v0']
];

// The characters some languages read as space and PostgreSQL reads as a letter of a name
const WIDE_SPACES = [
  0x85, 0xa0, 0x1680, 0x180e, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
  0x2008, 0x2009, 0x200a, 0x200b, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff
];

describe('mayBeSent', () => {
  test.each(PRINTS)('lets through the print %s', (print) => {
    expect(mayBeSent(print, REFERENCES)).toBe(true);
  });

  test.each(REFUSED)('refuses %s', (_, text) => {
    expect(mayBeSent(text, REFERENCES)).toBe(false);
  });

  test.each(WIDE_SPACES)('refuses the character %d outside quotes, wherever it stands', (code) => {
    const space = String.fromCodePoint(code);
    const texts = [
      `public.${space}positive(v)`,
      `public.positive${space}(v)`,
      `${space}lower(v)`,
      `a${space}> 0`
    ];

    expect(texts.map((text) => mayBeSent(text, REFERENCES))).toEqual([false, false, false, false]);
  });

  test('reads a function without a schema as one of pg_catalog, where the read finds it', () => {
    expect(mayBeSent('lower(v)', [called('pg_catalog', 'lower')])).toBe(true);
    expect(mayBeSent('lower(v)', [called('public', 'lower')])).toBe(false);
  });

  test('lets a text that names nothing through whatever the tree refers to', () => {
    expect(mayBeSent('a > 0', [])).toBe(true);
  });
});
