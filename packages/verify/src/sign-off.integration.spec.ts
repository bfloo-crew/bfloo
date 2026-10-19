// The sign-off check, .husky/checks/sign-off.sh, on ranges of commits in a throwaway repository:
// signed, unsigned, merged and reverted commits, and a range git can't resolve

import { beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git } from '@bfloo/test-harness';

import { type CheckRun, runCheck } from './test/checks.ts';

// The trailer a signed-off commit carries
const SIGNED = 'Signed-off-by: Test Author <test@example.com>';

// What the check gives when it passes: exit code 0, and nothing printed
const PASSED: CheckRun = { exitCode: 0, output: '' };

// What the check prints when it refuses commits, each as `<short hash> <subject>`
function refused(...commits: string[]): CheckRun {
  return {
    exitCode: 1,
    output:
      'x These commits have no Signed-off-by line:\n' +
      commits.map((commit) => `  ${commit}\n`).join('') +
      '\n' +
      '  Sign them off: git rebase --signoff <base>, then push the branch again\n' +
      '  Why:           CONTRIBUTING.md, Sign-off\n'
  };
}

// The test's repository, set before each test
let repo = '';

// The commit the range starts after
let base = '';

// How many commits the test has made, so each changes a file of its own
let changes = 0;

// A repository with one commit, the base the range starts after
beforeEach(() => {
  repo = createRepo();
  changes = 0;
  writeFileSync(join(repo, 'base.txt'), 'base\n');
  git(repo, 'add', 'base.txt');
  git(repo, 'commit', '--quiet', '--message', `chore: base\n\n${SIGNED}`);
  base = git(repo, 'rev-parse', 'HEAD').trim();
});

// Adds a commit with this message on top, and returns its short hash. Each commit writes a file of
// its own, so branches merge without conflicts
function commit(message: string): string {
  changes += 1;
  writeFileSync(join(repo, `change-${changes}.txt`), `${message}\n`);
  git(repo, 'add', `change-${changes}.txt`);
  git(repo, 'commit', '--quiet', '--cleanup=verbatim', '--message', message);
  return git(repo, 'rev-parse', '--short', 'HEAD').trim();
}

// A feature branch that merged main after main moved on with a commit of its own, unsigned, as a
// squash-merged commit on main is. Returns that commit's short hash
function branchThatMergedMain(): string {
  git(repo, 'switch', '--quiet', '--create', 'feature');
  commit(`fix: feature\n\n${SIGNED}`);
  git(repo, 'switch', '--quiet', 'main');
  const onMain = commit('fix: squashed on main');
  git(repo, 'switch', '--quiet', 'feature');
  git(repo, 'merge', '--quiet', '--no-edit', 'main');
  return onMain;
}

describe('sign-off.sh', () => {
  test.each([
    { form: 'a sign-off', message: `fix: a\n\n${SIGNED}` },
    { form: 'a sign-off with Windows line endings', message: `fix: a\r\n\r\n${SIGNED}\r\n` },
    { form: 'a sign-off with a trailing space', message: `fix: a\n\n${SIGNED} ` },
    { form: 'a sign-off in the middle of the body', message: `fix: a\n\n${SIGNED}\n\nMore words.` }
  ])('passes a commit with $form', ({ message }) => {
    commit(message);

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(PASSED);
  });

  // A byte that isn't UTF-8 (Latin-1's é) must not cut the message short before its sign-off.
  // `git commit` would turn the byte into UTF-8, so the commit is written byte for byte instead
  test('passes a signed message that holds a byte that is not UTF-8', () => {
    writeFileSync(join(repo, 'latin1.txt'), 'x\n');
    git(repo, 'add', 'latin1.txt');
    const tree = git(repo, 'write-tree').trim();
    const person = 'Test Author <test@example.com> 1700000000 +0000';
    writeFileSync(
      join(repo, 'commit.bin'),
      Buffer.concat([
        Buffer.from(`tree ${tree}\nparent ${base}\nauthor ${person}\ncommitter ${person}\n\n`),
        Buffer.from('fix: caf'),
        Buffer.from([0xe9]),
        Buffer.from(`\n\n${SIGNED}\n`)
      ])
    );
    const written = git(repo, 'hash-object', '-t', 'commit', '-w', '--literally', 'commit.bin');
    git(repo, 'update-ref', 'HEAD', written.trim());

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(PASSED);
  });

  test('passes a revert that git revert wrote', () => {
    commit(`fix: a\n\n${SIGNED}`);
    git(repo, 'revert', '--no-edit', 'HEAD');

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(PASSED);
  });

  test.each([
    { form: 'no sign-off', message: 'fix: a', subject: 'fix: a' },
    {
      form: 'a sign-off without an email',
      message: 'fix: a\n\nSigned-off-by: Test Author <test>',
      subject: 'fix: a'
    },
    {
      form: 'a sign-off only in the subject',
      message: `fix: a ${SIGNED}`,
      subject: `fix: a ${SIGNED}`
    }
  ])('refuses a commit with $form, and names it', ({ message, subject }) => {
    const sha = commit(message);

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(refused(`${sha} ${subject}`));
  });

  test('refuses one unsigned commit among signed ones, and names only it', () => {
    commit(`fix: a\n\n${SIGNED}`);
    const unsigned = commit('fix: b');
    commit(`fix: c\n\n${SIGNED}`);

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(refused(`${unsigned} fix: b`));
  });

  test('passes a real merge, which Git writes without a sign-off', () => {
    git(repo, 'switch', '--quiet', '--create', 'side');
    commit(`fix: side\n\n${SIGNED}`);
    git(repo, 'switch', '--quiet', 'main');
    commit(`fix: main\n\n${SIGNED}`);
    git(repo, 'merge', '--quiet', '--no-edit', 'side');

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(PASSED);
  });

  test.each([
    { start: 'Merge', message: 'Merge in the pending fixes' },
    { start: 'Revert', message: 'Revert the pending fixes' }
  ])('refuses an ordinary commit whose subject only starts with $start', ({ message }) => {
    const sha = commit(message);

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(refused(`${sha} ${message}`));
  });

  // The common case of a branch behind main: main's newer commits aren't the branch's business
  test('passes a branch that main has moved past', () => {
    git(repo, 'switch', '--quiet', '--create', 'behind');
    commit(`fix: behind\n\n${SIGNED}`);
    git(repo, 'switch', '--quiet', 'main');
    commit('fix: squashed on main');
    git(repo, 'switch', '--quiet', 'behind');

    expect(runCheck('sign-off.sh', repo, 'main', 'HEAD')).toEqual(PASSED);
  });

  // main's own commits carry no sign-off. Judged against main as it is now, as CI passes it, the
  // ones the branch merged don't count
  test("doesn't count main's commits that a branch merged, judged against main as it is now", () => {
    branchThatMergedMain();

    expect(runCheck('sign-off.sh', repo, 'main', 'HEAD')).toEqual(PASSED);
  });

  // The positive control for the test above: against the base main had before, they would count
  test("counts main's commits that a branch merged, judged against main's earlier base", () => {
    const onMain = branchThatMergedMain();

    expect(runCheck('sign-off.sh', repo, base, 'HEAD')).toEqual(
      refused(`${onMain} fix: squashed on main`)
    );
  });

  test('passes an empty range', () => {
    expect(runCheck('sign-off.sh', repo, base, base)).toEqual(PASSED);
  });

  test('fails on a range git cannot resolve, rather than finding no commits', () => {
    const run = runCheck('sign-off.sh', repo, 'no-such-ref', 'HEAD');

    // What follows is git's own wording; that it is git's error, and no refusal, is the point
    expect(run.exitCode).toBe(1);
    expect(run.output).toStartWith('fatal: ');
  });

  test.each([
    { call: 'an empty base', args: ['', 'HEAD'] },
    { call: 'an empty head', args: ['HEAD', ''] },
    { call: 'one argument', args: ['HEAD'] },
    { call: 'three arguments', args: ['HEAD', 'HEAD', 'HEAD'] }
  ])('refuses $call', ({ args }) => {
    expect(runCheck('sign-off.sh', repo, ...args)).toEqual({
      exitCode: 2,
      output: 'x Usage: sh .husky/checks/sign-off.sh <base> <head>\n'
    });
  });
});
