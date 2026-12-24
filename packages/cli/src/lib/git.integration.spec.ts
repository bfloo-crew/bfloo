// `gitPath`: what git says of a file in throwaway repositories: outside one, tracked or not, and
// which rule ignores it, shared or only on this machine; `gitRoot`: a folder's repository; and
// `commitOf`: the commit a ref names; `mergeBaseOf`: where one commit branched off another;
// `isShallow`: whether a clone lacks history; `currentBranchOf`: the branch `HEAD` is on; and
// `showFile`: a file's text at a commit, and its absence told from a failure; and
// `differsFromCommit`: whether a file of the working folder differs from a commit's; and
// `submodulesAt`: the submodules a commit's tree holds (as of 2026-11-30); and `filesAt`: the paths
// of every file a commit's tree holds (as of 2026-12-04); and `changedPaths`: the paths that differ
// between two commits (as of 2026-12-04); and `changedFiles`: the files that do, with the hash of
// what each side holds (as of 2026-12-23); and `trackedPaths`: which files a repository tracks; and
// `storesToken`: whether a checkout keeps a token to push with (both as of 2026-12-24)

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import {
  changedFiles,
  changedPaths,
  commitOf,
  currentBranchOf,
  differsFromCommit,
  filesAt,
  gitPath,
  gitRoot,
  isShallow,
  mergeBaseOf,
  showFile,
  storesToken,
  submodulesAt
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

  test("never takes a folder of the repository's files for a repository, however it is laid out", () => {
    const repo = repoWith({
      'app/HEAD': 'ref: refs/heads/main\n',
      'app/config': '[core]\n\tbare = false\n\tworktree = .\n',
      'app/objects/keep': '',
      'app/refs/keep': ''
    });

    expect(gitRoot(join(repo, 'app'), gitEnvironment())).toMatchObject({ found: 'unreadable' });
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

// The two ways `actions/checkout` has stored the job's token (as of 2026-12-24)
describe('storesToken', () => {
  // The name of the setting for GitHub's addresses, with a value that is no token
  const HEADER = ['http.https://github.com/.extraheader', 'AUTHORIZATION: made-up'] as const;

  test("finds a header in the repository's own settings", () => {
    const repo = createRepo();
    git(repo, 'config', ...HEADER);

    expect(storesToken(repo, gitEnvironment())).toBe(true);
  });

  test("finds one in a file the repository's settings include", () => {
    const repo = createRepo();
    const included = join(tempFolder(), 'credentials.config');
    git(repo, 'config', '--file', included, ...HEADER);
    git(repo, 'config', `includeIf.gitdir:${repo}/.git.path`, included);

    expect(storesToken(repo, gitEnvironment())).toBe(true);
  });

  test('says no for a repository with none, and for a folder outside any', () => {
    const repo = createRepo();
    git(repo, 'config', 'http.https://github.com/.sslVerify', 'true');

    expect(storesToken(repo, gitEnvironment())).toBe(false);
    expect(storesToken(tempFolder(), gitEnvironment())).toBe(false);
  });

  test("says no for a header in the person's own settings, which no checkout stored", () => {
    const repo = createRepo();
    const home = tempFolder();
    git(repo, 'config', '--file', join(home, '.gitconfig'), 'http.extraheader', 'X-Made-Up: ci');

    expect(
      storesToken(repo, { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(home, '.gitconfig') })
    ).toBe(false);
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
      message: `'${missing}' names no commit`
    });
    expect(showFile(repo, 'nowhere', 'README.md', gitEnvironment())).toEqual({
      found: 'unreadable',
      message: "'nowhere' names no commit"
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
      message: "'--all' is not a commit"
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

describe('differsFromCommit', () => {
  const PATH = 'bfloo/accepted-dangers.yaml';

  // A repository whose one commit holds these files, and that commit's full hash
  function committed(files: Readonly<Record<string, string>>): { repo: string; commit: string } {
    const repo = repoWith(files);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'files');
    return { repo, commit: git(repo, 'rev-parse', 'HEAD').trim() };
  }

  test('says a file the working folder holds as the commit does is the same', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n' });

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(false);
  });

  test('says the same of a file neither the commit nor the working folder holds', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(false);
  });

  test('says an edited file differs', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n' });
    writeFileSync(join(repo, PATH), 'dangers: []\n# edited\n');

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);
  });

  test('says a staged file differs, edited and staged', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n' });
    writeFileSync(join(repo, PATH), 'dangers: []\n# edited\n');
    git(repo, 'add', PATH);

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);
  });

  test('says a new file that is staged but not committed differs', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });
    mkdirSync(join(repo, 'bfloo'));
    writeFileSync(join(repo, PATH), 'dangers: []\n');
    git(repo, 'add', PATH);

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);
  });

  test('says an untracked file the commit lacks differs', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });
    mkdirSync(join(repo, 'bfloo'));
    writeFileSync(join(repo, PATH), 'dangers: []\n');

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);
  });

  test('says a deleted file differs, deleted from the working folder only or from the index too', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n' });
    rmSync(join(repo, PATH));

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);

    git(repo, 'rm', '-q', '--cached', PATH);

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);
  });

  test('says an untracked file differs when its path has glob characters, taken literally', () => {
    const glob = 'apps/[x]/f.yaml';
    const { repo, commit } = committed({ 'README.md': 'hello\n' });
    mkdirSync(join(repo, 'apps/[x]'), { recursive: true });
    writeFileSync(join(repo, glob), 'dangers: []\n');

    expect(differsFromCommit(repo, commit, glob, gitEnvironment())).toBe(true);
  });

  test('says a clean tracked file is the same when its path has glob characters', () => {
    const glob = 'apps/[x]/f.yaml';
    const { repo, commit } = committed({ [glob]: 'dangers: []\n' });

    expect(differsFromCommit(repo, commit, glob, gitEnvironment())).toBe(false);
  });

  test('says an ignored file the commit lacks is the same, as one that is absent', () => {
    const { repo, commit } = committed({ '.gitignore': `${PATH}\n` });
    mkdirSync(join(repo, 'bfloo'));
    writeFileSync(join(repo, PATH), 'dangers: []\n');

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(false);
  });

  test('says nothing of other files that changed', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n', 'README.md': 'hello\n' });
    writeFileSync(join(repo, 'README.md'), 'changed\n');
    writeFileSync(join(repo, 'NEW.md'), 'new\n');

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(false);
  });

  test('compares to the commit given, not to HEAD', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n' });
    writeFileSync(join(repo, PATH), 'dangers: []\n# later\n');
    git(repo, 'commit', '-q', '-a', '-m', 'later');

    expect(differsFromCommit(repo, commit, PATH, gitEnvironment())).toBe(true);
  });

  test('gives nothing outside a repository, for a commit it lacks or reads as an option', () => {
    const { repo } = committed({ [PATH]: 'dangers: []\n' });

    expect(differsFromCommit(tempFolder(), 'a'.repeat(40), PATH, gitEnvironment())).toBeUndefined();
    expect(differsFromCommit(repo, 'a'.repeat(40), PATH, gitEnvironment())).toBeUndefined();
    expect(differsFromCommit(repo, '--all', PATH, gitEnvironment())).toBeUndefined();
  });

  test('gives nothing when git is not on the PATH', () => {
    const { repo, commit } = committed({ [PATH]: 'dangers: []\n' });

    expect(differsFromCommit(repo, commit, PATH, { PATH: tempFolder() })).toBeUndefined();
  });
});

describe('submodulesAt', () => {
  // A repository with a file, a submodule's gitlink at each path given (the commit of one digit),
  // all committed: the repository and the commit
  function withSubmodules(at: Readonly<Record<string, string>>) {
    const repo = repoWith({ 'a.txt': 'a\n' });
    git(repo, 'add', '-A');
    for (const [path, digit] of Object.entries(at)) {
      git(repo, 'update-index', '--add', '--cacheinfo', `160000,${digit.repeat(40)},${path}`);
    }
    git(repo, 'commit', '-q', '-m', 'one');
    return { repo, commit: commitOf(repo, 'main', gitEnvironment()) ?? '' };
  }

  test('maps each submodule of the tree, at any depth, to the commit it is at', () => {
    const { repo, commit } = withSubmodules({ lib: '1', 'deep/er/vendor': '2' });

    const found = submodulesAt(repo, commit, gitEnvironment());

    expect([...(found ?? [])]).toEqual([
      ['deep/er/vendor', '2'.repeat(40)],
      ['lib', '1'.repeat(40)]
    ]);
  });

  test('keeps a path with a quote, a space or a non-ASCII letter as it is', () => {
    const { repo, commit } = withSubmodules({ 'my "lib" ü': '3' });

    expect(submodulesAt(repo, commit, gitEnvironment())?.get('my "lib" ü')).toBe('3'.repeat(40));
  });

  test('gives an empty map for a tree with none, whatever files it holds', () => {
    const { repo, commit } = withSubmodules({});

    expect(submodulesAt(repo, commit, gitEnvironment())?.size).toBe(0);
  });

  test('gives nothing outside a repository, for a commit it lacks or reads as an option', () => {
    const { repo } = withSubmodules({ lib: '1' });

    expect(submodulesAt(tempFolder(), 'a'.repeat(40), gitEnvironment())).toBeUndefined();
    expect(submodulesAt(repo, 'a'.repeat(40), gitEnvironment())).toBeUndefined();
    expect(submodulesAt(repo, '--all', gitEnvironment())).toBeUndefined();
  });

  test('gives nothing when git is not on the PATH', () => {
    const { repo, commit } = withSubmodules({ lib: '1' });

    expect(submodulesAt(repo, commit, { PATH: tempFolder() })).toBeUndefined();
  });
});

describe('filesAt', () => {
  // A repository with these files committed: the repository and the commit
  function committedWith(files: Readonly<Record<string, string>>) {
    const repo = repoWith(files);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');
    return { repo, commit: commitOf(repo, 'main', gitEnvironment()) ?? '' };
  }

  test('lists every file of the tree, at any depth, by its path from the root', () => {
    const { repo, commit } = committedWith({ 'a.txt': 'a', 'db/migrations/001.sql': 'b' });

    expect(filesAt(repo, commit, gitEnvironment())).toEqual(['a.txt', 'db/migrations/001.sql']);
  });

  test('lists the same paths when asked from a subfolder', () => {
    const { repo, commit } = committedWith({ 'a.txt': 'a', 'db/migrations/001.sql': 'b' });

    expect(filesAt(join(repo, 'db', 'migrations'), commit, gitEnvironment())).toEqual([
      'a.txt',
      'db/migrations/001.sql'
    ]);
  });

  test('keeps a path with a quote, a space or a non-ASCII letter as it is', () => {
    const { repo, commit } = committedWith({ 'my "dir"/ü file.sql': 'x' });

    expect(filesAt(repo, commit, gitEnvironment())).toEqual(['my "dir"/ü file.sql']);
  });

  test('says what the commit holds, not what the working folder holds now', () => {
    const { repo, commit } = committedWith({ 'a.txt': 'a' });
    writeFileSync(join(repo, 'later.sql'), 'x');
    rmSync(join(repo, 'a.txt'));

    expect(filesAt(repo, commit, gitEnvironment())).toEqual(['a.txt']);
  });

  test('gives an empty list for an empty tree', () => {
    const repo = createRepo();
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'empty');

    expect(filesAt(repo, 'main', gitEnvironment())).toEqual([]);
  });

  test('gives nothing outside a repository, for a commit it lacks or reads as an option', () => {
    const { repo } = committedWith({ 'a.txt': 'a' });

    expect(filesAt(tempFolder(), 'a'.repeat(40), gitEnvironment())).toBeUndefined();
    expect(filesAt(repo, 'a'.repeat(40), gitEnvironment())).toBeUndefined();
    expect(filesAt(repo, '--all', gitEnvironment())).toBeUndefined();
  });

  test('gives nothing when git is not on the PATH', () => {
    const { repo, commit } = committedWith({ 'a.txt': 'a' });

    expect(filesAt(repo, commit, { PATH: tempFolder() })).toBeUndefined();
  });
});

describe('changedFiles', () => {
  // A repository of two commits: the second edits a file, removes one, adds one, moves one, makes one
  // executable and moves a submodule
  function twoTrees(): string {
    const repo = repoWith({ 'z.sql': 'z', 'a "b".sql': 'a', 'gone.sql': 'g', 'sub/m.sql': 'm' });
    writeFileSync(join(repo, 'run.sh'), 'r');
    git(repo, 'add', '-A');
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},lib`);
    git(repo, 'commit', '-q', '-m', 'one');
    git(repo, 'update-index', '--cacheinfo', `160000,${'2'.repeat(40)},lib`);
    git(repo, 'update-index', '--chmod=+x', 'run.sh');
    git(repo, 'rm', '-q', 'gone.sql');
    git(repo, 'mv', 'sub/m.sql', 'ü m.sql');
    writeFileSync(join(repo, 'a "b".sql'), 'A');
    writeFileSync(join(repo, 'new.sql'), 'n');
    git(repo, 'add', 'a "b".sql', 'new.sql');
    git(repo, 'commit', '-q', '-m', 'two');
    return repo;
  }

  // The hash of a file's content at a commit
  function hashOf(repo: string, at: string): string {
    return git(repo, 'rev-parse', at).trim();
  }

  test('lists each file whose content differs, with the hash of either side, by its path’s bytes', () => {
    const repo = twoTrees();
    const moved = hashOf(repo, 'main~1:sub/m.sql');

    expect(changedFiles(repo, 'main~1', 'main', gitEnvironment())).toEqual([
      {
        path: 'a "b".sql',
        before: hashOf(repo, 'main~1:a "b".sql'),
        after: hashOf(repo, 'main:a "b".sql')
      },
      { path: 'gone.sql', before: hashOf(repo, 'main~1:gone.sql'), after: null },
      { path: 'new.sql', before: null, after: hashOf(repo, 'main:new.sql') },
      { path: 'sub/m.sql', before: moved, after: null },
      { path: 'ü m.sql', before: null, after: moved }
    ]);
  });

  test.each([
    { key: 'diff.relative', value: 'true' },
    { key: 'diff.renames', value: 'copies' },
    { key: 'core.abbrev', value: '4' },
    { key: 'core.quotePath', value: 'true' }
  ])('says the same with $key set to $value, asked from a subfolder', ({ key, value }) => {
    const repo = twoTrees();
    mkdirSync(join(repo, 'here'));
    const before = changedFiles(repo, 'main~1', 'main', gitEnvironment());
    git(repo, 'config', key, value);

    expect(before).toHaveLength(5);
    expect(changedFiles(join(repo, 'here'), 'main~1', 'main', gitEnvironment())).toEqual(before);
  });

  test('gives an empty list for one commit, and nothing where git can’t say', () => {
    const repo = twoTrees();

    expect(changedFiles(repo, 'main', 'main', gitEnvironment())).toEqual([]);
    expect(changedFiles(repo, 'a'.repeat(40), 'main', gitEnvironment())).toBeUndefined();
    expect(changedFiles(repo, '--all', 'main', gitEnvironment())).toBeUndefined();
    expect(changedFiles(repo, 'main', '--all', gitEnvironment())).toBeUndefined();
    expect(changedFiles(tempFolder(), 'main~1', 'main', gitEnvironment())).toBeUndefined();
  });
});

describe('changedPaths', () => {
  // A repository whose first commit holds the `before` files and whose second writes the `after`
  // ones, a `null` removing the file: the repository, and its two commits' hashes
  function twoCommits(
    before: Readonly<Record<string, string>>,
    after: Readonly<Record<string, string | null>>
  ) {
    const repo = repoWith(before);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');
    for (const [path, text] of Object.entries(after)) {
      if (text === null) rmSync(join(repo, path));
      else {
        mkdirSync(join(repo, path, '..'), { recursive: true });
        writeFileSync(join(repo, path), text);
      }
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'two');
    return {
      repo,
      base: commitOf(repo, 'main~1', gitEnvironment()) ?? '',
      head: commitOf(repo, 'main', gitEnvironment()) ?? ''
    };
  }

  test('lists a file added, one changed and one removed', () => {
    const { repo, base, head } = twoCommits(
      { 'keep.txt': 'k', 'edit.sql': 'a', 'gone.sql': 'g' },
      { 'edit.sql': 'b', 'gone.sql': null, 'new.sql': 'n' }
    );

    expect(changedPaths(repo, base, head, gitEnvironment())?.sort()).toEqual([
      'edit.sql',
      'gone.sql',
      'new.sql'
    ]);
  });

  test('lists a file that moved by both its paths', () => {
    const { repo, base, head } = twoCommits(
      { 'old/0001.sql': 'same text, long enough for git to see a rename\n' },
      {
        'old/0001.sql': null,
        'db/migrations/0001.sql': 'same text, long enough for git to see a rename\n'
      }
    );

    expect(changedPaths(repo, base, head, gitEnvironment())?.sort()).toEqual([
      'db/migrations/0001.sql',
      'old/0001.sql'
    ]);
  });

  test('keeps a path with a space, a quote or a non-ASCII letter as it is', () => {
    const { repo, base, head } = twoCommits({ 'a.txt': 'a' }, { 'my "dir"/ü file.sql': 'x' });

    expect(changedPaths(repo, base, head, gitEnvironment())).toEqual(['my "dir"/ü file.sql']);
  });

  test('lists the paths from the root when asked from a subfolder', () => {
    const { repo, base, head } = twoCommits({ 'src/a.txt': 'a' }, { 'db/migrations/1.sql': 'x' });

    expect(changedPaths(join(repo, 'src'), base, head, gitEnvironment())).toEqual([
      'db/migrations/1.sql'
    ]);
  });

  test('lists what a merge brought, compared with its first parent', () => {
    const repo = repoWith({ 'a.txt': 'a' });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');
    git(repo, 'switch', '-q', '-c', 'side');
    writeFileSync(join(repo, 'side.sql'), 'x');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'side');
    git(repo, 'switch', '-q', 'main');
    writeFileSync(join(repo, 'main.txt'), 'm');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'main');
    git(repo, 'merge', '-q', '--no-ff', '-m', 'merge', 'side');

    expect(changedPaths(repo, 'main^1', 'main', gitEnvironment())).toEqual(['side.sql']);
  });

  test.each([
    { key: 'diff.relative', value: 'true' },
    { key: 'diff.renames', value: 'copies' },
    { key: 'diff.noprefix', value: 'true' },
    { key: 'diff.ignoreSubmodules', value: 'all' },
    { key: 'core.quotePath', value: 'true' }
  ])('says the same with $key set to $value, asked from a subfolder', ({ key, value }) => {
    const { repo, base, head } = twoCommits(
      { 'sub/a.sql': 'text of a, long enough for git to see a rename\n' },
      { 'sub/a.sql': null, 'ü/b.sql': 'text of a, long enough for git to see a rename\n' }
    );
    git(repo, 'config', key, value);

    expect(changedPaths(join(repo, 'sub'), base, head, gitEnvironment())?.sort()).toEqual([
      'sub/a.sql',
      'ü/b.sql'
    ]);
  });

  test('lists a submodule whose commit moved, though the person’s settings ignore submodules', () => {
    const repo = createRepo();
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},lib`);
    git(repo, 'commit', '-q', '-m', 'one');
    git(repo, 'update-index', '--cacheinfo', `160000,${'2'.repeat(40)},lib`);
    git(repo, 'commit', '-q', '-m', 'two');
    git(repo, 'config', 'diff.ignoreSubmodules', 'all');

    expect(changedPaths(repo, 'main~1', 'main', gitEnvironment())).toEqual(['lib']);
  });

  test('lists a submodule whose commit moved, though .gitmodules says to ignore it', () => {
    const repo = repoWith({
      '.gitmodules': '[submodule "lib"]\n\tpath = lib\n\turl = ./lib\n\tignore = all\n'
    });
    git(repo, 'add', '.gitmodules');
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},lib`);
    git(repo, 'commit', '-q', '-m', 'one');
    git(repo, 'update-index', '--cacheinfo', `160000,${'2'.repeat(40)},lib`);
    git(repo, 'commit', '-q', '-m', 'two');

    expect(changedPaths(repo, 'main~1', 'main', gitEnvironment())).toEqual(['lib']);
  });

  test('gives an empty list for two commits of the same tree', () => {
    const repo = repoWith({ 'a.txt': 'a' });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'one');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'two');

    expect(changedPaths(repo, 'main~1', 'main', gitEnvironment())).toEqual([]);
  });

  test('gives nothing outside a repository, for a commit it lacks or reads as an option', () => {
    const { repo, base, head } = twoCommits({ 'a.txt': 'a' }, { 'b.txt': 'b' });
    const nowhere = 'a'.repeat(40);

    expect(changedPaths(tempFolder(), base, head, gitEnvironment())).toBeUndefined();
    expect(changedPaths(repo, nowhere, head, gitEnvironment())).toBeUndefined();
    expect(changedPaths(repo, base, nowhere, gitEnvironment())).toBeUndefined();
    expect(changedPaths(repo, '--all', head, gitEnvironment())).toBeUndefined();
    expect(changedPaths(repo, base, '--all', gitEnvironment())).toBeUndefined();
  });

  test('gives nothing when git is not on the PATH', () => {
    const { repo, base, head } = twoCommits({ 'a.txt': 'a' }, { 'b.txt': 'b' });

    expect(changedPaths(repo, base, head, { PATH: tempFolder() })).toBeUndefined();
  });
});
