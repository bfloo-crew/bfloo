// `gitPath`: what git says of a file in throwaway repositories: outside one, tracked or not, and
// which rule ignores it, shared or only on this machine

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { gitPath } from './git.ts';

// A repository whose files hold these texts, by their paths from its root
function repoWith(files: Readonly<Record<string, string>>): string {
  const repo = createRepo();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  return repo;
}

describe('gitPath', () => {
  test('says a file no rule ignores is neither ignored nor tracked', () => {
    const repo = repoWith({ '.env': 'A=1\n' });

    expect(gitPath(repo, '.env', gitEnvironment())).toEqual({
      found: 'path',
      root: repo,
      tracked: false
    });
  });

  test("names the .gitignore rule that ignores a file, as shared with the repository's clones", () => {
    const repo = repoWith({ '.gitignore': 'node_modules\n.env*\n' });

    expect(gitPath(repo, '.env.local', gitEnvironment())).toMatchObject({
      ignoredBy: { source: '.gitignore', line: 2, pattern: '.env*', shared: true }
    });
  });

  test("finds a project folder's own .gitignore, named from the repository's root", () => {
    const repo = repoWith({ 'apps/api/.gitignore': '.env.local\n' });

    expect(gitPath(join(repo, 'apps/api'), '.env.local', gitEnvironment())).toEqual({
      found: 'path',
      root: repo,
      tracked: false,
      ignoredBy: { source: 'apps/api/.gitignore', line: 1, pattern: '.env.local', shared: true }
    });
  });

  test('says a rule in .git/info/exclude ignores a file on this machine only', () => {
    const repo = repoWith({ '.git/info/exclude': '.env\n' });

    expect(gitPath(repo, '.env', gitEnvironment())).toMatchObject({
      ignoredBy: { source: '.git/info/exclude', shared: false }
    });
  });

  test('says a file a `!` rule takes back is not ignored', () => {
    const repo = repoWith({ '.gitignore': '.env*\n!.env.example\n' });

    expect(gitPath(repo, '.env.example', gitEnvironment())).not.toHaveProperty('ignoredBy');
  });

  test('says a file committed before a rule ignored it is tracked, and names the rule', () => {
    const repo = repoWith({ '.env': 'A=1\n' });
    git(repo, 'add', '.env');
    git(repo, 'commit', '--quiet', '--message', 'Add .env');
    writeFileSync(join(repo, '.gitignore'), '.env\n');

    expect(gitPath(repo, '.env', gitEnvironment())).toMatchObject({
      tracked: true,
      ignoredBy: { pattern: '.env' }
    });
  });

  test('takes the path literally when asking whether it is tracked', () => {
    const repo = repoWith({ 'a.env': 'A=1\n' });
    git(repo, 'add', 'a.env');

    expect(gitPath(repo, '*.env', gitEnvironment())).toMatchObject({ tracked: false });
  });

  test('says a folder outside any repository is outside', () => {
    expect(gitPath(tempFolder(), '.env', gitEnvironment())).toEqual({ found: 'outside' });
  });

  test('says git is missing when no git is on the PATH', () => {
    // An empty folder as the whole PATH: no git to find
    expect(gitPath(tempFolder(), '.env', { PATH: tempFolder() })).toEqual({ found: 'no_git' });
  });

  test("says what git said when it can't answer, as inside .git", () => {
    const repo = createRepo();

    expect(gitPath(join(repo, '.git'), '.env', gitEnvironment())).toEqual({
      found: 'unreadable',
      message: expect.stringContaining('work tree')
    });
  });

  test("says a .git file that points nowhere can't be answered, not that there is no repository", () => {
    const folder = tempFolder();
    writeFileSync(join(folder, '.git'), 'gitdir: /nowhere/at/all\n');

    expect(gitPath(folder, '.env', gitEnvironment())).toMatchObject({ found: 'unreadable' });
  });

  test("keeps a root whose folder's name ends with a space", () => {
    const repo = repoWith({ 'trail /.gitkeep': '' });
    git(join(repo, 'trail '), 'init', '--quiet');

    expect(gitPath(join(repo, 'trail '), '.env', gitEnvironment())).toMatchObject({
      root: join(repo, 'trail ')
    });
  });

  test("answers of the folder's own repository when GIT_DIR names another, as in a git hook", () => {
    const repo = createRepo();
    const other = repoWith({ '.env': 'A=1\n' });
    git(other, 'add', '.env');

    expect(
      gitPath(repo, '.env', { ...gitEnvironment(), GIT_DIR: join(other, '.git') })
    ).toMatchObject({ root: repo, tracked: false });
  });
});
