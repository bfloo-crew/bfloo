// `createRepo` and `git` with real git: an empty repository on main, an author for commits, the
// developer's settings kept out, and git's own failure passed on

import { describe, expect, test } from 'bun:test';
import { basename } from 'node:path';

import { createRepo, git } from './git.ts';

describe('createRepo', () => {
  test('makes an empty repository on main', () => {
    const repo = createRepo();

    expect(git(repo, 'status', '--porcelain', '--branch')).toBe('## No commits yet on main\n');
  });

  test('makes the repository in a folder of the name given', () => {
    const repo = createRepo('shop');

    expect(basename(repo)).toBe('shop');
    expect(git(repo, 'rev-parse', '--show-toplevel').trim()).toBe(repo);
    expect(git(repo, 'status', '--porcelain', '--branch')).toBe('## No commits yet on main\n');
  });

  test('sets an author, so a commit works', () => {
    const repo = createRepo();
    git(repo, 'commit', '--quiet', '--allow-empty', '--message', 'first');

    expect(git(repo, 'log', '-1', '--format=%an <%ae>')).toBe('Test Author <test@example.com>\n');
  });

  test("keeps the developer's global git settings out", () => {
    const repo = createRepo();

    expect(git(repo, 'config', '--global', '--list')).toBe('');
  });
});

describe('git', () => {
  test('fails with what git said when git fails', () => {
    const repo = createRepo();

    expect(() => git(repo, 'rev-parse', '--verify', 'nowhere')).toThrow(Error);
    expect(() => git(repo, 'rev-parse', '--verify', 'nowhere')).toThrow(
      new Error('git rev-parse --verify nowhere failed: fatal: Needed a single revision\n')
    );
  });
});
