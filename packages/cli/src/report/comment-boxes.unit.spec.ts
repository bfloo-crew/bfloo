// `warningBoxes`: GitHub's warning alert for the merged migrations a pull request removes or edits
// (as of 2026-12-23), for the schemas the config lists that no migration makes and for the
// submodules a pull request moves, one box each, several names as a list in the box; `noteBoxes`:
// GitHub's note alert for a base with no migrations yet, which was taken as an empty database (as
// of 2026-12-23); and `commentBoxes`, the note first and the warnings after it

import { describe, expect, test } from 'bun:test';

import { recordOf, STARTED_RUN } from '../review/review.fixtures.ts';
import { commentBoxes, noteBoxes, warningBoxes } from './comment-boxes.ts';

// A record that compared `ref` and listed the given schemas that no database has, and moved the
// given submodules
function recordWith(notFound: string[], submodulesMoved: string[] = []) {
  return recordOf({
    schemas: { compared: ['ref'], notCompared: [], notFound },
    run: { ...STARTED_RUN, submodulesMoved }
  });
}

describe('warningBoxes', () => {
  test('writes nothing when there is nothing to warn of', () => {
    expect(warningBoxes(recordOf())).toEqual([]);
  });

  test('writes one schema the config lists and no migration makes as a sentence', () => {
    expect(warningBoxes(recordWith(['pubic']))).toEqual([
      '> [!WARNING]',
      '> Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.'
    ]);
  });

  test('writes several such schemas as a list in one box', () => {
    expect(warningBoxes(recordWith(['pubic', 'trding', 'ingst']))).toEqual([
      '> [!WARNING]',
      '> 3 schemas are in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of those names, so nothing was compared for them. Correct the names in the list, or remove them.',
      '> - `pubic`',
      '> - `trding`',
      '> - `ingst`'
    ]);
  });

  test('writes one submodule the pull request moves as a sentence', () => {
    expect(warningBoxes(recordWith([], ['vendor/billing-db']))).toEqual([
      '> [!WARNING]',
      '> This pull request moves the submodule `vendor/billing-db`. The replay does not check submodules out, so migrations inside it were not run.'
    ]);
  });

  test('writes several submodules as a list in one box', () => {
    expect(warningBoxes(recordWith([], ['vendor/a', 'vendor/b']))).toEqual([
      '> [!WARNING]',
      '> This pull request moves 2 submodules. The replay does not check submodules out, so migrations inside them were not run.',
      '> - `vendor/a`',
      '> - `vendor/b`'
    ]);
  });

  test('writes one merged migration the pull request removes, and one it edits, as sentences of two boxes', () => {
    const record = recordOf({
      run: {
        ...STARTED_RUN,
        migrationsRemoved: ['db/migrations/002_drop.sql'],
        migrationsEdited: ['db/migrations/001_init.sql']
      }
    });

    expect(warningBoxes(record, 'main')).toEqual([
      '> [!WARNING]',
      '> This pull request removes a migration that `main` has: `db/migrations/002_drop.sql`. A database that ran it keeps what it did. To undo it, add a new migration.',
      '',
      '> [!WARNING]',
      '> This pull request edits a migration that `main` has: `db/migrations/001_init.sql`. A database that ran it does not run it again. To change what it did, add a new migration.'
    ]);
  });

  test('lists the first ten of many merged migrations and counts the rest, the base as its commit when no branch is given', () => {
    const paths = Array.from({ length: 24 }, (_, index) => `m/${index + 10}.sql`);
    const lines = warningBoxes(recordOf({ run: { ...STARTED_RUN, migrationsRemoved: paths } }));

    expect(lines).toHaveLength(13);
    expect(lines[1]).toBe(
      '> This pull request removes 24 migrations that `aaaaaaa` has. A database that ran them keeps what they did. To undo one, add a new migration.'
    );
    expect(lines.slice(2, 4)).toEqual(['> - `m/10.sql`', '> - `m/11.sql`']);
    expect(lines.slice(-2)).toEqual(['> - `m/19.sql`', '> - and 14 more']);
  });

  test('writes the schemas’ box first and a blank line between the two boxes', () => {
    const lines = warningBoxes(recordWith(['pubic'], ['vendor/a']));

    expect(lines.indexOf('')).toBe(2);
    expect(lines.filter((line) => line === '> [!WARNING]')).toHaveLength(2);
    expect(lines[1]).toStartWith('> Schema `pubic`');
    expect(lines[4]).toStartWith('> This pull request moves the submodule');
  });

  test('keeps a hostile name in one code span inside the box', () => {
    const lines = warningBoxes(recordWith(['a`b\n> [!NOTE]']));

    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('``a`b\\n> [!NOTE]``');
  });
});

// A record whose base was taken as an empty database, as the given parts of a run say
function emptyBaseRecord(rest: Partial<typeof STARTED_RUN> = {}, notFound: string[] = []) {
  return recordOf({
    schemas: { compared: ['ref'], notCompared: [], notFound },
    run: { ...STARTED_RUN, baseTakenAsEmpty: true, ...rest }
  });
}

describe('noteBoxes', () => {
  test('writes nothing when the base was not taken as an empty database', () => {
    expect(noteBoxes(recordOf(), 'main')).toEqual([]);
  });

  test('writes one note, with the base named in a code span (as of 2026-12-23)', () => {
    expect(noteBoxes(emptyBaseRecord(), 'main')).toEqual([
      '> [!NOTE]',
      '> `main` has no migrations yet, so this pull request was compared with an empty database.'
    ]);
  });

  test('names the base as its commit when no branch is given', () => {
    expect(noteBoxes(emptyBaseRecord())).toEqual([
      '> [!NOTE]',
      '> `aaaaaaa` has no migrations yet, so this pull request was compared with an empty database.'
    ]);
  });
});

describe('commentBoxes', () => {
  test('writes nothing when there is nothing to say', () => {
    expect(commentBoxes(recordOf(), 'main')).toEqual([]);
  });

  test('writes the note alone, as it is', () => {
    expect(commentBoxes(emptyBaseRecord(), 'main')).toEqual(noteBoxes(emptyBaseRecord(), 'main'));
  });

  test('writes the warnings alone, as they are', () => {
    expect(commentBoxes(recordWith(['pubic']), 'main')).toEqual(
      warningBoxes(recordWith(['pubic']), 'main')
    );
  });

  test('writes the note first and a blank line between it and the warnings', () => {
    const lines = commentBoxes(
      emptyBaseRecord({ submodulesMoved: ['vendor/a'] }, ['pubic']),
      'main'
    );

    expect(lines.filter((line) => line === '')).toHaveLength(2);
    expect(lines.slice(0, 3)).toEqual([
      '> [!NOTE]',
      '> `main` has no migrations yet, so this pull request was compared with an empty database.',
      ''
    ]);
    expect(lines[3]).toBe('> [!WARNING]');
    expect(lines[4]).toStartWith('> Schema `pubic`');
  });
});
