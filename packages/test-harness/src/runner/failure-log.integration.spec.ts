// The log of a failed run on disk: where it is written, that no run overwrites another's, how the
// folder is pruned (a log and the JSON beside it are one run), and the commit and the root a real
// git gives

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git } from '../git.ts';
import { runProcess } from '../process.ts';
import { tempFolder } from '../temp-folder.ts';
import {
  commitOf,
  FAILURE_LOG_FOLDER,
  type FailureLog,
  failuresName,
  KEPT_LOGS,
  logName,
  pruneLogs,
  rootOf,
  writeFailureLog
} from './failure-log.ts';

// A log of a run that failed, whose package and process the test chooses
function failureLog(packageName: string, pid: number, date = new Date()): FailureLog {
  return {
    date,
    pid,
    packageName,
    folder: '/somewhere',
    commit: 'abc1234, clean',
    flags: [],
    steps: [{ name: 'Quick lane', exitCode: 1, output: '(fail) it broke [1ms]\n' }]
  };
}

// A folder of logs: one for each minute of an hour, the first of the hour the oldest
function logsFolderWith(count: number): { folder: string; names: string[] } {
  const folder = join(tempFolder(), FAILURE_LOG_FOLDER);
  mkdirSync(folder);
  const names = Array.from({ length: count }, (_, minute) =>
    logName(new Date(Date.UTC(2026, 10, 1, 8, minute)), 'old', 1)
  );
  for (const name of names) {
    writeFileSync(join(folder, name), 'old log\n');
  }
  return { folder, names };
}

// Writes the JSON of failures beside each of the given logs of a folder
function writeJsonsBeside(folder: string, logs: string[]): void {
  for (const name of logs) {
    writeFileSync(join(folder, failuresName(name)), '{}\n');
  }
}

// Removes the given logs from a folder, leaving whatever is beside them
function removeLogs(folder: string, logs: string[]): void {
  for (const name of logs) {
    rmSync(join(folder, name));
  }
}

describe('writeFailureLog', () => {
  test('writes the log under the logs folder at the root, and says its path', () => {
    const root = tempFolder();

    const date = new Date('2026-11-23T14:15:02Z');

    const written = writeFailureLog(root, failureLog('@bfloo/cli', 7, date));

    expect(written).toEqual({
      path: join(root, FAILURE_LOG_FOLDER, logName(date, '@bfloo/cli', 7))
    });
  });

  test('writes the text of the log into the file', () => {
    const root = tempFolder();

    const written = writeFailureLog(root, failureLog('@bfloo/cli', 7));

    expect('path' in written && readFileSync(written.path, 'utf8')).toContain(
      'Failed tests: none named. The run failed some other way; what it printed is below.'
    );
  });

  test('keeps two runs of two packages apart, and two runs of one package at once', () => {
    const root = tempFolder();
    const date = new Date('2026-11-23T14:15:02Z');

    writeFailureLog(root, failureLog('@bfloo/cli', 1, date));
    writeFailureLog(root, failureLog('@bfloo/words', 1, date));
    writeFailureLog(root, failureLog('@bfloo/cli', 2, date));

    expect(readdirSync(join(root, FAILURE_LOG_FOLDER)).sort()).toEqual([
      '2026-11-23T141502Z-bfloo-cli-1.log',
      '2026-11-23T141502Z-bfloo-cli-2.log',
      '2026-11-23T141502Z-bfloo-words-1.log'
    ]);
  });

  test('never overwrites a log of the same name, and says so', () => {
    const root = tempFolder();
    const date = new Date('2026-11-23T14:15:02Z');
    const first = writeFailureLog(root, failureLog('@bfloo/cli', 1, date));

    const second = writeFailureLog(root, {
      ...failureLog('@bfloo/cli', 1, date),
      steps: [{ name: 'Quick lane', exitCode: 1, output: 'second run\n' }]
    });

    expect('problem' in second).toBe(true);
    expect('path' in first && readFileSync(first.path, 'utf8')).not.toContain('second run');
  });

  test('says why it could not write instead of throwing', () => {
    const root = tempFolder();
    writeFileSync(join(root, FAILURE_LOG_FOLDER), 'a file where the folder goes');

    const written = writeFailureLog(root, failureLog('@bfloo/cli', 1));

    expect('problem' in written).toBe(true);
  });

  test('prunes the folder to the newest logs after writing', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS + 3);

    writeFailureLog(join(folder, '..'), failureLog('@bfloo/cli', 1));

    expect(readdirSync(folder)).toHaveLength(KEPT_LOGS);
    expect(existsSync(join(folder, names[0] ?? ''))).toBe(false);
  });
});

describe('pruneLogs', () => {
  test('keeps the newest logs and removes the oldest', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS + 5);

    pruneLogs(folder, '');

    expect(readdirSync(folder).sort()).toEqual(names.slice(5));
  });

  test('keeps all when there are no more than it keeps', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS);

    pruneLogs(folder, '');

    expect(readdirSync(folder).sort()).toEqual(names);
  });

  test('never removes a file that is not named as a log', () => {
    const { folder } = logsFolderWith(KEPT_LOGS + 2);
    writeFileSync(join(folder, 'notes.txt'), 'someone wrote this');
    writeFileSync(join(folder, 'a.log'), 'neither is this');

    pruneLogs(folder, '');

    expect(
      readdirSync(folder)
        .filter((name) => !name.startsWith('2026'))
        .sort()
    ).toEqual(['a.log', 'notes.txt']);
  });

  test('counts a log and its JSON as one run: kept together, removed together', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS + 3);
    writeJsonsBeside(folder, names);

    pruneLogs(folder, '');

    expect(readdirSync(folder).sort()).toEqual(
      names.slice(3).flatMap((name) => [failuresName(name), name])
    );
  });

  test('counts a JSON whose log is gone as a run of its own, kept or removed by its age', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS + 2);
    // The oldest run and the newest lost their logs: each JSON alone is still a run
    const oldest = names[0] ?? '';
    const newest = names.at(-1) ?? '';
    writeJsonsBeside(folder, [oldest, newest]);
    removeLogs(folder, [oldest, newest]);

    pruneLogs(folder, '');

    // 22 runs, so the two oldest go, the orphan JSON among them, and the newest orphan stays
    expect(existsSync(join(folder, failuresName(oldest)))).toBe(false);
    expect(existsSync(join(folder, failuresName(newest)))).toBe(true);
    expect(readdirSync(folder)).toHaveLength(KEPT_LOGS);
  });

  test('keeps the run of the file it was told to keep, both files, among the oldest', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS + 2);
    const oldest = names[0] ?? '';
    writeFileSync(join(folder, failuresName(oldest)), '{}\n');

    pruneLogs(folder, failuresName(oldest));

    expect([
      existsSync(join(folder, oldest)),
      existsSync(join(folder, failuresName(oldest)))
    ]).toEqual([true, true]);
  });

  test('never removes a .json that is not named as a run', () => {
    const { folder } = logsFolderWith(KEPT_LOGS + 2);
    writeFileSync(join(folder, 'notes.json'), '{}\n');

    pruneLogs(folder, '');

    expect(existsSync(join(folder, 'notes.json'))).toBe(true);
  });

  test('never removes the log it was told to keep, even when it is among the oldest', () => {
    const { folder, names } = logsFolderWith(KEPT_LOGS + 2);
    const oldest = names[0] ?? '';

    pruneLogs(folder, oldest);

    expect(existsSync(join(folder, oldest))).toBe(true);
  });
});

describe('commitOf', () => {
  test('says the short hash of HEAD and that the tree is clean', () => {
    const repo = createRepo();
    git(repo, 'commit', '--allow-empty', '--message', 'first', '--no-gpg-sign');

    expect(commitOf(repo)).toBe(`${git(repo, 'rev-parse', '--short', 'HEAD').trim()}, clean`);
  });

  test('says that the tree has uncommitted changes, for a new file as for a changed one', () => {
    const repo = createRepo();
    git(repo, 'commit', '--allow-empty', '--message', 'first', '--no-gpg-sign');
    writeFileSync(join(repo, 'new.txt'), 'not committed');

    expect(commitOf(repo)).toBe(
      `${git(repo, 'rev-parse', '--short', 'HEAD').trim()}, with uncommitted changes`
    );
  });

  test('says unknown outside a repository', () => {
    expect(commitOf(tempFolder())).toBe('unknown, not a git repository');
  });
});

describe('commitOf and rootOf, inside a git hook', () => {
  test("answer of the folder asked about when the script's environment has a GIT_DIR of another repository", async () => {
    // 1. A repository with a commit, a folder inside it, and another repository, the hook's
    const repo = createRepo('asked');
    git(repo, 'commit', '--allow-empty', '--message', 'first', '--no-gpg-sign');
    mkdirSync(join(repo, 'packages', 'x'), { recursive: true });
    const hook = createRepo('hook');

    // 2. A child process that asks, started with the variable a hook exports: a child inherits the
    // environment Bun started with, not later changes to `process.env` (Bun 1.4.4, as of
    // 2026-12-01), so the variable is given at its start
    const script =
      `import { commitOf, rootOf } from ${JSON.stringify(join(import.meta.dirname, 'failure-log.ts'))};\n` +
      `console.log(JSON.stringify([commitOf(${JSON.stringify(repo)}), rootOf(${JSON.stringify(join(repo, 'packages', 'x'))})]));\n`;
    const run = await runProcess([process.execPath, '-e', script], {
      cwd: tempFolder(),
      env: { PATH: process.env.PATH ?? '', GIT_DIR: join(hook, '.git') }
    });

    // 3. The commit and the root are the asked folder's
    expect(JSON.parse(run.stdout)).toEqual([
      `${git(repo, 'rev-parse', '--short', 'HEAD').trim()}, clean`,
      repo
    ]);
  });
});

describe('rootOf', () => {
  test('is the repository root from a folder inside it', () => {
    const repo = createRepo();
    mkdirSync(join(repo, 'packages', 'x'), { recursive: true });

    expect(rootOf(join(repo, 'packages', 'x'))).toBe(repo);
  });

  test('is the folder itself outside a repository', () => {
    const folder = tempFolder();

    expect(rootOf(folder)).toBe(folder);
  });
});
