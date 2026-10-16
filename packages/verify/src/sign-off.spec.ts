// Packages
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Project
import { createRepo, git, runCheck } from './test/git-repo.ts';

const SIGNED = 'Signed-off-by: Test Author <test@example.com>';

let repo = '';
let base = '';

// A repository with one commit, the base the range starts after
beforeEach(() => {
  repo = createRepo();
  writeFileSync(join(repo, 'base.txt'), 'base\n');
  git(repo, 'add', 'base.txt');
  git(repo, 'commit', '--quiet', '--message', `chore: base\n\n${SIGNED}`);
  base = git(repo, 'rev-parse', 'HEAD').trim();
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

let changes = 0;

// Adds a commit with this message on top, and returns its short hash. Each commit writes a file of
// its own, so branches merge without conflicts
function commit(message: string): string {
  changes += 1;
  writeFileSync(join(repo, `change-${changes}.txt`), `${message}\n`);
  git(repo, 'add', `change-${changes}.txt`);
  git(repo, 'commit', '--quiet', '--cleanup=verbatim', '--message', message);
  return git(repo, 'rev-parse', '--short', 'HEAD').trim();
}

describe('sign-off.sh', () => {
  test.each([
    ['a sign-off', `fix: a\n\n${SIGNED}`],
    ['a sign-off with Windows line endings', `fix: a\r\n\r\n${SIGNED}\r\n`],
    ['a sign-off with a trailing space', `fix: a\n\n${SIGNED} `],
    ['a sign-off in the middle of the body', `fix: a\n\n${SIGNED}\n\nMore words.`]
  ])('passes a commit with %s', (_name, message) => {
    commit(message);

    expect(runCheck('sign-off.sh', repo, base, 'HEAD').exitCode).toBe(0);
  });

  // A byte that isn't UTF-8 (Latin-1's é) must not cut the message short before its sign-off
  test('passes a signed message that holds a byte that is not UTF-8', () => {
    const file = join(repo, 'message.txt');
    const latin1 = [Buffer.from('fix: caf'), Buffer.from([0xe9]), Buffer.from(`\n\n${SIGNED}\n`)];
    writeFileSync(file, Buffer.concat(latin1));
    writeFileSync(join(repo, 'latin1.txt'), 'x\n');
    git(repo, 'add', 'latin1.txt');
    git(repo, 'commit', '--quiet', '--cleanup=verbatim', '--file', file);

    expect(runCheck('sign-off.sh', repo, base, 'HEAD').exitCode).toBe(0);
  });

  test('passes a revert that git revert wrote', () => {
    commit(`fix: a\n\n${SIGNED}`);
    git(repo, 'revert', '--no-edit', 'HEAD');

    expect(runCheck('sign-off.sh', repo, base, 'HEAD').exitCode).toBe(0);
  });

  test.each([
    ['no sign-off', 'fix: a'],
    ['a sign-off without an email', 'fix: a\n\nSigned-off-by: Test Author <test>'],
    ['a sign-off only in the subject', `fix: a ${SIGNED}`]
  ])('refuses a commit with %s, and names it', (_name, message) => {
    const sha = commit(message);

    const { exitCode, output } = runCheck('sign-off.sh', repo, base, 'HEAD');

    expect(exitCode).toBe(1);
    expect(output).toContain(`${sha} fix: a`);
  });

  test('refuses one unsigned commit among signed ones', () => {
    commit(`fix: a\n\n${SIGNED}`);
    const unsigned = commit('fix: b');
    commit(`fix: c\n\n${SIGNED}`);

    const { exitCode, output } = runCheck('sign-off.sh', repo, base, 'HEAD');

    expect(exitCode).toBe(1);
    expect(output).toContain(`${unsigned} fix: b`);
    expect(output).not.toContain('fix: a');
  });

  test('passes a real merge, which Git writes without a sign-off', () => {
    git(repo, 'switch', '--quiet', '--create', 'side');
    commit(`fix: side\n\n${SIGNED}`);
    git(repo, 'switch', '--quiet', 'main');
    commit(`fix: main\n\n${SIGNED}`);
    git(repo, 'merge', '--quiet', '--no-edit', 'side');

    expect(runCheck('sign-off.sh', repo, base, 'HEAD').exitCode).toBe(0);
  });

  test.each([
    ['only starts with Merge', 'Merge in the pending fixes'],
    ['only starts with Revert', 'Revert the pending fixes']
  ])('refuses an ordinary commit whose subject %s', (_name, message) => {
    const sha = commit(message);

    const { exitCode, output } = runCheck('sign-off.sh', repo, base, 'HEAD');

    expect(exitCode).toBe(1);
    expect(output).toContain(`${sha} ${message}`);
  });

  // The common case of a branch behind main: main's newer commits aren't the branch's business
  test('passes a branch that main has moved past', () => {
    git(repo, 'switch', '--quiet', '--create', 'behind');
    commit(`fix: behind\n\n${SIGNED}`);
    git(repo, 'switch', '--quiet', 'main');
    commit('fix: squashed on main');
    git(repo, 'switch', '--quiet', 'behind');

    expect(runCheck('sign-off.sh', repo, 'main', 'HEAD').exitCode).toBe(0);
  });

  // main's own commits carry no sign-off. Judged against main as it is now, as CI passes it, the
  // ones the branch merged don't count; against the base main had before, they would
  test("judges against main as it is now, so main's commits the branch merged don't count", () => {
    git(repo, 'switch', '--quiet', '--create', 'feature');
    commit(`fix: feature\n\n${SIGNED}`);
    git(repo, 'switch', '--quiet', 'main');
    commit('fix: squashed on main');
    git(repo, 'switch', '--quiet', 'feature');
    git(repo, 'merge', '--quiet', '--no-edit', 'main');

    expect(runCheck('sign-off.sh', repo, 'main', 'HEAD').exitCode).toBe(0);
    expect(runCheck('sign-off.sh', repo, base, 'HEAD').exitCode).toBe(1);
  });

  test('passes an empty range', () => {
    expect(runCheck('sign-off.sh', repo, base, base).exitCode).toBe(0);
  });

  test('fails on a range git cannot resolve, rather than finding no commits', () => {
    expect(runCheck('sign-off.sh', repo, 'no-such-ref', 'HEAD').exitCode).toBe(1);
  });

  test.each([
    ['an empty base', ['', 'HEAD']],
    ['an empty head', ['HEAD', '']],
    ['one argument', ['HEAD']],
    ['three arguments', ['HEAD', 'HEAD', 'HEAD']]
  ])('refuses %s', (_name, args) => {
    expect(runCheck('sign-off.sh', repo, ...args).exitCode).toBe(2);
  });
});
