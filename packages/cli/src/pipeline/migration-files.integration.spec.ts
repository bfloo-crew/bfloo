// `areFirstMigrations`, in real repositories: the migrations are first ones when the start commit's
// tree holds no migration file and the head's holds one, whatever the working folder holds, and
// from any folder of the repository; never when a commit can't be listed (as of 2026-12-04); and
// `migrationFilesChanged`: a migration file added, changed, removed or moved between two commits,
// none for a change elsewhere, and always when git can't say; and `mergedMigrations`: the base's
// migrations the head removed or edited, never one that only moved (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { areFirstMigrations, mergedMigrations, migrationFilesChanged } from './migration-files.ts';

// A repository with a commit that writes these files, which `main~1` is, then one that writes
// these: `main`. A file of the first that the second holds as `null` is removed
function twoCommits(
  first: Readonly<Record<string, string>>,
  second: Readonly<Record<string, string | null>>
): string {
  const repo = createRepo();
  const commit = (files: Readonly<Record<string, string | null>>, message: string) => {
    for (const [path, text] of Object.entries(files)) {
      if (text === null) {
        rmSync(join(repo, path));
        continue;
      }
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', message);
  };
  commit(first, 'one');
  commit(second, 'two');
  return repo;
}

// The answer for `main~1` and `main`, asked from a folder of the repository
function answer(repo: string, from: string = repo): boolean {
  const base = git(repo, 'rev-parse', 'main~1').trim();
  const head = git(repo, 'rev-parse', 'main').trim();
  return areFirstMigrations(from, base, head, gitEnvironment());
}

describe('areFirstMigrations', () => {
  test('says yes when the base has no migrations folder and the head has one', () => {
    const repo = twoCommits({ 'README.md': 'x' }, { 'drizzle/0000_init.sql': 'x' });

    expect(answer(repo)).toBe(true);
  });

  test('says yes when the base holds only a placeholder in the folder', () => {
    const repo = twoCommits({ 'db/migrations/.gitkeep': '' }, { 'db/migrations/001.sql': 'x' });

    expect(answer(repo)).toBe(true);
  });

  test('says no when the base already holds a migration', () => {
    const repo = twoCommits({ 'db/migrations/001.sql': 'x' }, { 'db/migrations/002.sql': 'y' });

    expect(answer(repo)).toBe(false);
  });

  test('says no when the head holds none', () => {
    const repo = twoCommits({ 'README.md': 'x' }, { 'src/app.ts': 'y' });

    expect(answer(repo)).toBe(false);
  });

  test('says no when the head holds none because the pull request removed them', () => {
    const repo = twoCommits({ 'db/migrations/001.sql': 'x' }, { 'db/migrations/001.sql': null });

    expect(answer(repo)).toBe(false);
  });

  test('says no when git can’t list either commit', () => {
    const repo = twoCommits({ 'README.md': 'x' }, { 'db/migrations/001.sql': 'x' });
    const base = git(repo, 'rev-parse', 'main~1').trim();
    const head = git(repo, 'rev-parse', 'main').trim();
    const nowhere = 'a'.repeat(40);

    expect(areFirstMigrations(repo, nowhere, head, gitEnvironment())).toBe(false);
    expect(areFirstMigrations(repo, base, nowhere, gitEnvironment())).toBe(false);
    expect(areFirstMigrations(repo, '--all', head, gitEnvironment())).toBe(false);
  });

  test('reads the commits’ trees from the root when asked from a subfolder', () => {
    const repo = twoCommits({ 'src/app.ts': 'x' }, { 'db/migrations/001.sql': 'x' });

    expect(answer(repo, join(repo, 'src'))).toBe(true);
  });

  test('reads the commits, not the working folder', () => {
    const repo = twoCommits({ 'README.md': 'x' }, { 'db/migrations/001.sql': 'x' });
    mkdirSync(join(repo, 'drizzle'));
    writeFileSync(join(repo, 'drizzle', '0000.sql'), 'x');

    expect(answer(repo)).toBe(true);
  });
});

// Whether `migrationFilesChanged` says a migration file changed between `main~1` and `main`
function changed(repo: string): boolean {
  const base = git(repo, 'rev-parse', 'main~1').trim();
  const head = git(repo, 'rev-parse', 'main').trim();
  return migrationFilesChanged(repo, base, head, gitEnvironment());
}

describe('migrationFilesChanged', () => {
  test('says no for a pull request that changes only a README', () => {
    const repo = twoCommits(
      { 'README.md': 'a', 'db/migrations/001.sql': 'x' },
      { 'README.md': 'b' }
    );

    expect(changed(repo)).toBe(false);
  });

  test('says yes for a migration file added', () => {
    const repo = twoCommits({ 'README.md': 'a' }, { 'db/migrations/001_view.sql': 'create view' });

    expect(changed(repo)).toBe(true);
  });

  test('says yes for a migration file changed', () => {
    const repo = twoCommits({ 'db/migrations/001.sql': 'x' }, { 'db/migrations/001.sql': 'y' });

    expect(changed(repo)).toBe(true);
  });

  test('says yes for a migration file removed', () => {
    const repo = twoCommits({ 'db/migrations/001.sql': 'x' }, { 'db/migrations/001.sql': null });

    expect(changed(repo)).toBe(true);
  });

  test('says yes for a migration file moved out of its folder, so only its old path is one', () => {
    const text = 'a migration, long enough for git to see that it moved\n';
    const repo = twoCommits(
      { 'db/migrations/001.sql': text },
      { 'db/migrations/001.sql': null, 'archive/001.txt': text }
    );

    expect(changed(repo)).toBe(true);
  });

  test('says yes for a migration file moved into its folder, so only its new path is one', () => {
    const text = 'a migration, long enough for git to see that it moved\n';
    const repo = twoCommits(
      { 'archive/001.txt': text },
      { 'archive/001.txt': null, 'db/migrations/001.sql': text }
    );

    expect(changed(repo)).toBe(true);
  });

  test('says no when the files that changed are no migrations, in a folder with a space', () => {
    const repo = twoCommits({ 'my docs/a.md': 'a' }, { 'my docs/ü.md': 'b', 'src/app.ts': 'c' });

    expect(changed(repo)).toBe(false);
  });

  test('says yes when git can’t say: a commit it lacks, or one read as an option', () => {
    const repo = twoCommits({ 'README.md': 'a' }, { 'README.md': 'b' });
    const head = git(repo, 'rev-parse', 'main').trim();
    const nowhere = 'a'.repeat(40);

    expect(migrationFilesChanged(repo, nowhere, head, gitEnvironment())).toBe(true);
    expect(migrationFilesChanged(repo, '--all', head, gitEnvironment())).toBe(true);
    expect(migrationFilesChanged(tempFolder(), head, head, gitEnvironment())).toBe(true);
  });
});

// What `mergedMigrations` finds between `main~1` and `main`
function merged(repo: string) {
  const base = git(repo, 'rev-parse', 'main~1').trim();
  const head = git(repo, 'rev-parse', 'main').trim();
  return mergedMigrations(repo, base, head, gitEnvironment());
}

describe('mergedMigrations', () => {
  test('lists those removed and those edited apart, in byte order', () => {
    const repo = twoCommits(
      { 'db/m/003.sql': 'c', 'db/m/001.sql': 'a', 'db/m/002.sql': 'b', 'db/m/004.sql': 'd' },
      { 'db/m/003.sql': null, 'db/m/001.sql': null, 'db/m/004.sql': 'D', 'db/m/002.sql': 'B' }
    );

    expect(merged(repo)).toEqual({
      removed: ['db/m/001.sql', 'db/m/003.sql'],
      edited: ['db/m/002.sql', 'db/m/004.sql']
    });
  });

  test('lists none for a pull request that adds a migration, with what its tool writes again', () => {
    const repo = twoCommits(
      { 'drizzle/0000_a.sql': 'a', 'drizzle/meta/_journal.json': '1', 'db/schema.sql': '1' },
      { 'drizzle/0001_b.sql': 'b', 'drizzle/meta/_journal.json': '2', 'db/schema.sql': '2' }
    );

    expect(merged(repo)).toEqual({ removed: [], edited: [] });
  });

  test('lists none that moved or was renamed, its content the same', () => {
    const repo = twoCommits(
      { 'db/migrations/001_a.sql': 'a', 'db/migrations/002_b.sql': 'b' },
      {
        'db/migrations/001_a.sql': null,
        'db/migrations/002_b.sql': null,
        'packages/db/migrations/001_a.sql': 'a',
        'db/migrations/002_better_name.sql': 'b'
      }
    );

    expect(merged(repo)).toEqual({ removed: [], edited: [] });
  });

  test('lists one moved to where it is no migration any more', () => {
    const repo = twoCommits(
      { 'db/migrations/001_a.sql': 'a' },
      { 'db/migrations/001_a.sql': null, 'archive/001_a.txt': 'a' }
    );

    expect(merged(repo).removed).toEqual(['db/migrations/001_a.sql']);
  });

  test('lists one removed whose twin, with the same content, was there all along', () => {
    const repo = twoCommits(
      { 'db/migrations/001_a.sql': 'same', 'db/migrations/002_b.sql': 'same' },
      { 'db/migrations/002_b.sql': null }
    );

    expect(merged(repo).removed).toEqual(['db/migrations/002_b.sql']);
  });

  test('lists every migration that was squashed into a new one', () => {
    const repo = twoCommits(
      { 'migrations/001.sql': 'a', 'migrations/002.sql': 'b' },
      { 'migrations/001.sql': null, 'migrations/002.sql': null, 'migrations/003.sql': 'ab' }
    );

    expect(merged(repo).removed).toEqual(['migrations/001.sql', 'migrations/002.sql']);
  });

  test('lists none whose mode alone changed', () => {
    const repo = twoCommits({ 'migrations/001.sql': 'a' }, {});
    git(repo, 'update-index', '--chmod=+x', 'migrations/001.sql');
    git(repo, 'commit', '-q', '-m', 'mode');

    expect(merged(repo)).toEqual({ removed: [], edited: [] });
  });

  test('lists none when git can’t say: a commit it lacks, or one read as an option', () => {
    const repo = twoCommits({ 'migrations/001.sql': 'a' }, { 'migrations/001.sql': null });
    const head = git(repo, 'rev-parse', 'main').trim();
    const none = { removed: [], edited: [] };

    expect(mergedMigrations(repo, 'a'.repeat(40), head, gitEnvironment())).toEqual(none);
    expect(mergedMigrations(repo, '--all', head, gitEnvironment())).toEqual(none);
  });
});
