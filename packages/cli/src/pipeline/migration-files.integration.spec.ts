// `areFirstMigrations`, in real repositories: the migrations are first ones when the start commit's
// tree holds no migration file and the head's holds one, whatever the working folder holds, and
// from any folder of the repository; never when a commit can't be listed (as of 2026-12-04)

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment } from '@bfloo/test-harness';

import { areFirstMigrations } from './migration-files.ts';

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
