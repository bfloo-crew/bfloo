// `withCheckouts`: commits of a real repository checked out in a temporary folder, and everything
// removed afterwards: when the work ends, when it throws, when a ref names no commit, when git is
// missing or the folder is no repository, and when a checkout fails halfway

import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { withCheckouts } from './worktree.ts';

// A repository with two commits, `one` holding "1" in file.txt and `main` holding "2"
function twoCommits(): string {
  const repo = createRepo();
  writeFileSync(join(repo, 'file.txt'), '1');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'one');
  git(repo, 'tag', 'one');
  writeFileSync(join(repo, 'file.txt'), '2');
  git(repo, 'commit', '-q', '-am', 'two');
  return repo;
}

// The worktrees git lists for a repository, the repository's own included
function listed(repo: string): string[] {
  return git(repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '));
}

describe('withCheckouts', () => {
  test('checks out each ref in a folder of its own, detached, and removes them after', async () => {
    const repo = twoCommits();
    const seen: string[] = [];

    const done = await withCheckouts(repo, ['one', 'main'], gitEnvironment(), async (folders) => {
      seen.push(...folders);
      return folders.map((folder) => readFileSync(join(folder, 'file.txt'), 'utf8'));
    });

    expect(done).toEqual({ result: ['1', '2'] });
    expect(seen).toHaveLength(2);
    expect(existsSync(dirname(seen[0] ?? ''))).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
    expect(git(repo, 'branch', '--list').trim()).toBe('* main');
  });

  test('removes the checkouts when the work throws, and throws what it threw', async () => {
    const repo = twoCommits();
    const seen: string[] = [];

    const run = withCheckouts(repo, ['one'], gitEnvironment(), async (folders) => {
      seen.push(...folders);
      throw new Error('boom');
    });

    await expect(run).rejects.toThrow('boom');
    expect(existsSync(dirname(seen[0] ?? ''))).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test('says a ref that names no commit is missing, and makes no checkout', async () => {
    const repo = twoCommits();
    let ran = false;

    const done = await withCheckouts(repo, ['one', 'nope'], gitEnvironment(), async () => {
      ran = true;
    });

    expect(done).toEqual({ problem: { kind: 'missing', ref: 'nope' } });
    expect(ran).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test('says a ref that looks like an option is missing', async () => {
    const repo = twoCommits();

    const done = await withCheckouts(repo, ['--all'], gitEnvironment(), async () => {});

    expect(done).toEqual({ problem: { kind: 'missing', ref: '--all' } });
  });

  test('says a folder that is no repository failed, in git’s words', async () => {
    const folder = tempFolder();

    const done = await withCheckouts(folder, ['main'], gitEnvironment(), async () => {});

    expect(done).toEqual({
      problem: { kind: 'failed', message: expect.stringMatching(/not a git repository/) }
    });
  });

  test('says there is no git when the PATH holds none, and makes no checkout', async () => {
    const repo = twoCommits();

    const done = await withCheckouts(
      repo,
      ['main'],
      { ...gitEnvironment(), PATH: tempFolder() },
      async () => {}
    );

    expect(done).toEqual({ problem: { kind: 'no_git' } });
  });

  test('checks out a commit by its full hash and an annotated tag by the commit it names', async () => {
    const repo = twoCommits();
    git(repo, 'tag', '-a', 'v1', '-m', 'the first', 'one');
    const hash = git(repo, 'rev-parse', 'main~1').trim();

    const done = await withCheckouts(repo, [hash, 'v1'], gitEnvironment(), async (folders) =>
      folders.map((folder) => readFileSync(join(folder, 'file.txt'), 'utf8'))
    );

    expect(done).toEqual({ result: ['1', '1'] });
  });

  test('says a ref that names a tree, not a commit, is missing', async () => {
    const repo = twoCommits();

    const done = await withCheckouts(repo, ['main^{tree}'], gitEnvironment(), async () => {});

    expect(done).toEqual({ problem: { kind: 'missing', ref: 'main^{tree}' } });
  });

  test('removes the first checkout when the second fails, and makes the work not run', async () => {
    // 1. A repository whose second commit's file is gone from its objects: the commit resolves,
    // its checkout fails
    const repo = twoCommits();
    const blob = git(repo, 'rev-parse', 'main:file.txt').trim();
    rmSync(join(repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));

    // 2. The checkouts made in a folder of this test's own, so what is left is seen
    const temporary = tempFolder();
    let ran = false;

    const done = await withCheckouts(
      repo,
      ['one', 'main'],
      gitEnvironment(),
      async () => {
        ran = true;
      },
      temporary
    );

    // 3. A failure in git's words, and nothing left: no worktree, no folder
    expect(done).toEqual({
      problem: { kind: 'failed', message: expect.stringMatching(/unable to read|Could not reset/) }
    });
    expect(ran).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
    expect(readdirSync(temporary)).toEqual([]);
  });
});
