// `hasSubmodules`, in real repositories: a commit that holds a `.gitmodules` file at its root, the
// base's or the head's, says yes; one without it, whatever the working folder holds, says no; and
// `submodulesMoved`: the gitlinks (mode 160000) of the two commits' trees whose commit differs, in
// byte order (as of 2026-11-30)

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { hasSubmodules, submodulesMoved } from './submodules.ts';

// A `.gitmodules` file as git writes one for a submodule
const MODULES = '[submodule "lib"]\n\tpath = lib\n\turl = https://example.test/lib.git\n';

// The commit a ref names, in full
function commitOf(repo: string, ref: string): string {
  return git(repo, 'rev-parse', ref).trim();
}

// A repository whose `main~1` holds no submodules and whose `main` adds `.gitmodules`
function addingSubmodules(): string {
  const repo = createRepo();
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  writeFileSync(join(repo, '.gitmodules'), MODULES);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'two');
  return repo;
}

describe('hasSubmodules', () => {
  test('says yes when the head holds a .gitmodules file and the base does not', () => {
    const repo = addingSubmodules();

    const found = hasSubmodules(
      repo,
      [commitOf(repo, 'main~1'), commitOf(repo, 'main')],
      gitEnvironment()
    );

    expect(found).toBe(true);
  });

  test('says yes when only the base holds it', () => {
    const repo = addingSubmodules();
    git(repo, 'rm', '-q', '.gitmodules');
    git(repo, 'commit', '-q', '-m', 'three');

    const found = hasSubmodules(
      repo,
      [commitOf(repo, 'main~1'), commitOf(repo, 'main')],
      gitEnvironment()
    );

    expect(found).toBe(true);
  });

  test('says no when neither commit holds it, though the working folder does', () => {
    const repo = addingSubmodules();
    git(repo, 'rm', '-q', '.gitmodules');
    git(repo, 'commit', '-q', '-m', 'three');
    writeFileSync(join(repo, '.gitmodules'), MODULES);

    const found = hasSubmodules(
      repo,
      [commitOf(repo, 'main~2'), commitOf(repo, 'main')],
      gitEnvironment()
    );

    expect(found).toBe(false);
  });

  test('says no when a commit holds a folder of that name, and no for a commit it does not know', () => {
    const repo = createRepo();
    mkdirSync(join(repo, '.gitmodules'));
    writeFileSync(join(repo, '.gitmodules', 'x'), 'x');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');

    expect(hasSubmodules(repo, [commitOf(repo, 'main')], gitEnvironment())).toBe(false);
    expect(hasSubmodules(repo, ['0'.repeat(40)], gitEnvironment())).toBe(false);
  });

  test('says no for a folder that is no repository, and when there is no git', () => {
    const repo = addingSubmodules();
    const commit = commitOf(repo, 'main');
    rmSync(join(repo, '.gitmodules'));

    expect(hasSubmodules(tempFolder(), [commit], gitEnvironment())).toBe(false);
    expect(hasSubmodules(repo, [commit], { ...gitEnvironment(), PATH: tempFolder() })).toBe(false);
  });
});

// A commit hash a submodule is at, made of one digit
function hashOf(digit: string): string {
  return digit.repeat(40);
}

// Commits the repository with the submodules given at each path (a gitlink, mode 160000, as `git
// submodule add` records one), and the paths given in `removing` taken out first
function commitSubmodules(
  repo: string,
  at: Record<string, string>,
  removing: readonly string[] = []
): string {
  for (const path of removing) git(repo, 'update-index', '--force-remove', path);
  for (const [path, digit] of Object.entries(at)) {
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${hashOf(digit)},${path}`);
  }
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'submodules');
  return commitOf(repo, 'HEAD');
}

describe('submodulesMoved', () => {
  test('lists a submodule whose commit differs between the two commits', () => {
    const repo = createRepo();
    const base = commitSubmodules(repo, { 'vendor/lib': '1', other: '2' });
    const head = commitSubmodules(repo, { 'vendor/lib': '3' });

    expect(submodulesMoved(repo, base, head, gitEnvironment())).toEqual(['vendor/lib']);
  });

  test('lists a submodule one commit holds and the other does not, added or removed', () => {
    const repo = createRepo();
    const base = commitSubmodules(repo, { removed: '1', kept: '2' });
    const head = commitSubmodules(repo, { added: '3' }, ['removed']);

    expect(submodulesMoved(repo, base, head, gitEnvironment())).toEqual(['added', 'removed']);
  });

  test('lists none when every submodule is at the same commit, or the commits hold none', () => {
    const repo = createRepo();
    const none = commitSubmodules(repo, {});
    const base = commitSubmodules(repo, { lib: '1' });
    const head = commitSubmodules(repo, {});

    expect(submodulesMoved(repo, base, head, gitEnvironment())).toEqual([]);
    expect(submodulesMoved(repo, none, none, gitEnvironment())).toEqual([]);
  });

  test('lists them in byte order, a capital before a lower-case letter, with no path quoted', () => {
    const repo = createRepo();
    const base = commitSubmodules(repo, {});
    const head = commitSubmodules(repo, { b: '1', Zed: '1', 'a/ü": x': '1', 'a/nested': '1' });

    expect(submodulesMoved(repo, base, head, gitEnvironment())).toEqual([
      'Zed',
      'a/nested',
      'a/ü": x',
      'b'
    ]);
  });

  test('says none for a commit git does not know, a folder that is no repository and no git', () => {
    const repo = createRepo();
    const base = commitSubmodules(repo, { lib: '1' });
    const head = commitSubmodules(repo, { lib: '2' });

    expect(submodulesMoved(repo, base, '0'.repeat(40), gitEnvironment())).toEqual([]);
    expect(submodulesMoved(repo, '-x', head, gitEnvironment())).toEqual([]);
    expect(submodulesMoved(tempFolder(), base, head, gitEnvironment())).toEqual([]);
    expect(submodulesMoved(repo, base, head, { ...gitEnvironment(), PATH: tempFolder() })).toEqual(
      []
    );
  });
});
