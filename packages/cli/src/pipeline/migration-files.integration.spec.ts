// `areFirstMigrations`, in real repositories: the migrations are first ones when the start commit's
// tree holds no migration file and the head's holds one, whatever the working folder holds, and
// from any folder of the repository; never when a commit can't be listed (as of 2026-12-04); and
// `migrationFilesChanged`: a migration file added, changed, removed or moved between two commits,
// none for a change elsewhere, and always when git can't say

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { areFirstMigrations, migrationFilesChanged } from './migration-files.ts';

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
