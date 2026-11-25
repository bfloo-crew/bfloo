// The build of one target against a fake `bun`, so no real install or build runs: a tree made from
// a commit and from a folder, the install and the build run in it as the repository says, the
// binary published, and a failure at any step caching nothing and leaving no tree. The real git
// and tar make the trees, and nothing is ever written in the folder the content comes from

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment } from '../git.ts';
import { tempFolder } from '../temp-folder.ts';
import { buildTarget, spawnRunner } from './build.ts';
import { fingerprintFolder, fingerprintRef, readGit } from './fingerprint.ts';
import type { Keyed, Outcome, Runner } from './types.ts';

// What besides the files goes into a key
const FACTS = { bunVersion: '1.4.4', platform: 'test-arm64' };

// The environment git gets: none of the developer's settings
const ENV = gitEnvironment();

// What a fake `bun` is called, so the fake runner knows which calls are its own
const FAKE_BUN = 'fake-bun';

// What the fake binary holds
const FAKE_BINARY = 'a binary';

// One call the fake runner saw: the command, the folder it ran in, and what was in that folder at
// that moment: its files, and its package.json's text
interface Call {
  command: readonly string[];
  cwd: string;
  files: string[];
  packageJson: string;
}

// What the fake `bun` does for each of its calls: its outcome, and whether the build writes the
// binary
interface Script {
  install?: Outcome;
  build?: Outcome;
  writesBinary?: boolean;
}

// The files in a folder, all the way down, as paths from it
function filesIn(folder: string, below = ''): string[] {
  return readdirSync(join(folder, below), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesIn(folder, join(below, entry.name)) : [join(below, entry.name)]
  );
}

// A runner whose `bun` is fake: it records each call, answers `install` and `run build` as the
// script says, and writes the binary where the repository's build does; every other program
// (git, tar) is the real one
function fakeRunner(script: Script = {}): { run: Runner; calls: Call[] } {
  const calls: Call[] = [];
  const run: Runner = async (command, cwd) => {
    if (command[0] !== FAKE_BUN) {
      return spawnRunner(command, cwd);
    }
    calls.push({
      command,
      cwd,
      files: filesIn(cwd),
      packageJson: readFileSync(join(cwd, 'package.json'), 'utf8')
    });
    if (command[1] === 'install') {
      return script.install ?? { code: 0, output: '' };
    }
    if (script.writesBinary !== false) {
      mkdirSync(join(cwd, 'packages', 'cli', 'dist'), { recursive: true });
      writeFileSync(join(cwd, 'packages', 'cli', 'dist', 'bfloo'), FAKE_BINARY);
    }
    return script.build ?? { code: 0, output: '' };
  };
  return { run, calls };
}

// A repository that looks like a checkout, with a file git ignores, committed
function sourceRepo(): string {
  const repo = createRepo();
  mkdirSync(join(repo, 'packages', 'cli', 'scripts'), { recursive: true });
  writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace"}\n');
  writeFileSync(join(repo, 'bun.lock'), '{}\n');
  writeFileSync(join(repo, 'packages', 'cli', 'scripts', 'build.ts'), '// the build\n');
  writeFileSync(join(repo, '.gitignore'), 'dist\nnode_modules\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--message', 'first');
  return repo;
}

// The key of a commit, and what to build from
function refKeyed(repo: string): Keyed {
  const keyed = fingerprintRef(repo, git(repo, 'rev-parse', 'HEAD').trim(), FACTS, ENV);
  if ('problem' in keyed) {
    throw new Error(keyed.problem);
  }
  return keyed;
}

// The key of a folder as it is, and what to build from
function folderKeyed(repo: string): Keyed {
  const keyed = fingerprintFolder(repo, FACTS, ENV);
  if ('problem' in keyed) {
    throw new Error(keyed.problem);
  }
  return keyed;
}

// What one build is asked for, in a cache of the test's own
function request(keyed: Keyed, cache: string) {
  return { keyed, label: 'feat/x 1a2b3c4', cache, bun: FAKE_BUN };
}

// What git says of a folder's changes, read the way bfloo-dev reads it: without the optional lock
// a plain `git status` takes to refresh the index, which would write in the folder it is checking
function statusOf(repo: string): unknown {
  return readGit(repo, ['status', '--porcelain'], ENV);
}

// Everything in a folder with its modification time, for telling a folder nothing touched
function snapshot(folder: string): Record<string, number> {
  return Object.fromEntries(
    filesIn(folder).map((path) => [path, statSync(join(folder, path)).mtimeMs])
  );
}

describe('buildTarget, from a commit', () => {
  test('publishes the binary the repository’s build made, under the key', async () => {
    const repo = sourceRepo();
    const keyed = refKeyed(repo);
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner();

    const built = await buildTarget(request(keyed, cache), run);

    expect(built).toEqual({ binary: join(cache, 'builds', keyed.key, 'bfloo') });
    expect(readFileSync(join(cache, 'builds', keyed.key, 'bfloo'), 'utf8')).toBe(FAKE_BINARY);
  });

  test('installs from the lockfile as it is, with no scripts, then runs the repository’s build, each in the tree', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner();

    await buildTarget(request(refKeyed(repo), cache), run);

    expect(calls.map(({ command }) => command)).toEqual([
      [FAKE_BUN, 'install', '--frozen-lockfile', '--ignore-scripts'],
      [FAKE_BUN, 'run', 'build']
    ]);
    expect(calls[0]?.cwd.startsWith(join(cache, 'trees'))).toBe(true);
    expect(calls[1]?.cwd).toBe(calls[0]?.cwd);
  });

  test('makes the tree of the commit’s files alone: no .git, no ignored file', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner();

    await buildTarget(request(refKeyed(repo), cache), run);

    expect(calls[0]?.files.sort()).toEqual([
      '.gitignore',
      'bun.lock',
      'package.json',
      'packages/cli/scripts/build.ts'
    ]);
  });

  test('builds the commit it was asked for, not the checkout’s edits', async () => {
    const repo = sourceRepo();
    const keyed = refKeyed(repo);
    writeFileSync(join(repo, 'package.json'), '{"name":"edited"}\n');
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner();

    await buildTarget(request(keyed, cache), run);

    expect(calls[0]?.packageJson).toBe('{"name":"bfloo-workspace"}\n');
  });

  test('leaves no tree, no archive and nothing unpublished behind', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner();

    await buildTarget(request(refKeyed(repo), cache), run);

    expect(readdirSync(join(cache, 'trees'))).toEqual([]);
  });

  test('writes nothing in the repository', async () => {
    const repo = sourceRepo();
    const keyed = refKeyed(repo);
    const before = [snapshot(repo), statusOf(repo)];
    const { run } = fakeRunner();

    await buildTarget(request(keyed, join(tempFolder(), 'cache')), run);

    expect([snapshot(repo), statusOf(repo)]).toEqual(before);
  });

  test('says a commit git cannot archive is a git problem, and leaves no tree', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const keyed: Keyed = {
      key: 'abc',
      source: { kind: 'ref', repository: repo, commit: 'f'.repeat(40) }
    };
    const { run } = fakeRunner();

    const built = await buildTarget(request(keyed, cache), run);

    expect(built).toEqual({
      problem: {
        kind: 'git',
        where: repo,
        output: ['fatal: not a tree object: ffffffffffffffffffffffffffffffffffffffff']
      }
    });
    expect(readdirSync(join(cache, 'trees'))).toEqual([]);
  });
});

describe('buildTarget, from a folder', () => {
  test('puts in the tree exactly the files git lists: tracked, edited and new, none ignored or deleted', async () => {
    const repo = sourceRepo();
    writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace","edited":true}\n');
    writeFileSync(join(repo, 'new.ts'), 'x\n');
    mkdirSync(join(repo, 'dist'));
    writeFileSync(join(repo, 'dist', 'bfloo'), 'an old binary');
    mkdirSync(join(repo, 'node_modules'));
    writeFileSync(join(repo, 'node_modules', 'dep.js'), 'x');
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner();

    await buildTarget(request(folderKeyed(repo), cache), run);

    expect(calls[0]?.files.sort()).toEqual([
      '.gitignore',
      'bun.lock',
      'new.ts',
      'package.json',
      'packages/cli/scripts/build.ts'
    ]);
  });

  test('builds the folder’s edits, as they are', async () => {
    const repo = sourceRepo();
    writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace","edited":true}\n');
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner();

    await buildTarget(request(folderKeyed(repo), cache), run);

    expect(calls[0]?.packageJson).toBe('{"name":"bfloo-workspace","edited":true}\n');
  });

  test('writes nothing in the folder: not a file, not a date, not its git state', async () => {
    const repo = sourceRepo();
    writeFileSync(join(repo, 'new.ts'), 'x\n');
    const keyed = folderKeyed(repo);
    const before = [snapshot(repo), statusOf(repo)];
    const { run } = fakeRunner();

    await buildTarget(request(keyed, join(tempFolder(), 'cache')), run);

    expect([snapshot(repo), statusOf(repo)]).toEqual(before);
  });

  test('publishes the binary under the folder’s key and leaves no tree', async () => {
    const repo = sourceRepo();
    const keyed = folderKeyed(repo);
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner();

    const built = await buildTarget(request(keyed, cache), run);

    expect(built).toEqual({ binary: join(cache, 'builds', keyed.key, 'bfloo') });
    expect(readdirSync(join(cache, 'trees'))).toEqual([]);
  });
});

describe('buildTarget, when a step fails', () => {
  test('reports a failed install with its output, builds nothing, caches nothing, leaves no tree', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner({
      install: { code: 1, output: 'error: offline\nerror: left-pad is not in the cache\n' }
    });

    const built = await buildTarget(request(refKeyed(repo), cache), run);

    expect(built).toEqual({
      problem: {
        kind: 'install',
        label: 'feat/x 1a2b3c4',
        output: ['error: offline', 'error: left-pad is not in the cache']
      }
    });
    expect(calls).toHaveLength(1);
    expect(existsSync(join(cache, 'builds'))).toBe(false);
    expect(readdirSync(join(cache, 'trees'))).toEqual([]);
  });

  test('says a lockfile out of date as that, never installing loosely', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run, calls } = fakeRunner({
      install: { code: 1, output: 'error: lockfile had changes, but lockfile is frozen\n' }
    });

    const built = await buildTarget(request(refKeyed(repo), cache), run);

    expect(built).toEqual({
      problem: {
        kind: 'lockfile',
        label: 'feat/x 1a2b3c4',
        output: ['error: lockfile had changes, but lockfile is frozen']
      }
    });
    expect(calls.map(({ command }) => command)).toEqual([
      [FAKE_BUN, 'install', '--frozen-lockfile', '--ignore-scripts']
    ]);
  });

  test('reports a failed build with its output, caches nothing, leaves no tree', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner({
      build: { code: 1, output: 'error: Could not resolve "./missing.ts"\r\n\r\n' },
      writesBinary: false
    });

    const built = await buildTarget(request(refKeyed(repo), cache), run);

    expect(built).toEqual({
      problem: {
        kind: 'build',
        label: 'feat/x 1a2b3c4',
        output: ['error: Could not resolve "./missing.ts"']
      }
    });
    expect(existsSync(join(cache, 'builds'))).toBe(false);
    expect(readdirSync(join(cache, 'trees'))).toEqual([]);
  });

  test('does not cache a binary a failed build left in the tree', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner({ build: { code: 1, output: 'error: late failure' } });

    await buildTarget(request(refKeyed(repo), cache), run);

    expect(existsSync(join(cache, 'builds'))).toBe(false);
  });

  test('reports a build that exits well and writes no binary', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner({ writesBinary: false });

    const built = await buildTarget(request(refKeyed(repo), cache), run);

    expect(built).toEqual({
      problem: {
        kind: 'build',
        label: 'feat/x 1a2b3c4',
        output: ['The build wrote no packages/cli/dist/bfloo.']
      }
    });
  });

  test('says a program a signal ended as a failure', async () => {
    const repo = sourceRepo();
    const cache = join(tempFolder(), 'cache');
    const { run } = fakeRunner({ install: { code: null, output: 'Killed' } });

    const built = await buildTarget(request(refKeyed(repo), cache), run);

    expect(built).toEqual({
      problem: { kind: 'install', label: 'feat/x 1a2b3c4', output: ['Killed'] }
    });
  });
});

describe('spawnRunner', () => {
  test('gives the exit code and what the program wrote on both streams', async () => {
    const outcome = await spawnRunner(['sh', '-c', 'echo out; echo err >&2; exit 3'], tempFolder());

    expect(outcome).toEqual({ code: 3, output: 'out\nerr\n' });
  });

  test('runs the program in the folder it is given', async () => {
    const folder = tempFolder();

    const outcome = await spawnRunner(['pwd'], folder);

    expect(outcome).toEqual({ code: 0, output: `${folder}\n` });
  });

  test('gives no exit code for a program a signal ended', async () => {
    const outcome = await spawnRunner(['sh', '-c', 'kill -9 $$'], tempFolder());

    expect(outcome).toEqual({ code: null, output: '' });
  });

  test('gives the program no input', async () => {
    const outcome = await spawnRunner(['cat'], tempFolder());

    expect(outcome).toEqual({ code: 0, output: '' });
  });
});
