// The pre-push hook's choice, .husky/checks/push-skips-verify.sh, on the lines git gives the hook in
// a throwaway repository whose `origin/main` is set by hand: tags of commits main holds, tags of
// commits it lacks, branches, deletions and a wrong call; then the hook itself, which skips the
// checks for a tag on main and starts them for a branch

import { beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment } from '@bfloo/test-harness';

import { type CheckRun, ROOT, runCheckWithInput } from './test/checks.ts';

// A sha of zeros, which git gives for a ref the push deletes
const ZERO = '0'.repeat(40);

// The line the check prints when it skips the checks for tags, pushed to `origin`
const SKIPPED =
  '– Tags of commits origin/main holds, which passed the checks in their pull requests: verify skipped\n';

// What the check gives when the push may skip the checks for tags
const SKIPS: CheckRun = { exitCode: 0, output: SKIPPED };

// What the check gives when the checks run: exit code 1, and nothing printed
const RUNS: CheckRun = { exitCode: 1, output: '' };

// The test's repository, set before each test
let repo = '';

// The commits on `origin/main`, oldest first
let onMain: string[] = [];

// A commit made after `origin/main`, which main lacks
let ahead = '';

// A repository with two commits on `origin/main` and a third, local one on top
beforeEach(() => {
  repo = createRepo();
  onMain = [commit('one'), commit('two')];
  git(repo, 'update-ref', 'refs/remotes/origin/main', onMain[1] ?? '');
  ahead = commit('three');
});

// Adds a commit that writes a file of its own, and returns its full hash
function commit(name: string): string {
  writeFileSync(join(repo, `${name}.txt`), `${name}\n`);
  git(repo, 'add', `${name}.txt`);
  git(repo, 'commit', '--quiet', '--message', `chore: ${name}`);
  return git(repo, 'rev-parse', 'HEAD').trim();
}

// One of git's pre-push lines: the local ref, its sha, the remote ref and the remote's sha
function line(localRef: string, sha: string, remoteRef: string = localRef): string {
  return `${localRef} ${sha} ${remoteRef} ${ZERO}\n`;
}

// Tags a commit, lightweight or annotated, and returns the sha git would push for the tag
function tag(name: string, target: string, annotated = false): string {
  git(repo, 'tag', ...(annotated ? ['--annotate', '--message', name] : []), name, target);
  return git(repo, 'rev-parse', `refs/tags/${name}`).trim();
}

// The check run on these lines, for a push to `origin` unless another remote is given
function check(input: string, remote = 'origin'): CheckRun {
  return runCheckWithInput('push-skips-verify.sh', repo, input, remote);
}

describe('push-skips-verify.sh', () => {
  test("skips the checks for a tag of main's head", () => {
    const sha = tag('v1.0.0', onMain[1] ?? '');

    expect(check(line('refs/tags/v1.0.0', sha))).toEqual(SKIPS);
  });

  test('skips them for an annotated tag of an older commit on main, peeled to its commit', () => {
    const sha = tag('v1.0.0-rc.1', onMain[0] ?? '', true);

    expect(check(line('refs/tags/v1.0.0-rc.1', sha))).toEqual(SKIPS);
  });

  test('skips them for two tags on main and a deletion together', () => {
    const input =
      line('refs/tags/v1.0.0', tag('v1.0.0', onMain[1] ?? '', true)) +
      line('refs/tags/v0.9.0', tag('v0.9.0', onMain[0] ?? '')) +
      line('(delete)', ZERO, 'refs/heads/old');

    expect(check(input)).toEqual(SKIPS);
  });

  test('runs them for a tag of a commit main lacks', () => {
    const sha = tag('v1.0.0-rc.2', ahead, true);

    expect(check(line('refs/tags/v1.0.0-rc.2', sha))).toEqual(RUNS);
  });

  test('runs them for a tag on main pushed with one main lacks', () => {
    const input =
      line('refs/tags/v1.0.0', tag('v1.0.0', onMain[1] ?? '')) +
      line('refs/tags/v1.1.0', tag('v1.1.0', ahead));

    expect(check(input)).toEqual(RUNS);
  });

  test('runs them for a branch, even one main already holds', () => {
    expect(check(line('refs/heads/main', onMain[1] ?? ''))).toEqual(RUNS);
  });

  test('runs them for a tag on main pushed with a branch', () => {
    const input =
      line('refs/tags/v1.0.0', tag('v1.0.0', onMain[1] ?? '')) + line('refs/heads/fix', ahead);

    expect(check(input)).toEqual(RUNS);
  });

  test('runs them for a tag of a tree, which names no commit', () => {
    const tree = git(repo, 'rev-parse', `${onMain[1] ?? ''}^{tree}`).trim();
    git(repo, 'tag', 'tree-tag', tree);

    expect(check(line('refs/tags/tree-tag', tree))).toEqual(RUNS);
  });

  test('runs them for a tag pushed to a remote this clone has no main of', () => {
    const sha = tag('v1.0.0', onMain[1] ?? '');

    expect(check(line('refs/tags/v1.0.0', sha), 'upstream')).toEqual(RUNS);
  });

  test('runs them for a tag pushed to an address rather than a remote', () => {
    const sha = tag('v1.0.0', onMain[1] ?? '');

    expect(check(line('refs/tags/v1.0.0', sha), 'git@github.com:example/example.git')).toEqual(
      RUNS
    );
  });

  test('skips them, saying nothing, for a push that only deletes', () => {
    const input = line('(delete)', ZERO, 'refs/heads/old') + line('(delete)', ZERO, 'refs/tags/x');

    expect(check(input)).toEqual({ exitCode: 0, output: '' });
  });

  test('refuses a call without the remote', () => {
    expect(runCheckWithInput('push-skips-verify.sh', repo, '')).toEqual({
      exitCode: 2,
      output: "x Usage: sh .husky/checks/push-skips-verify.sh <remote> < <git's pre-push lines>\n"
    });
  });
});

// The pre-push hook run as git runs it, with the remote's name and address and the refs on its
// standard input
function runHook(input: string): CheckRun {
  const run = Bun.spawnSync(
    ['sh', join(ROOT, '.husky', 'pre-push'), 'origin', 'git@github.com:example/example.git'],
    { cwd: repo, env: gitEnvironment(), stdin: Buffer.from(input) }
  );
  return { exitCode: run.exitCode, output: `${run.stdout.toString()}${run.stderr.toString()}` };
}

describe('the pre-push hook', () => {
  test('skips verify for a tag of a commit on main, with the line that says so', () => {
    const sha = tag('v1.0.0', onMain[1] ?? '', true);

    expect(runHook(line('refs/tags/v1.0.0', sha))).toEqual(SKIPS);
  });

  test('starts verify for a branch, which this repository has no script for', () => {
    const run = runHook(line('refs/heads/main', ahead));

    expect(run.exitCode).not.toBe(0);
    expect(run.output).toContain('verify');
  });
});
