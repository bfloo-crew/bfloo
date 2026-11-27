// `onServer` (node-trees.fixtures.ts): an expected value's node trees said as each PostgreSQL major
// writes them

import { describe, expect, test } from 'bun:test';

import { onServer } from './node-trees.fixtures.ts';

// A variable of a node tree as PostgreSQL 16 writes it
const VAR_16 = '{VAR :varno 1 :varattno 2 :varnullingrels (b) :varlevelsup 0 :varnosyn 1}';

// The same variable on PostgreSQL 15, which has no `:varnullingrels`
const VAR_15 = '{VAR :varno 1 :varattno 2 :varlevelsup 0 :varnosyn 1}';

// The same variable on PostgreSQL 18, which adds `:varreturningtype 0`
const VAR_18 =
  '{VAR :varno 1 :varattno 2 :varnullingrels (b) :varlevelsup 0 :varreturningtype 0 :varnosyn 1}';

describe('onServer', () => {
  test.each([
    { major: 15 as const, written: VAR_15 },
    { major: 16 as const, written: VAR_16 },
    { major: 17 as const, written: VAR_16 },
    { major: 18 as const, written: VAR_18 }
  ])('writes a node tree as PostgreSQL $major does', ({ major, written }) => {
    expect(onServer({ major }, VAR_16)).toBe(written);
  });

  test('changes a string at any depth of an object and an array, and no key', () => {
    const expected = { [VAR_16]: [VAR_16, { inner: VAR_16 }] };

    expect(onServer({ major: 15 }, expected)).toEqual({ [VAR_16]: [VAR_15, { inner: VAR_15 }] });
  });

  test('leaves a number, a boolean, null and a date as they are', () => {
    const date = new Date(0);

    expect(onServer({ major: 18 }, [7, true, null, date])).toEqual([7, true, null, date]);
  });

  test('leaves a matcher working, so the value still stands for any number', () => {
    expect<unknown>({ oid: 71230, tree: VAR_18 }).toEqual(
      onServer({ major: 18 }, { oid: expect.any(Number), tree: VAR_16 })
    );
  });

  test('leaves a string without a node tree as it is', () => {
    expect(onServer({ major: 15 }, 'CHECK ((a > 0))')).toBe('CHECK ((a > 0))');
  });

  test('does not change the value it is given', () => {
    const expected = { text: VAR_16 };

    onServer({ major: 15 }, expected);

    expect(expected).toEqual({ text: VAR_16 });
  });
});
