// `headNameOf`: the name a head is shown by in a review, in real repositories: the branch for a
// head given as `HEAD`, the ref as typed for anything else

import { describe, expect, test } from 'bun:test';

import { createRepo, git, gitEnvironment } from '@bfloo/test-harness';

import { headNameOf } from './repository.ts';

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
