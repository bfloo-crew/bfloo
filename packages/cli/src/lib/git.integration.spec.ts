// `gitPath`: what git says of a file in throwaway repositories: outside one, tracked or not, and
// which rule ignores it, shared or only on this machine; `gitRoot`: a folder's repository; and
// `commitOf`: the commit a ref names; `mergeBaseOf`: where one commit branched off another;
// `isShallow`: whether a clone lacks history; `currentBranchOf`: the branch `HEAD` is on; and
// `showFile`: a file's text at a commit, and its absence told from a failure

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import {
  commitOf,
  currentBranchOf,
  gitPath,
  gitRoot,
  isShallow,
  mergeBaseOf,
  showFile
} from './git.ts';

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

describe('gitRoot', () => {
  test('finds the root of the repository a folder inside it is in', () => {
    const repo = repoWith({ 'apps/api/.gitkeep': '' });

    expect(gitRoot(join(repo, 'apps/api'), gitEnvironment())).toEqual({
      found: 'root',
      root: repo
    });
  });

  test('says a folder outside any repository is outside', () => {
    expect(gitRoot(tempFolder(), gitEnvironment())).toEqual({ found: 'outside' });
  });

  test("says a .git file that points nowhere can't be answered", () => {
    const folder = tempFolder();
    writeFileSync(join(folder, '.git'), 'gitdir: /nowhere/at/all\n');

    expect(gitRoot(folder, gitEnvironment())).toMatchObject({ found: 'unreadable' });
  });
});

describe('mergeBaseOf', () => {
  test('gives the commit where a branch left the other, not either tip', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '-c', 'topic');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'on topic');
    git(repo, 'switch', '-q', 'main');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'on main');
    const first = git(repo, 'rev-parse', 'main~1').trim();
    const main = git(repo, 'rev-parse', 'main').trim();
    const topic = git(repo, 'rev-parse', 'topic').trim();

    expect(mergeBaseOf(repo, main, topic, gitEnvironment())).toBe(first);
    expect(mergeBaseOf(repo, topic, main, gitEnvironment())).toBe(first);
  });

  test('gives the older commit when it is the other one’s ancestor', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'second');
    const first = git(repo, 'rev-parse', 'main~1').trim();

    expect(mergeBaseOf(repo, first, 'main', gitEnvironment())).toBe(first);
  });

  test('gives nothing for histories that share no commit', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '--orphan', 'other');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'unrelated');

    expect(mergeBaseOf(repo, 'main', 'other', gitEnvironment())).toBeUndefined();
  });

  test('gives nothing for a ref that names no commit, reads as an option, or outside a repository', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');

    expect(mergeBaseOf(repo, 'main', 'nowhere', gitEnvironment())).toBeUndefined();
    expect(mergeBaseOf(repo, '--all', 'main', gitEnvironment())).toBeUndefined();
    expect(mergeBaseOf(tempFolder(), 'main', 'main', gitEnvironment())).toBeUndefined();
  });
});

describe('isShallow', () => {
  test('says a full repository is not shallow', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');

    expect(isShallow(repo, gitEnvironment())).toBe(false);
  });

  test('says a clone of one commit of the history is shallow', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'second');
    const clone = join(tempFolder(), 'clone');
    git(tempFolder(), 'clone', '-q', '--depth', '1', `file://${repo}`, clone);

    expect(isShallow(clone, gitEnvironment())).toBe(true);
  });

  test('says a folder outside any repository is not shallow', () => {
    expect(isShallow(tempFolder(), gitEnvironment())).toBe(false);
  });
});

describe('currentBranchOf', () => {
  test('gives the short name of the branch HEAD is on, slashes kept', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '-c', 'feat/orders');

    expect(currentBranchOf(repo, gitEnvironment())).toBe('feat/orders');
  });

  test('gives the bare name when a tag has the branch name too', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '-c', 'orders');
    git(repo, 'tag', 'orders');

    expect(currentBranchOf(repo, gitEnvironment())).toBe('orders');
  });

  test('gives nothing when HEAD is detached', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'switch', '-q', '--detach');

    expect(currentBranchOf(repo, gitEnvironment())).toBeUndefined();
  });

  test('gives nothing outside a repository', () => {
    expect(currentBranchOf(tempFolder(), gitEnvironment())).toBeUndefined();
  });
});

describe('commitOf', () => {
  test('gives the full hash of the commit a branch, a revision and a short hash name', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'second');
    const first = git(repo, 'rev-parse', 'main~1').trim();
    const second = git(repo, 'rev-parse', 'main').trim();

    expect(commitOf(repo, 'main', gitEnvironment())).toBe(second);
    expect(commitOf(repo, 'HEAD~1', gitEnvironment())).toBe(first);
    expect(commitOf(repo, first.slice(0, 8), gitEnvironment())).toBe(first);
  });

  test('gives nothing for a ref that names no commit, or reads as an option', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');

    expect(commitOf(repo, 'nowhere', gitEnvironment())).toBeUndefined();
    expect(commitOf(repo, '--all', gitEnvironment())).toBeUndefined();
  });

  test('gives nothing outside a repository', () => {
    expect(commitOf(tempFolder(), 'main', gitEnvironment())).toBeUndefined();
  });
});

describe('showFile', () => {
  // A repository whose one commit holds these files, and that commit's full hash
  function committed(files: Readonly<Record<string, string>>): { repo: string; commit: string } {
    const repo = repoWith(files);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'files');
    return { repo, commit: git(repo, 'rev-parse', 'HEAD').trim() };
  }

  test("gives a file's text as the commit holds it, whatever the working folder holds now", () => {
    const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml': 'dangers: []\n' });
    writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), 'changed after the commit\n');

    expect(showFile(repo, commit, 'bfloo/accepted-dangers.yaml', gitEnvironment())).toEqual({
      found: 'file',
      text: 'dangers: []\n'
    });
  });

  test('gives the text of a file in a subfolder, its path from the root of the repository', () => {
    const { repo, commit } = committed({ 'apps/api/bfloo/accepted-dangers.yaml': 'a: 1\n' });

    // Run from the subfolder, the path still starts at the root: that is what git reads
    expect(
      showFile(
        join(repo, 'apps/api'),
        commit,
        'apps/api/bfloo/accepted-dangers.yaml',
        gitEnvironment()
      )
    ).toEqual({ found: 'file', text: 'a: 1\n' });
  });

  test('says a file the commit does not hold is none, also when it is on disk or in a later commit', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });
    writeFileSync(join(repo, 'new.yaml'), 'on disk only\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'later');

    expect(showFile(repo, commit, 'new.yaml', gitEnvironment())).toEqual({ found: 'none' });
    expect(showFile(repo, commit, 'nowhere/at-all.yaml', gitEnvironment())).toEqual({
      found: 'none'
    });
  });

  test('says a file only on disk, never added, is none too', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });
    mkdirSync(join(repo, 'bfloo'));
    writeFileSync(join(repo, 'bfloo/accepted-dangers.yaml'), 'dangers: []\n');

    expect(showFile(repo, commit, 'bfloo/accepted-dangers.yaml', gitEnvironment())).toEqual({
      found: 'none'
    });
  });

  test("says a commit that doesn't exist is unreadable, not that the file is absent, whatever git says", () => {
    const { repo } = committed({ 'README.md': 'hello\n' });
    const missing = 'f'.repeat(40);

    // git fails alike for a full hash that names nothing and for an absent file
    expect(showFile(repo, missing, 'README.md', gitEnvironment())).toEqual({
      found: 'unreadable',
      message: `${missing} names no commit`
    });
    expect(showFile(repo, 'nowhere', 'README.md', gitEnvironment())).toEqual({
      found: 'unreadable',
      message: 'nowhere names no commit'
    });
  });

  test('says a folder at the path is unreadable, never its listing as the lines of a file', () => {
    const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml/inner.txt': 'x\n' });

    expect(showFile(repo, commit, 'bfloo/accepted-dangers.yaml', gitEnvironment())).toEqual({
      found: 'unreadable',
      message: `bfloo/accepted-dangers.yaml is a folder at ${commit}, not a file`
    });
  });

  test('says a commit read as an option is unreadable, never passing it to git', () => {
    const { repo } = committed({ 'README.md': 'hello\n' });

    expect(showFile(repo, '--all', 'README.md', gitEnvironment())).toEqual({
      found: 'unreadable',
      message: '--all is not a commit'
    });
  });

  test("says what git said outside a repository, and that git is missing when it isn't on the PATH", () => {
    expect(showFile(tempFolder(), 'a'.repeat(40), 'README.md', gitEnvironment())).toMatchObject({
      found: 'unreadable'
    });
    // An empty folder as the whole PATH: no git to find
    expect(showFile(tempFolder(), 'a'.repeat(40), 'README.md', { PATH: tempFolder() })).toEqual({
      found: 'no_git'
    });
  });
});
