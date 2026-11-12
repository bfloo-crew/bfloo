// `tableText`, `tableCode` and `columnCode`: `public` left off, other schemas shown, and a name
// with a dot quoted so it is not taken for a schema

import { describe, expect, test } from 'bun:test';

import { columnCode, tableCode, tableText } from './names.ts';
import { at } from './review.fixtures.ts';

describe('names', () => {
  test('leaves public off a table and shows any other schema', () => {
    expect(tableText(at('users'))).toBe('users');
    expect(tableText(at('events', 'audit'))).toBe('audit.events');
  });

  test('tells a table with a dot in its name from one in another schema', () => {
    expect(tableCode(at('audit.events'))).toBe('`"audit.events"`');
    expect(tableCode(at('events', 'audit'))).toBe('`audit.events`');
  });

  test('quotes a schema with a dot, and doubles a quote inside', () => {
    expect(tableCode(at('c', 'a.b'))).toBe('`"a.b".c`');
    expect(tableText(at('x.y"z'))).toBe('"x.y""z"');
  });

  test('tells a column with a dot from a table of the same text', () => {
    expect(columnCode(at('users'), 'a.b')).toBe('`users."a.b"`');
    expect(columnCode(at('users'), 'a')).toBe('`users.a`');
  });
});
