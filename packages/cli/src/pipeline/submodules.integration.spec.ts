// `hasSubmodules`, in real repositories: a commit that holds a `.gitmodules` file at its root, the
// base's or the head's, says yes; one without it, whatever the working folder holds, says no

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { hasSubmodules } from './submodules.ts';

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
