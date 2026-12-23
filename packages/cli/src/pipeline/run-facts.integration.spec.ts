// `runOf` in a real repository: the submodules whose commit moved between the replay's two commits
// are in the run's facts, beside the rest of them (as of 2026-11-30), and so is whether a migration
// file changed between them (as of 2026-12-04), and which of the base's the head removed or edited
// (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
      replayed: { image: null, baseTakenAsEmpty: false },
      root: repo,
      base,
      head,
      shell: gitEnvironment()
    });

    expect(run.submodulesMoved).toEqual(['lib']);
    expect(run.migrationFilesChanged).toBe(false);
  });

  test('says whether a migration file changed between the base and the head', () => {
    const repo = createRepo();
    writeFileSync(join(repo, 'README.md'), 'one');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');
    const base = git(repo, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(repo, 'README.md'), 'two');
    git(repo, 'commit', '-q', '-a', '-m', 'two');
    const readmeOnly = git(repo, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(repo, 'view.sql'), 'CREATE VIEW v AS SELECT 1;');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'three');
    const withView = git(repo, 'rev-parse', 'HEAD').trim();
    const runTo = (head: string) =>
      runOf({
        expected: { major: 16, because: { found: 'default' } },
        replayed: { image: null, baseTakenAsEmpty: false },
        root: repo,
        base,
        head,
        shell: gitEnvironment()
      });

    expect(runTo(readmeOnly).migrationFilesChanged).toBe(false);
    expect(runTo(withView).migrationFilesChanged).toBe(true);
  });

  test('lists the migrations of the base that the head removed and those it edited', () => {
    const repo = createRepo();
    writeFileSync(join(repo, '001_init.sql'), 'one');
    writeFileSync(join(repo, '002_drop.sql'), 'two');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');
    const base = git(repo, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(repo, '001_init.sql'), 'one, edited');
    rmSync(join(repo, '002_drop.sql'));
    git(repo, 'commit', '-q', '-a', '-m', 'two');

    const run = runOf({
      expected: { major: 16, because: { found: 'default' } },
      replayed: { image: null, baseTakenAsEmpty: false },
      root: repo,
      base,
      head: git(repo, 'rev-parse', 'HEAD').trim(),
      shell: gitEnvironment()
    });

    expect(run.migrationsRemoved).toEqual(['002_drop.sql']);
    expect(run.migrationsEdited).toEqual(['001_init.sql']);
  });
});
