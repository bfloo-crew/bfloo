// `runOf` in a real repository: the submodules whose commit moved between the replay's two commits
// are in the run's facts, beside the rest of them (as of 2026-11-30)

import { describe, expect, test } from 'bun:test';

import { createRepo, git, gitEnvironment } from '@bfloo/test-harness';

import { runOf } from './run-facts.ts';

// Commits the repository with a submodule at `lib`, at the commit of the digit given: the commit
function commitLib(repo: string, digit: string): string {
  git(repo, 'update-index', '--add', '--cacheinfo', `160000,${digit.repeat(40)},lib`);
  git(repo, 'commit', '-q', '--allow-empty', '-m', digit);
  return git(repo, 'rev-parse', 'HEAD').trim();
}

describe('runOf, in a repository', () => {
  test('lists the submodules whose commit moved between the base and the head', () => {
    const repo = createRepo();
    const base = commitLib(repo, '1');
    const head = commitLib(repo, '2');

    const run = runOf({
      expected: { major: 16, because: { found: 'default' } },
      replayed: { image: null },
      root: repo,
      base,
      head,
      shell: gitEnvironment()
    });

    expect(run.submodulesMoved).toEqual(['lib']);
  });
});
