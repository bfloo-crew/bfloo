// `headNameOf`: the name a head is shown by in a review, in real repositories: the branch for a
// head given as `HEAD`, the ref as typed for anything else; `repositoryOf`, `commitsOf` and
// `branchPointOf`: the problems of a folder in no repository (or with a `.git` that points
// nowhere), a ref that names no commit and two commits with nothing in common, in real
// repositories, shallow clones included

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { branchPointOf, commitsOf, headNameOf, repositoryOf } from './repository.ts';
import type { RunProblem } from './types.ts';

// The problem a lookup gave; fails when it gave none
function problemOf(found: object): RunProblem {
  const problem: unknown = 'problem' in found ? found.problem : undefined;
  if (!isRunProblem(problem)) throw new Error('Expected a problem.');
  return problem;
}

// Whether a value is a problem of a run: it says what failed and what to do
function isRunProblem(value: unknown): value is RunProblem {
  return typeof value === 'object' && value !== null && 'what' in value && 'next' in value;
}

// A repository with two commits on `main`, and a shallow clone of it with only the newest
function shallowClone(): string {
  const repo = createRepo();
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'second');
  const clone = join(tempFolder(), 'clone');
  git(tempFolder(), 'clone', '-q', '--depth', '1', `file://${repo}`, clone);
  return clone;
}

describe('headNameOf', () => {
  test('shows the current branch for a head given as HEAD', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '-c', 'drop-nickname');

    expect(headNameOf(repo, 'HEAD', gitEnvironment())).toBe('drop-nickname');
  });

  test('keeps HEAD when it is detached', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '--detach');

    expect(headNameOf(repo, 'HEAD', gitEnvironment())).toBe('HEAD');
  });

  test('keeps any other ref as typed, even when it is the branch HEAD is on', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '-c', 'drop-nickname');

    expect(headNameOf(repo, 'drop-nickname', gitEnvironment())).toBe('drop-nickname');
    expect(headNameOf(repo, 'HEAD~1', gitEnvironment())).toBe('HEAD~1');
    expect(headNameOf(repo, 'main', gitEnvironment())).toBe('main');
  });
});

describe('repositoryOf', () => {
  test('gives the root of the repository the folder is in', () => {
    const repo = createRepo();

    expect(repositoryOf(repo, gitEnvironment())).toEqual({ root: repo });
  });

  test('says a folder in no repository is in none, with the folder as shown from where bfloo runs', () => {
    const problem = problemOf(repositoryOf(tempFolder(), gitEnvironment()));

    expect(plain(problem.what)).toBe('this folder is in no git repository');
    expect(problem.fields).toEqual([{ label: 'folder', value: [{ text: '.', style: 'path' }] }]);
    expect(plain(problem.next)).toBe('run it inside the repository of the migrations.');
  });

  test('says a .git file that points to a folder that is gone is that, not git’s `(null)`', () => {
    // A worktree whose repository was removed: its `.git` file names a folder that does not exist
    const folder = tempFolder();
    writeFileSync(join(folder, '.git'), `gitdir: ${join(folder, 'gone')}\n`);

    const problem = problemOf(repositoryOf(folder, gitEnvironment()));

    expect(plain(problem.what)).toBe('the .git here points to a folder that does not exist');
    expect(problem.fields).toEqual([{ label: 'folder', value: [{ text: '.', style: 'path' }] }]);
    expect(plain(problem.next)).toBe('fix or remove the .git file here.');
  });

  test('says a .git file with a relative path to a folder that is gone is that too', () => {
    // `../gone` from `holder` is a sibling of it, which the run's own folder never holds
    const holder = join(tempFolder(), 'holder');
    mkdirSync(holder);
    writeFileSync(join(holder, '.git'), 'gitdir: ../gone/.git/worktrees/x\n');

    const problem = problemOf(repositoryOf(holder, gitEnvironment()));

    expect(plain(problem.what)).toBe('the .git here points to a folder that does not exist');
  });

  test('gives git’s own words for a .git file with no gitdir line', () => {
    const folder = tempFolder();
    writeFileSync(join(folder, '.git'), 'nothing to see here\n');

    const problem = problemOf(repositoryOf(folder, gitEnvironment()));

    expect(plain(problem.what)).toBe('git could not say which repository this folder is in');
    expect(problem.fields?.map(({ label }) => label)).toEqual(['folder', 'why']);
  });

  test('says a .git file in a parent folder is there, naming where it is', () => {
    const parent = tempFolder();
    writeFileSync(join(parent, '.git'), `gitdir: ${join(parent, 'gone')}\n`);
    const child = join(parent, 'packages', 'db');
    mkdirSync(child, { recursive: true });

    const problem = problemOf(repositoryOf(child, gitEnvironment()));

    expect(plain(problem.what)).toBe(
      `the .git in ${join('..', '..')} points to a folder that does not exist`
    );
    expect(problem.fields).toEqual([
      { label: 'folder', value: [{ text: join('..', '..'), style: 'path' }] }
    ]);
    expect(plain(problem.next)).toBe(`fix or remove the .git file in ${join('..', '..')}.`);
  });

  test('gives git’s own words when the .git file points to a folder that exists', () => {
    // Not a repository, so git can't read it, but the folder is there
    const folder = tempFolder();
    mkdirSync(join(folder, 'real'));
    writeFileSync(join(folder, '.git'), `gitdir: ${join(folder, 'real')}\n`);

    const problem = problemOf(repositoryOf(folder, gitEnvironment()));

    expect(plain(problem.what)).toBe('git could not say which repository this folder is in');
    expect(problem.fields?.map(({ label }) => label)).toEqual(['folder', 'why']);
  });

  test('says there is no git when the PATH holds none, and to install it', () => {
    // An empty folder as the whole PATH: no git to find
    const problem = problemOf(repositoryOf(tempFolder(), { PATH: tempFolder() }));

    expect(plain(problem.what)).toBe('git could not be run');
    expect(plain(problem.next)).toBe('install git.');
  });
});

describe('commitsOf', () => {
  test('gives the full hash of each ref', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    const hash = git(repo, 'rev-parse', 'main').trim();

    expect(commitsOf(repo, { ref: 'main', option: 'base' }, 'HEAD', gitEnvironment())).toEqual({
      startCommit: hash,
      headCommit: hash
    });
  });

  test('says a start that names no commit by the option it was given in, whichever it is', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');

    const deployed = problemOf(
      commitsOf(repo, { ref: 'nope', option: 'deployed' }, 'HEAD', gitEnvironment())
    );

    expect(deployed.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['ref', 'nope'],
      ['option', '--deployed']
    ]);
  });

  test('names the ref that names no commit, with the option it was given in', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');

    const base = problemOf(
      commitsOf(repo, { ref: 'nope', option: 'base' }, 'HEAD', gitEnvironment())
    );
    const head = problemOf(
      commitsOf(repo, { ref: 'main', option: 'base' }, 'nada', gitEnvironment())
    );

    expect(plain(base.what)).toBe("'nope' names no commit here");
    expect(base.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['ref', 'nope'],
      ['option', '--base']
    ]);
    expect(head.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['ref', 'nada'],
      ['option', '--head']
    ]);
  });

  test('says where to look for the name in a repository with its whole history, no shallow fix', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');

    const problem = problemOf(
      commitsOf(repo, { ref: 'nope', option: 'base' }, 'HEAD', gitEnvironment())
    );

    expect(plain(problem.next)).toBe('git branch -a lists the branches, git log the commits.');
  });

  test('says to fetch the full history in a shallow clone', () => {
    const problem = problemOf(
      commitsOf(shallowClone(), { ref: 'HEAD~1', option: 'base' }, 'HEAD', gitEnvironment())
    );

    expect(plain(problem.next)).toBe(
      'in CI, fetch the full history (actions/checkout with fetch-depth: 0).'
    );
  });
});

describe('branchPointOf', () => {
  test('gives where the head left the base', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    const hash = git(repo, 'rev-parse', 'main').trim();
    const commits = { startCommit: hash, headCommit: hash };

    expect(branchPointOf(repo, { base: 'main', head: 'HEAD' }, commits, gitEnvironment())).toEqual({
      mergeBase: hash
    });
  });

  test('says two histories with nothing in common share no commit, naming both, no shallow fix', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '--orphan', 'other');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'unrelated');
    const commits = {
      startCommit: git(repo, 'rev-parse', 'main').trim(),
      headCommit: git(repo, 'rev-parse', 'other').trim()
    };

    const problem = problemOf(
      branchPointOf(repo, { base: 'main', head: 'other' }, commits, gitEnvironment())
    );

    expect(plain(problem.what)).toBe('main and other share no commit here');
    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['base', 'main'],
      ['head', 'other']
    ]);
    expect(plain(problem.next)).toBe('check that other was made from main.');
  });
});
