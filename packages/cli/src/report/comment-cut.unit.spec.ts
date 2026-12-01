// `cutToFit`: the lists of the comment cut in the settled order, each from its end and only as far
// as the comment needs, to the limit

import { describe, expect, test } from 'bun:test';

import { type CommentTotals, cutToFit } from './comment-cut.ts';
import { COMMENT_CUT_ORDER } from './constants.ts';

// Ten items in each list
const TEN: CommentTotals = {
  sql: 10,
  references: 10,
  schemas: 10,
  tables: 10,
  note: 10,
  added: 10,
  changed: 10,
  removed: 10,
  warning: 10,
  danger: 10,
  entries: 10
};

// A comment that is one character for each item shown, and a fixed one for the rest
function lengthOf(shown: CommentTotals): number {
  return 5 + Object.values(shown).reduce((sum, count) => sum + count, 0);
}

describe('cutToFit', () => {
  test('cuts nothing from a comment that fits', () => {
    expect(cutToFit(TEN, lengthOf, 115)).toEqual(TEN);
  });

  test('cuts the first list, and only as far as the comment needs', () => {
    expect(cutToFit(TEN, lengthOf, 112)).toEqual({ ...TEN, sql: 7 });
  });

  test('empties a list before it cuts the next, and cuts the next only as far as needed', () => {
    expect(cutToFit(TEN, lengthOf, 100)).toEqual({ ...TEN, sql: 0, references: 5 });
  });

  test('cuts the lists in the settled order: the SQL, the references, the schemas and tables, the notes, the plain changes, the warnings, the dangers, the entries', () => {
    expect(COMMENT_CUT_ORDER).toEqual([
      'sql',
      'references',
      'schemas',
      'tables',
      'note',
      'added',
      'changed',
      'removed',
      'warning',
      'danger',
      'entries'
    ]);
  });

  test('cuts the plain changes Added first, then Changed, then Removed', () => {
    // Everything before the plain changes is already empty
    const start: CommentTotals = { ...TEN, sql: 0, references: 0, schemas: 0, tables: 0, note: 0 };

    expect(cutToFit(start, lengthOf, 64)).toEqual({ ...start, added: 9 });
    expect(cutToFit(start, lengthOf, 50)).toEqual({ ...start, added: 0, changed: 5 });
    expect(cutToFit(start, lengthOf, 40)).toEqual({
      ...start,
      added: 0,
      changed: 0,
      removed: 5
    });
  });

  test('keeps the dangers and the entries until every list before them is empty', () => {
    const shown = cutToFit(TEN, lengthOf, 25);

    expect(shown).toEqual({
      sql: 0,
      references: 0,
      schemas: 0,
      tables: 0,
      note: 0,
      added: 0,
      changed: 0,
      removed: 0,
      warning: 0,
      danger: 10,
      entries: 10
    });
  });

  test('cuts the dangers before the entries, and the entries last, when the rest alone would pass the limit', () => {
    expect(cutToFit(TEN, lengthOf, 18)).toMatchObject({ warning: 0, danger: 3, entries: 10 });

    const shown = cutToFit(TEN, lengthOf, 9);

    expect(shown.danger).toBe(0);
    expect(shown.entries).toBe(4);
  });

  test('empties every list when even then the comment is too long, and no more', () => {
    const shown = cutToFit(TEN, lengthOf, 3);

    expect(Object.values(shown).every((count) => count === 0)).toBe(true);
  });

  test('never shows more than a list has', () => {
    const few: CommentTotals = { ...TEN, sql: 2 };

    expect(cutToFit(few, lengthOf, lengthOf(few) - 1).sql).toBe(1);
  });

  test('skips a list that is empty already', () => {
    const none: CommentTotals = { ...TEN, sql: 0 };

    expect(cutToFit(none, lengthOf, 103)).toEqual({ ...none, references: 8 });
  });
});
