// `withCheckouts`: commits of a real repository checked out in a temporary folder named for the
// run, and everything removed afterwards: when the work ends, when it throws, when a ref names
// no commit, when git is missing or the folder is no repository, and when a checkout fails
// halfway; and `sweepCheckouts`: the checkouts of a run that is over removed from a real
// repository, those of a run still going, of one in another place until its latest end, another
// worktree and another repository's kept (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { ownSweeper, processPlace } from './process.ts';
import { sweepCheckouts, withCheckouts } from './worktree.ts';

// The place this process runs in, as the names of its folders say it
const HERE = processPlace() ?? 'no-place';

// A latest end that has not passed while the tests run: an hour from now
const LATER = Date.now() + 60 * 60 * 1000;

// A repository with two commits, `one` holding "1" in file.txt and `main` holding "2"
function twoCommits(): string {
  const repo = createRepo();
  writeFileSync(join(repo, 'file.txt'), '1');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'one');
  git(repo, 'tag', 'one');
  writeFileSync(join(repo, 'file.txt'), '2');
  git(repo, 'commit', '-q', '-am', 'two');
  return repo;
}

// The worktrees git lists for a repository, the repository's own included
function listed(repo: string): string[] {
  return git(repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '));
}

describe('withCheckouts', () => {
  test('checks out each ref in a folder of its own, detached, and removes them after', async () => {
    const repo = twoCommits();
    const seen: string[] = [];

    const done = await withCheckouts(
      repo,
      ['one', 'main'],
      gitEnvironment(),
      LATER,
      async (folders) => {
        seen.push(...folders);
        return folders.map((folder) => readFileSync(join(folder, 'file.txt'), 'utf8'));
      }
    );

    expect(done).toEqual({ result: ['1', '2'] });
    expect(seen).toHaveLength(2);
    expect(existsSync(dirname(seen[0] ?? ''))).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
    expect(git(repo, 'branch', '--list').trim()).toBe('* main');
  });

  test('removes the checkouts when the work throws, and throws what it threw', async () => {
    const repo = twoCommits();
    const seen: string[] = [];

    const run = withCheckouts(repo, ['one'], gitEnvironment(), LATER, async (folders) => {
      seen.push(...folders);
      throw new Error('boom');
    });

    await expect(run).rejects.toThrow('boom');
    expect(existsSync(dirname(seen[0] ?? ''))).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test('says a ref that names no commit is missing, and makes no checkout', async () => {
    const repo = twoCommits();
    let ran = false;

    const done = await withCheckouts(repo, ['one', 'nope'], gitEnvironment(), LATER, async () => {
      ran = true;
    });

    expect(done).toEqual({ problem: { kind: 'missing', ref: 'nope' } });
    expect(ran).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test('says a ref that looks like an option is missing', async () => {
    const repo = twoCommits();

    const done = await withCheckouts(repo, ['--all'], gitEnvironment(), LATER, async () => {});

    expect(done).toEqual({ problem: { kind: 'missing', ref: '--all' } });
  });

  test('says a folder that is no repository failed, in git’s words', async () => {
    const folder = tempFolder();

    const done = await withCheckouts(folder, ['main'], gitEnvironment(), LATER, async () => {});

    expect(done).toEqual({
      problem: { kind: 'failed', message: expect.stringMatching(/not a git repository/) }
    });
  });

  test('says there is no git when the PATH holds none, and makes no checkout', async () => {
    const repo = twoCommits();

    const done = await withCheckouts(
      repo,
      ['main'],
      { ...gitEnvironment(), PATH: tempFolder() },
      LATER,
      async () => {}
    );

    expect(done).toEqual({ problem: { kind: 'no_git' } });
  });

  test('checks out a commit by its full hash and an annotated tag by the commit it names', async () => {
    const repo = twoCommits();
    git(repo, 'tag', '-a', 'v1', '-m', 'the first', 'one');
    const hash = git(repo, 'rev-parse', 'main~1').trim();

    const done = await withCheckouts(repo, [hash, 'v1'], gitEnvironment(), LATER, async (folders) =>
      folders.map((folder) => readFileSync(join(folder, 'file.txt'), 'utf8'))
    );

    expect(done).toEqual({ result: ['1', '1'] });
  });

  test('says a ref that names a tree, not a commit, is missing', async () => {
    const repo = twoCommits();

    const done = await withCheckouts(
      repo,
      ['main^{tree}'],
      gitEnvironment(),
      LATER,
      async () => {}
    );

    expect(done).toEqual({ problem: { kind: 'missing', ref: 'main^{tree}' } });
  });

  test('removes the first checkout when the second fails, and makes the work not run', async () => {
    // 1. A repository whose second commit's file is gone from its objects: the commit resolves,
    // its checkout fails
    const repo = twoCommits();
    const blob = git(repo, 'rev-parse', 'main:file.txt').trim();
    rmSync(join(repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));

    // 2. The checkouts made in a folder of this test's own, so what is left is seen
    const temporary = tempFolder();
    let ran = false;

    const done = await withCheckouts(
      repo,
      ['one', 'main'],
      gitEnvironment(),
      LATER,
      async () => {
        ran = true;
      },
      temporary
    );

    // 3. A failure in git's words, and nothing left: no worktree, no folder
    expect(done).toEqual({
      problem: { kind: 'failed', message: expect.stringMatching(/unable to read|Could not reset/) }
    });
    expect(ran).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
    expect(readdirSync(temporary)).toEqual([]);
  });

  test('removes a checkout from the list that git would not remove with its folder there', async () => {
    // The work makes the first checkout one git refuses: its `.git` file names no repository
    const repo = twoCommits();
    const temporary = tempFolder();

    const done = await withCheckouts(
      repo,
      ['one', 'main'],
      gitEnvironment(),
      LATER,
      async ([first = '']) => {
        writeFileSync(join(first, '.git'), 'nothing');
      },
      temporary
    );

    expect(done).toEqual({ result: undefined });
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
    expect(readdirSync(temporary)).toEqual([]);
  });

  test("leaves the list's other worktrees, also one whose folder can't be seen from here", async () => {
    const repo = twoCommits();
    const elsewhere = join(tempFolder(), 'elsewhere');
    git(repo, 'worktree', 'add', '--detach', '--quiet', elsewhere, 'main');
    rmSync(elsewhere, { recursive: true });

    await withCheckouts(repo, ['one'], gitEnvironment(), LATER, async () => {});

    expect(listed(repo)).toEqual([`worktree ${repo}`, `worktree ${elsewhere}`]);
  });

  test("names the temporary folder after the run's place, process and latest end, so a later run can tell whose it is", async () => {
    const repo = twoCommits();
    const seen: string[] = [];

    await withCheckouts(repo, ['one', 'main'], gitEnvironment(), LATER, async (folders) => {
      seen.push(...folders);
    });

    expect(basename(dirname(seen[0] ?? ''))).toStartWith(
      `worktrees-of-${HERE}-${process.pid}-${Math.ceil(LATER / 1000)}-`
    );
    expect(basename(seen[0] ?? '')).toBe('checkout-0');
    expect(basename(seen[1] ?? '')).toBe('checkout-1');
    expect(dirname(seen[1] ?? '')).toBe(dirname(seen[0] ?? ''));
  });
});

// The id a process had that has ended, which no process has now
function deadProcess(): number {
  return Bun.spawnSync([process.execPath, '-e', '']).pid;
}

// The name of the temporary folder of a run in this place that may still be going: its process's
// id, and what follows the mark
function folderOf(processId: number, name = 'abc123'): string {
  return `worktrees-of-${HERE}-${processId}-${Math.ceil(LATER / 1000)}-${name}`;
}

// A checkout of `main` as a run that was killed leaves it: registered with the repository, in a
// folder of `root` of the name given, with its folder on disk
function leftIn(repo: string, root: string, name: string): string {
  const folder = join(root, name, 'checkout-0');
  mkdirSync(dirname(folder), { recursive: true });
  git(repo, 'worktree', 'add', '--detach', '--quiet', folder, 'main');
  return folder;
}

// The same, of a run in this place with the process id given
function leftBehind(repo: string, root: string, processId: number, name?: string): string {
  return leftIn(repo, root, folderOf(processId, name));
}

describe('sweepCheckouts', () => {
  test('keeps the checkout of a run in another place until its latest end, then removes it', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const end = Math.ceil(LATER / 1000);
    const foreign = leftIn(repo, root, `worktrees-of-bb22-${deadProcess()}-${end}-abc123`);
    const at = (now: number) => ({ place: HERE, now, isRunning: () => false });

    const inTime = sweepCheckouts(repo, gitEnvironment(), root, at(end * 1000));
    const listedInTime = listed(repo);
    const there = existsSync(foreign);
    const outOfTime = sweepCheckouts(repo, gitEnvironment(), root, at(end * 1000 + 1));

    expect(inTime).toEqual([]);
    expect(listedInTime).toEqual([`worktree ${repo}`, `worktree ${foreign}`]);
    expect(there).toBe(true);
    expect(outOfTime).toEqual([foreign]);
    expect(existsSync(foreign)).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test("keeps a run elsewhere whose folder can't be seen from here on the list, when it removes another", () => {
    const repo = twoCommits();
    const root = tempFolder();
    const elsewhere = tempFolder();
    const name = `worktrees-of-bb22-${deadProcess()}-${Math.ceil(LATER / 1000)}-abc123`;
    const foreign = leftIn(repo, elsewhere, name);
    rmSync(elsewhere, { recursive: true });
    const mine = leftBehind(repo, root, deadProcess());

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([mine]);
    expect(listed(repo)).toEqual([`worktree ${repo}`, `worktree ${foreign}`]);
  });

  test('keeps a folder a 0.1 release named, by the process id alone', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const old = leftIn(repo, root, `worktrees-${deadProcess()}-abc123`);

    expect(sweepCheckouts(repo, gitEnvironment(), root)).toEqual([]);
    expect(existsSync(old)).toBe(true);
  });

  test('removes the checkout of a process that is gone from the repository and the disk', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());

    expect(listed(repo)).toHaveLength(2);

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([folder]);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(dirname(folder))).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
    expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain('prunable');
  });

  test('removes every checkout of every dead run, and keeps the folder of a live one', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const first = leftBehind(repo, root, deadProcess(), 'one');
    const second = leftBehind(repo, root, deadProcess(), 'two');
    const live = leftBehind(repo, root, process.pid, 'three');

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept.toSorted()).toEqual([first, second].toSorted());
    expect(existsSync(live)).toBe(true);
    expect(listed(repo)).toEqual([`worktree ${repo}`, `worktree ${live}`]);
  });

  test('keeps the checkout of a process that still runs, by the check it is given', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, 4242);
    const asked: number[] = [];

    const kept = sweepCheckouts(repo, gitEnvironment(), root, {
      ...ownSweeper(),
      isRunning: (id) => {
        asked.push(id);
        return true;
      }
    });
    const gone = sweepCheckouts(repo, gitEnvironment(), root, {
      ...ownSweeper(),
      isRunning: () => false
    });

    expect(kept).toEqual([]);
    expect(asked).toEqual([4242]);
    expect(gone).toEqual([folder]);
    expect(existsSync(folder)).toBe(false);
  });

  test('keeps a worktree of a dead run whose name is not bfloo checkout-<n>', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const other = join(root, folderOf(deadProcess()), 'other');
    mkdirSync(dirname(other), { recursive: true });
    git(repo, 'worktree', 'add', '--detach', '--quiet', other, 'main');

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([]);
    expect(existsSync(other)).toBe(true);
    expect(listed(repo)).toHaveLength(2);
  });

  test("keeps the repository's own worktrees, whatever they are called", () => {
    const repo = twoCommits();
    const root = tempFolder();
    const outside = join(tempFolder(), 'checkout-0');
    git(repo, 'worktree', 'add', '--detach', '--quiet', outside, 'main');
    const named = join(root, 'elsewhere', folderOf(deadProcess()), 'checkout-0');
    mkdirSync(dirname(named), { recursive: true });
    git(repo, 'worktree', 'add', '--detach', '--quiet', named, 'main');
    const plain = join(root, 'worktrees-feature');
    git(repo, 'worktree', 'add', '--detach', '--quiet', plain, 'main');
    const old = join(root, 'worktrees-abc123', 'checkout-0');
    mkdirSync(dirname(old), { recursive: true });
    git(repo, 'worktree', 'add', '--detach', '--quiet', old, 'main');

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([]);
    expect(listed(repo)).toHaveLength(5);
    expect([outside, named, plain, old].map((folder) => existsSync(folder))).toEqual([
      true,
      true,
      true,
      true
    ]);
  });

  test("keeps another repository's checkouts, though their names and process are bfloo's", () => {
    const repo = twoCommits();
    const other = twoCommits();
    const root = tempFolder();
    const foreign = leftBehind(other, root, deadProcess());

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([]);
    expect(existsSync(foreign)).toBe(true);
    expect(listed(other)).toHaveLength(2);
  });

  test('keeps a checkout that is a symbolic link, and what it points at', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());
    const elsewhere = join(tempFolder(), 'precious');
    renameSync(folder, elsewhere);
    symlinkSync(elsewhere, folder);

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([]);
    expect(existsSync(join(elsewhere, 'file.txt'))).toBe(true);
    expect(listed(repo)).toEqual([`worktree ${repo}`, `worktree ${folder}`]);
  });

  test('keeps a checkout in a temporary folder that is a symbolic link', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());
    const moved = join(tempFolder(), 'moved');
    renameSync(dirname(folder), moved);
    symlinkSync(moved, dirname(folder));

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([]);
    expect(existsSync(join(moved, 'checkout-0', 'file.txt'))).toBe(true);
  });

  test('keeps a checkout, and its temporary folder, that another user owns', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());
    const another = (process.getuid?.() ?? 0) + 1;

    const swept = sweepCheckouts(repo, gitEnvironment(), root, ownSweeper(), another);

    expect(swept).toEqual([]);
    expect(existsSync(folder)).toBe(true);
  });

  test('removes the registration of a checkout whose folder is gone, as nothing is there to remove', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());
    rmSync(dirname(folder), { recursive: true });

    const swept = sweepCheckouts(repo, gitEnvironment(), root);

    expect(swept).toEqual([folder]);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test('keeps what else a temporary folder holds, and removes the checkout beside it', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());
    writeFileSync(join(dirname(folder), 'notes.txt'), 'not ours');

    sweepCheckouts(repo, gitEnvironment(), root);

    expect(existsSync(folder)).toBe(false);
    expect(readFileSync(join(dirname(folder), 'notes.txt'), 'utf8')).toBe('not ours');
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });

  test('finds a checkout when the temporary folder is reached through a link', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const link = join(tempFolder(), 'link');
    symlinkSync(root, link);
    const folder = leftBehind(repo, root, deadProcess());

    const swept = sweepCheckouts(repo, gitEnvironment(), link);

    expect(swept).toEqual([folder]);
    expect(existsSync(folder)).toBe(false);
  });

  test('sweeps nothing, and says nothing, for a folder that is no repository, or with no git', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const folder = leftBehind(repo, root, deadProcess());

    expect(sweepCheckouts(tempFolder(), gitEnvironment(), root)).toEqual([]);
    expect(sweepCheckouts(repo, { ...gitEnvironment(), PATH: tempFolder() }, root)).toEqual([]);
    expect(sweepCheckouts(repo, gitEnvironment(), join(root, 'missing'))).toEqual([]);
    expect(existsSync(folder)).toBe(true);
  });

  test('takes a dead run off the list whose folder was already deleted, as another beside it', () => {
    const repo = twoCommits();
    const root = tempFolder();
    const gone = leftBehind(repo, root, deadProcess(), 'gone');
    const there = leftBehind(repo, root, deadProcess(), 'there');
    rmSync(dirname(gone), { recursive: true });

    sweepCheckouts(repo, gitEnvironment(), root);

    expect(existsSync(there)).toBe(false);
    expect(listed(repo)).toEqual([`worktree ${repo}`]);
  });
});
