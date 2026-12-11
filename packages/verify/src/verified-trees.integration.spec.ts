// The file of verified trees, in a throwaway repository: what `cleanTree` sees of an edited,
// staged, untracked or submodule change whatever the person's git settings and the hook's `GIT_`
// variables say, what `recordVerified` writes (the tree it is given, once, the newest last, twenty
// at most, whole or not at all) and where (git's common folder, from a linked worktree too), what
// `recordPass` decides and does for each way a run can end, including a file that can't be
// written, and that the hook's sh reader finds in the file what the TypeScript writer put there

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, tempFolder } from '@bfloo/test-harness';

import { runCheckWithInput } from './test/checks.ts';
import {
  cleanTree,
  KEPT_TREES,
  recordPass,
  recordVerified,
  type TreeLook,
  VERIFIED_FILE
} from './verified-trees.ts';

// The test's repository, set before each test, with one commit
let repo = '';

// A repository with a commit of one file
beforeEach(() => {
  repo = createRepo();
  commit('one');
});

// The repository's `.git` folder made writable again, so the temporary folder can be removed
afterEach(() => {
  chmodSync(join(repo, '.git'), 0o755);
});

// Adds a commit that writes a file of its own, and returns the tree of the new HEAD
function commit(name: string): string {
  writeFileSync(join(repo, `${name}.txt`), `${name}\n`);
  git(repo, 'add', `${name}.txt`);
  git(repo, 'commit', '--quiet', '--message', `chore: ${name}`);
  return treeOfHead();
}

// The tree of HEAD in the test's repository
function treeOfHead(): string {
  return git(repo, 'rev-parse', 'HEAD^{tree}').trim();
}

// Makes that many commits, recording the tree of each as it is made, and returns the trees in order
function commitAndRecord(count: number): string[] {
  const trees: string[] = [];
  for (let made = 0; made < count; made++) {
    trees.push(commit(`file-${made}`));
    recordVerified(repo, treeOfHead());
  }
  return trees;
}

// The file of verified trees in the repository's own `.git` folder, as lines
function recordedLines(): string[] {
  return readFileSync(join(repo, '.git', VERIFIED_FILE), 'utf8')
    .trim()
    .split('\n');
}

// What a run that passed whole, outside CI, started from `before`, is given to `recordPass`
function pass(before: TreeLook | undefined) {
  return { passed: true, names: [], ci: false, before };
}

describe('cleanTree', () => {
  test('is clean, at HEAD with its tree, for a committed tree', () => {
    expect(cleanTree(repo)).toEqual({
      head: git(repo, 'rev-parse', 'HEAD').trim(),
      tree: treeOfHead(),
      clean: true
    });
  });

  test('is not clean for an edited file', () => {
    writeFileSync(join(repo, 'one.txt'), 'edited\n');

    expect(cleanTree(repo)?.clean).toBe(false);
  });

  test('is not clean for an untracked file, which the checks lint and test', () => {
    writeFileSync(join(repo, 'new.txt'), 'new\n');

    expect(cleanTree(repo)?.clean).toBe(false);
  });

  test('is not clean for an untracked file though the person hides them from git status', () => {
    git(repo, 'config', 'status.showUntrackedFiles', 'no');
    writeFileSync(join(repo, 'new.txt'), 'new\n');

    expect(cleanTree(repo)?.clean).toBe(false);
  });

  test('is not clean for a changed submodule though the person ignores them', () => {
    const library = createRepo('library');
    writeFileSync(join(library, 'lib.txt'), 'lib\n');
    git(library, 'add', 'lib.txt');
    git(library, 'commit', '--quiet', '--message', 'chore: lib');
    git(repo, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', library, 'lib');
    git(repo, 'commit', '--quiet', '--message', 'chore: submodule');
    git(repo, 'config', 'diff.ignoreSubmodules', 'all');
    writeFileSync(join(repo, 'lib', 'lib.txt'), 'changed\n');

    expect(cleanTree(repo)?.clean).toBe(false);
  });

  test('is not clean for a staged change', () => {
    writeFileSync(join(repo, 'staged.txt'), 'staged\n');
    git(repo, 'add', 'staged.txt');

    expect(cleanTree(repo)?.clean).toBe(false);
  });

  test('is clean with an ignored file', () => {
    writeFileSync(join(repo, '.gitignore'), 'ignored.txt\n');
    git(repo, 'add', '.gitignore');
    git(repo, 'commit', '--quiet', '--message', 'chore: ignore');
    writeFileSync(join(repo, 'ignored.txt'), 'ignored\n');

    expect(cleanTree(repo)?.clean).toBe(true);
  });

  test('moves HEAD with a commit', () => {
    const before = cleanTree(repo);
    commit('two');

    expect(cleanTree(repo)?.head).not.toBe(before?.head);
  });

  test('looks at the folder it is given, not at the repository a hook exports', () => {
    // A process started with `GIT_DIR` set, as git starts a hook, since Bun's own spawns read the
    // environment as the process began and not what a spec sets after
    const elsewhere = createRepo('elsewhere');
    const look = Bun.spawnSync(
      [
        process.execPath,
        '-e',
        `import { cleanTree } from ${JSON.stringify(join(import.meta.dirname, 'verified-trees.ts'))};` +
          'console.log(JSON.stringify(cleanTree(process.argv[1])))',
        repo
      ],
      { env: { ...process.env, GIT_DIR: join(elsewhere, '.git') } }
    );

    expect(JSON.parse(look.stdout.toString())?.tree).toBe(treeOfHead());
  });

  test('says nothing outside a repository', () => {
    expect(cleanTree(tempFolder())).toBeUndefined();
  });
});

describe('recordVerified', () => {
  test('writes the tree it is given, as a line of its own', () => {
    expect(recordVerified(repo, treeOfHead())).toEqual({ tree: treeOfHead() });
    expect(recordedLines()).toEqual([treeOfHead()]);
  });

  test('writes the tree it is given, not the one HEAD has by then', () => {
    const first = treeOfHead();
    commit('two');
    recordVerified(repo, first);

    expect(recordedLines()).toEqual([first]);
  });

  test('appends trees, the newest last, and a tree once', () => {
    const first = treeOfHead();
    recordVerified(repo, first);
    const second = commit('two');
    recordVerified(repo, second);
    // The first tree again: dropped from where it was, and put last
    recordVerified(repo, first);

    expect(recordedLines()).toEqual([second, first]);
  });

  test(`keeps the last ${KEPT_TREES} trees`, () => {
    const trees = commitAndRecord(KEPT_TREES + 3);

    expect(recordedLines()).toEqual(trees.slice(-KEPT_TREES));
  });

  test('drops a line that is no tree hash', () => {
    writeFileSync(join(repo, '.git', VERIFIED_FILE), 'not a hash\n\n');
    recordVerified(repo, treeOfHead());

    expect(recordedLines()).toEqual([treeOfHead()]);
  });

  test('leaves no temporary file beside the file it wrote', () => {
    recordVerified(repo, treeOfHead());

    expect(readdirSync(join(repo, '.git')).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  test('writes to the common folder from a linked worktree, and not to its own', () => {
    const linked = join(tempFolder(), 'linked');
    git(repo, 'worktree', 'add', '--quiet', '-b', 'other', linked);
    writeFileSync(join(linked, 'two.txt'), 'two\n');
    git(linked, 'add', 'two.txt');
    git(linked, 'commit', '--quiet', '--message', 'chore: two');
    const tree = git(linked, 'rev-parse', 'HEAD^{tree}').trim();

    expect(recordVerified(linked, tree)).toEqual({ tree });
    expect(recordedLines()).toEqual([tree]);
    expect(existsSync(join(repo, '.git', 'worktrees', 'linked', VERIFIED_FILE))).toBe(false);
  });

  test('says why for a tree that is no hash', () => {
    expect(recordVerified(repo, 'not a tree')).toEqual({
      problem: "'not a tree' is no tree hash"
    });
    expect(existsSync(join(repo, '.git', VERIFIED_FILE))).toBe(false);
  });

  test('is read by the hook check for the commit it recorded, and not for another', () => {
    recordVerified(repo, treeOfHead());
    const recorded = git(repo, 'rev-parse', 'HEAD').trim();
    commit('two');
    const otherCommit = git(repo, 'rev-parse', 'HEAD').trim();
    const push = (sha: string) =>
      runCheckWithInput(
        'push-skips-verify.sh',
        repo,
        `refs/heads/fix ${sha} refs/heads/fix ${'0'.repeat(40)}\n`,
        'origin'
      ).exitCode;

    expect(push(recorded)).toBe(0);
    expect(push(otherCommit)).toBe(1);
  });
});

describe('recordPass', () => {
  test('records the tree of a whole pass of a clean tree', () => {
    expect(recordPass(repo, pass(cleanTree(repo)))).toEqual({ recorded: treeOfHead() });
    expect(recordedLines()).toEqual([treeOfHead()]);
  });

  test.each([
    ['a failed run', { passed: false }],
    ['named checks', { names: ['types'] }],
    ['CI', { ci: true }]
  ])('records nothing for %s', (_name, change) => {
    const result = recordPass(repo, { ...pass(cleanTree(repo)), ...change });

    expect(result).toEqual({ skipped: expect.any(String) });
    expect(existsSync(join(repo, '.git', VERIFIED_FILE))).toBe(false);
  });

  test('records nothing for a run whose start git could not look at', () => {
    expect(recordPass(repo, pass(undefined))).toEqual({ skipped: expect.any(String) });
    expect(existsSync(join(repo, '.git', VERIFIED_FILE))).toBe(false);
  });

  test('records nothing when a file was edited during the run', () => {
    const before = cleanTree(repo);
    writeFileSync(join(repo, 'one.txt'), 'edited\n');

    expect(recordPass(repo, pass(before))).toEqual({ skipped: expect.any(String) });
    expect(existsSync(join(repo, '.git', VERIFIED_FILE))).toBe(false);
  });

  test('records nothing when a commit was made during the run', () => {
    const before = cleanTree(repo);
    commit('two');

    expect(recordPass(repo, pass(before))).toEqual({ skipped: expect.any(String) });
    expect(existsSync(join(repo, '.git', VERIFIED_FILE))).toBe(false);
  });

  test('says the problem, and writes nothing, when the folder is read-only', () => {
    const before = cleanTree(repo);
    chmodSync(join(repo, '.git'), 0o555);

    const result = recordPass(repo, pass(before));

    expect(result).toEqual({ problem: expect.stringContaining('could not be written') });
    expect(readdirSync(join(repo, '.git')).filter((name) => name.includes(VERIFIED_FILE))).toEqual(
      []
    );
  });

  test('says the problem when the file is a folder, and leaves no temporary file', () => {
    const before = cleanTree(repo);
    mkdirSync(join(repo, '.git', VERIFIED_FILE));

    expect(recordPass(repo, pass(before))).toEqual({
      problem: expect.stringContaining('could not be written')
    });
    expect(readdirSync(join(repo, '.git')).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
});
