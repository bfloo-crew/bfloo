// `earlierLines` and `dangerSignature`: which entries of the head's file the base's file already
// holds, by the danger an entry names and nothing else

import { describe, expect, test } from 'bun:test';

import { earlierLines } from './earlier.ts';
import { entryFor } from './match.fixtures.ts';
import { dangerSignature } from './rules.ts';

describe('dangerSignature', () => {
  test('is the same for entries that name the same danger, whatever reason or line they have', () => {
    const one = entryFor('column-dropped', { line: 3 });
    const other = { ...entryFor('column-dropped', { line: 9 }), reason: 'Another reason.' };

    expect(dangerSignature(one)).toBe(dangerSignature(other));
  });

  test('differs by code, by a key, and by database', () => {
    const base = dangerSignature(entryFor('column-dropped'));

    expect(dangerSignature(entryFor('column-replaced'))).not.toBe(base);
    expect(dangerSignature(entryFor('column-dropped', { keys: { column: 'age' } }))).not.toBe(base);
    expect(dangerSignature(entryFor('column-dropped', { database: 'main' }))).not.toBe(base);
  });

  test('tells an entry with no database from one that names a database called null', () => {
    expect(dangerSignature(entryFor('column-dropped'))).not.toBe(
      dangerSignature(entryFor('column-dropped', { database: 'null' }))
    );
  });
});

describe('earlierLines', () => {
  test('is the line of an entry the base holds with the same code, database and keys', () => {
    const head = [entryFor('column-dropped', { line: 4 })];
    const base = [entryFor('column-dropped', { line: 2 })];

    expect(earlierLines(head, base)).toEqual([4]);
  });

  test('does not make an entry new for a changed reason or a moved line', () => {
    const head = [{ ...entryFor('column-dropped', { line: 12 }), reason: 'A newer reason.' }];
    const base = [{ ...entryFor('column-dropped', { line: 2 }), reason: 'The old reason.' }];

    expect(earlierLines(head, base)).toEqual([12]);
  });

  test('makes an entry for another database new', () => {
    const head = [entryFor('column-dropped', { database: 'analytics' })];
    const base = [entryFor('column-dropped', { database: 'main' })];

    expect(earlierLines(head, base)).toEqual([]);
  });

  test('makes an entry that names a database new where the base’s names none', () => {
    const head = [entryFor('column-dropped', { database: 'main' })];
    const base = [entryFor('column-dropped')];

    expect(earlierLines(head, base)).toEqual([]);
  });

  test('makes an entry with another key new', () => {
    const head = [entryFor('column-dropped', { keys: { column: 'age' } })];
    const base = [entryFor('column-dropped')];

    expect(earlierLines(head, base)).toEqual([]);
  });

  test('makes every entry new when the base holds none', () => {
    const head = [entryFor('column-dropped', { line: 2 }), entryFor('table-dropped', { line: 8 })];

    expect(earlierLines(head, [])).toEqual([]);
  });

  test('tells each entry on its own, in the order of the head’s file', () => {
    const head = [
      entryFor('column-dropped', { line: 2 }),
      entryFor('table-dropped', { line: 8 }),
      entryFor('not-null-added', { line: 14 })
    ];
    const base = [entryFor('not-null-added', { line: 1 }), entryFor('column-dropped', { line: 6 })];

    expect(earlierLines(head, base)).toEqual([2, 14]);
  });
});
