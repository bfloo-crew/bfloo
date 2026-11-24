// The key of a build, against real git: what changes it (an edit, a new file, a deleted file,
// another Bun) and what does not (an ignored file, a touch, a branch switch to the same content,
// the commit that holds it), that a folder and a commit with the same content have one key, and
// that reading it writes nothing in the repository

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment } from '../git.ts';
import { tempFolder } from '../temp-folder.ts';
import { fingerprintFolder, fingerprintRef, readGit } from './fingerprint.ts';

// What besides the files goes into a key
const FACTS = { bunVersion: '1.4.4', platform: 'test-arm64' };

// The environment git gets: none of the developer's settings
const ENV = gitEnvironment();

// What a folder's key is made from, or why it can't be
function folderSource(folder: string): unknown {
  const keyed = fingerprintFolder(folder, FACTS, ENV);
  return 'problem' in keyed ? keyed.problem : keyed.source;
}

// A repository with a package.json, a source file in a folder, and an ignore rule, committed
function committedRepo(): string {
  const repo = createRepo();
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'package.json'), '{"name":"x"}\n');
  writeFileSync(join(repo, 'src', 'main.ts'), 'export const a = 1;\n');
  writeFileSync(join(repo, '.gitignore'), 'dist\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--message', 'first');
  return repo;
}

// The key of a folder as it is now
function folderKey(folder: string, facts = FACTS): string {
  const keyed = fingerprintFolder(folder, facts, ENV);
  return 'problem' in keyed ? keyed.problem : keyed.key;
}

// The key of the commit a repository is at
function headKey(repo: string, facts = FACTS): string {
  const keyed = fingerprintRef(repo, git(repo, 'rev-parse', 'HEAD').trim(), facts, ENV);
  return 'problem' in keyed ? keyed.problem : keyed.key;
}

describe('fingerprintFolder', () => {
  test('gives a key of sixteen hexadecimal characters', () => {
    expect(folderKey(committedRepo())).toMatch(/^[0-9a-f]{16}$/);
  });

  test('gives the same key twice for a folder nothing changed in', () => {
    const repo = committedRepo();

    expect(folderKey(repo)).toBe(folderKey(repo));
  });

  test('changes with an edit that is not committed', () => {
    const repo = committedRepo();
    const before = folderKey(repo);
    writeFileSync(join(repo, 'src', 'main.ts'), 'export const a = 2;\n');

    expect(folderKey(repo)).not.toBe(before);
  });

  test('changes with a new file git does not ignore', () => {
    const repo = committedRepo();
    const before = folderKey(repo);
    writeFileSync(join(repo, 'src', 'new.ts'), 'export const b = 1;\n');

    expect(folderKey(repo)).not.toBe(before);
  });

  test('changes with a tracked file that was deleted', () => {
    const repo = committedRepo();
    const before = folderKey(repo);
    rmSync(join(repo, 'src', 'main.ts'));

    expect(folderKey(repo)).not.toBe(before);
  });

  test('does not change with a file git ignores', () => {
    const repo = committedRepo();
    const before = folderKey(repo);
    mkdirSync(join(repo, 'dist'));
    writeFileSync(join(repo, 'dist', 'bfloo'), 'a binary');

    expect(folderKey(repo)).toBe(before);
  });

  test('does not change when a file is only touched', () => {
    const repo = committedRepo();
    const before = folderKey(repo);
    utimesSync(join(repo, 'src', 'main.ts'), new Date('2030-01-01'), new Date('2030-01-01'));

    expect(folderKey(repo)).toBe(before);
  });

  test('does not change with a branch switch to the same content', () => {
    const repo = committedRepo();
    const before = folderKey(repo);

    // Another branch with another content, then back: git rewrites the files, so their dates move
    git(repo, 'switch', '--quiet', '--create', 'other');
    writeFileSync(join(repo, 'src', 'main.ts'), 'export const a = 9;\n');
    git(repo, 'commit', '--quiet', '--all', '--message', 'other content');
    git(repo, 'switch', '--quiet', 'main');
    git(repo, 'switch', '--quiet', 'other');
    git(repo, 'switch', '--quiet', 'main');

    expect(folderKey(repo)).toBe(before);
  });

  test('ignores GIT_INDEX_FILE and GIT_DIR of the caller', () => {
    const repo = committedRepo();
    const elsewhere = { ...ENV, GIT_INDEX_FILE: '/nonexistent/index', GIT_DIR: '/nonexistent' };
    const commit = git(repo, 'rev-parse', 'HEAD').trim();

    const folder = fingerprintFolder(repo, FACTS, elsewhere);
    const ref = fingerprintRef(repo, commit, FACTS, elsewhere);

    expect('key' in folder && folder.key).toBe(folderKey(repo));
    expect('key' in ref && ref.key).toBe(headKey(repo));
  });

  test('changes with another Bun version', () => {
    const repo = committedRepo();

    expect(folderKey(repo, { ...FACTS, bunVersion: '1.4.5' })).not.toBe(folderKey(repo));
  });

  test('changes with another platform', () => {
    const repo = committedRepo();

    expect(folderKey(repo, { ...FACTS, platform: 'test-x64' })).not.toBe(folderKey(repo));
  });

  test('lists the files to build from: tracked, new, in folders, none ignored, none deleted', () => {
    const repo = committedRepo();
    writeFileSync(join(repo, 'new.ts'), 'x\n');
    mkdirSync(join(repo, 'dist'));
    writeFileSync(join(repo, 'dist', 'bfloo'), 'a binary');
    rmSync(join(repo, 'package.json'));

    expect(folderSource(repo)).toEqual({
      kind: 'folder',
      folder: repo,
      files: ['.gitignore', 'new.ts', 'src/main.ts']
    });
  });

  test('writes nothing in the repository: its index keeps its date', () => {
    const repo = committedRepo();
    writeFileSync(join(repo, 'new.ts'), 'x\n');
    const before = statSync(join(repo, '.git', 'index')).mtimeMs;

    folderKey(repo);

    expect(statSync(join(repo, '.git', 'index')).mtimeMs).toBe(before);
  });

  test('does not refresh a stale index when it reads with git status', () => {
    const repo = committedRepo();
    // A tracked file with a new date makes the index stale: a plain `git status` would rewrite it
    utimesSync(join(repo, 'src', 'main.ts'), new Date('2030-01-01'), new Date('2030-01-01'));
    const before = statSync(join(repo, '.git', 'index')).mtimeMs;

    readGit(repo, ['status', '--porcelain'], ENV);

    expect(statSync(join(repo, '.git', 'index')).mtimeMs).toBe(before);
  });

  test('says what git said for a folder that is not a repository', () => {
    const folder = tempFolder();

    expect(folderKey(folder)).toMatch(/not a git repository/);
  });
});

describe('fingerprintRef', () => {
  test('gives a key of sixteen hexadecimal characters, and what to build from', () => {
    const repo = committedRepo();
    const commit = git(repo, 'rev-parse', 'HEAD').trim();

    const keyed = fingerprintRef(repo, commit, FACTS, ENV);

    expect(keyed).toEqual({
      key: expect.stringMatching(/^[0-9a-f]{16}$/),
      source: { kind: 'ref', repository: repo, commit }
    });
  });

  test('changes with a commit that changes a file', () => {
    const repo = committedRepo();
    const before = headKey(repo);
    writeFileSync(join(repo, 'src', 'main.ts'), 'export const a = 2;\n');
    git(repo, 'commit', '--quiet', '--all', '--message', 'edit');

    expect(headKey(repo)).not.toBe(before);
  });

  test('does not change with a commit of the same content under another message', () => {
    const repo = committedRepo();
    const before = headKey(repo);
    git(repo, 'commit', '--quiet', '--allow-empty', '--message', 'nothing changed');

    expect(headKey(repo)).toBe(before);
  });

  test('changes with another Bun version', () => {
    const repo = committedRepo();

    expect(headKey(repo, { ...FACTS, bunVersion: '1.4.5' })).not.toBe(headKey(repo));
  });

  test('equals the key of a folder with the same content once it is committed', () => {
    const repo = committedRepo();
    writeFileSync(join(repo, 'src', 'main.ts'), 'export const a = 3;\n');
    writeFileSync(join(repo, 'new.ts'), 'x\n');
    const asEdited = folderKey(repo);
    git(repo, 'add', '--all');
    git(repo, 'commit', '--quiet', '--message', 'commit the edits');

    expect(headKey(repo)).toBe(asEdited);
  });

  test('equals the key of a folder with the same content in another repository', () => {
    const first = committedRepo();
    const second = committedRepo();

    expect(folderKey(second)).toBe(headKey(first));
  });

  test('ignores a submodule: it is no file', () => {
    const repo = committedRepo();
    const before = headKey(repo);
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},sub`);
    git(repo, 'commit', '--quiet', '--message', 'add a gitlink');

    expect(headKey(repo)).toBe(before);
  });

  test('says what git said for a commit the repository does not have', () => {
    const repo = committedRepo();

    const keyed = fingerprintRef(repo, 'f'.repeat(40), FACTS, ENV);

    expect(keyed).toEqual({ problem: 'fatal: not a tree object' });
  });
});

describe('readGit', () => {
  test('gives what git printed', () => {
    const repo = committedRepo();

    expect(readGit(repo, ['log', '-1', '--format=%s'], ENV)).toEqual({ output: 'first\n' });
  });

  test('gives what git said on a failure', () => {
    const repo = committedRepo();

    expect(readGit(repo, ['rev-parse', '--verify', 'nowhere'], ENV)).toEqual({
      problem: 'fatal: Needed a single revision'
    });
  });

  test('says git could not be run when it is not found', () => {
    const repo = committedRepo();

    expect(readGit(repo, ['status'], { PATH: '/nonexistent' })).toEqual({
      problem: 'git could not be run: Executable not found in $PATH: "git"'
    });
  });
});
