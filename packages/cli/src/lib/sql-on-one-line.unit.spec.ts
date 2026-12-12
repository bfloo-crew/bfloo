// `sqlOnOneLine`: a definition PostgreSQL printed on several lines put on one, each run of blank
// space outside a quoted string or name one space, and what is inside quotes left as it is

import { describe, expect, test } from 'bun:test';

import { sqlOnOneLine } from './sql-on-one-line.ts';

describe('sqlOnOneLine', () => {
  test('leaves a definition that is on one line with single spaces as it is', () => {
    expect(sqlOnOneLine("CASE WHEN (a > 0) THEN 'x'::text ELSE 'y'::text END")).toBe(
      "CASE WHEN (a > 0) THEN 'x'::text ELSE 'y'::text END"
    );
  });

  test('makes each run of spaces, tabs and line breaks one space', () => {
    expect(sqlOnOneLine('CASE\n    WHEN (a > 0)\t\tTHEN 1\r\n    ELSE 2\n END')).toBe(
      'CASE WHEN (a > 0) THEN 1 ELSE 2 END'
    );
  });

  test('takes the blank space off both ends', () => {
    expect(sqlOnOneLine('\n  a + 1 \n')).toBe('a + 1');
    expect(sqlOnOneLine(' \t\n ')).toBe('');
    expect(sqlOnOneLine('')).toBe('');
  });

  test('leaves a line break inside a string as it is, since it is part of the value', () => {
    expect(sqlOnOneLine("CASE\n WHEN (a = 'x\ny')\n THEN 1 END")).toBe(
      "CASE WHEN (a = 'x\ny') THEN 1 END"
    );
    expect(sqlOnOneLine("'a   b'")).toBe("'a   b'");
  });

  test('keeps a doubled single quote inside the string', () => {
    expect(sqlOnOneLine("a  =  'it''s\n  here'  AND  b")).toBe("a = 'it''s\n  here' AND b");
  });

  test('keeps the blank space inside a quoted name, a doubled double quote too', () => {
    expect(sqlOnOneLine('"two  words"   +  1')).toBe('"two  words" + 1');
    expect(sqlOnOneLine('"a ""b""\n c"   >  0')).toBe('"a ""b""\n c" > 0');
  });

  test('does not take a quote inside the other kind of quote for the end of it', () => {
    expect(sqlOnOneLine(`'say  "hi"'  ,  "it's  me"`)).toBe(`'say  "hi"' , "it's  me"`);
  });

  test('ends an escape string at its quote, a backslash escaping the quote before it', () => {
    // E'it\'s  here' holds an escaped quote, so the string goes on to its closing quote
    expect(sqlOnOneLine("a  =  E'it\\'s  here'  AND  b")).toBe("a = E'it\\'s  here' AND b");
    // An escaped backslash before the quote does not escape it: the string ends there
    expect(sqlOnOneLine("E'a\\\\'   ||   b  ")).toBe("E'a\\\\' || b");
    expect(sqlOnOneLine("e'a\\nb'  ||  'c  d'")).toBe("e'a\\nb' || 'c  d'");
  });

  test('keeps a doubled quote of an escape string, and reads the strings and names after it', () => {
    // `''` inside the escape string is part of it, and the plain string and quoted name that
    // follow it keep their `''` and `""` too
    expect(sqlOnOneLine(`E'a''b  c\\n'  ||  'it''s  x'  ||  "q""r  s"  ||  y`)).toBe(
      `E'a''b  c\\n' || 'it''s  x' || "q""r  s" || y`
    );
  });

  test('keeps an escape string that ends with a backslash to the end of the text', () => {
    expect(sqlOnOneLine("a  =  E'open\\")).toBe("a = E'open\\");
    expect(sqlOnOneLine("a  =  E'open\\\n  more")).toBe("a = E'open\\\n  more");
  });

  test('treats form feeds and vertical tabs as blank space too', () => {
    expect(sqlOnOneLine('a\f\u000b b')).toBe('a b');
  });

  test('takes a backslash in a plain string for a character like any other', () => {
    // 'a\' is a whole string: the backslash escapes nothing, so the next word is outside
    expect(sqlOnOneLine("'a\\'   ||    b")).toBe("'a\\' || b");
  });

  test('takes an E that ends a word for a letter, not for the escape string prefix', () => {
    expect(sqlOnOneLine("true_E'a\\'  b")).toBe("true_E'a\\' b");
  });

  test('treats a dollar sign as a character like any other', () => {
    // PostgreSQL never prints a dollar-quoted string in an expression
    expect(sqlOnOneLine('$$a   b$$   ||   c')).toBe('$$a b$$ || c');
  });

  test('keeps the text from a quote that is never closed to the end as it is', () => {
    expect(sqlOnOneLine("a   =   'open\n   text  \n")).toBe("a = 'open\n   text  \n");
    expect(sqlOnOneLine('a   =   "open\n   name  ')).toBe('a = "open\n   name  ');
  });

  test('leaves other control characters for the terminal’s escaping', () => {
    expect(sqlOnOneLine('a\u0007  b')).toBe('a\u0007 b');
  });
});
