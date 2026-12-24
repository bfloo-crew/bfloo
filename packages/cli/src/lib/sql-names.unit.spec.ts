// `quoteIdent`, `qualified` and `literal`: a name quoted as PostgreSQL's `quote_ident` quotes it, a
// table or type with its schema, and a string as a literal

import { describe, expect, test } from 'bun:test';

import { escapedLiteral, literal, portableLiteral, qualified, quoteIdent } from './sql-names.ts';

describe('quoteIdent', () => {
  test('leaves a name of lower-case letters, digits and underscores as it is', () => {
    expect(quoteIdent('orders')).toBe('orders');
    expect(quoteIdent('_orders_2')).toBe('_orders_2');
  });

  test('quotes a name with a capital letter, a space or a dash', () => {
    expect(quoteIdent('Orders')).toBe('"Orders"');
    expect(quoteIdent('line items')).toBe('"line items"');
    expect(quoteIdent('line-items')).toBe('"line-items"');
  });

  test('quotes a name that starts with a digit', () => {
    expect(quoteIdent('2fa')).toBe('"2fa"');
  });

  test('quotes a name with a letter outside ASCII', () => {
    expect(quoteIdent('café')).toBe('"café"');
  });

  test('doubles a double quote inside the name', () => {
    expect(quoteIdent('say "hi"')).toBe('"say ""hi"""');
  });

  test('quotes a reserved word and a word that is a type or function name', () => {
    expect(quoteIdent('user')).toBe('"user"');
    expect(quoteIdent('order')).toBe('"order"');
    expect(quoteIdent('left')).toBe('"left"');
    expect(quoteIdent('integer')).toBe('"integer"');
  });

  test('leaves a word PostgreSQL allows as a name', () => {
    expect(quoteIdent('name')).toBe('name');
    expect(quoteIdent('status')).toBe('status');
    expect(quoteIdent('value')).toBe('value');
  });
});

describe('qualified', () => {
  test('writes the schema, a dot and the name', () => {
    expect(qualified({ namespace: 'public', name: 'orders' })).toBe('public.orders');
  });

  test('quotes each part on its own', () => {
    expect(qualified({ namespace: 'Sales', name: 'order' })).toBe('"Sales"."order"');
  });
});

describe('literal', () => {
  test('puts the text in single quotes', () => {
    expect(literal('open')).toBe("'open'");
  });

  test('doubles a single quote inside the text', () => {
    expect(literal("won't")).toBe("'won''t'");
  });
});

describe('portableLiteral', () => {
  test('writes text with no backslash as a plain literal, as it reads the same on every server', () => {
    expect(portableLiteral('open')).toBe("'open'");
    expect(portableLiteral("don't")).toBe("'don''t'");
  });

  test('writes text with a backslash as an escape string, so no server reads it as an escape', () => {
    expect(portableLiteral(String.raw`a\'b`)).toBe(String.raw`E'a\\''b'`);
  });
});

describe('escapedLiteral', () => {
  test('puts the text in an escape string', () => {
    expect(escapedLiteral('open')).toBe("E'open'");
  });

  test('doubles a single quote and a backslash inside the text', () => {
    expect(escapedLiteral(String.raw`it's a\b`)).toBe(String.raw`E'it''s a\\b'`);
  });
});
