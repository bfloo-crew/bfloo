// bfloo-dev's launcher run as a person runs it, in a home folder of the test's own, so nothing real
// is touched: its own words (`use`, `which`, `clean`, `--dev-help`) and what they say, the 125 of a
// call it cannot carry out, `install` and `uninstall` into a folder of the test's own, and, last,
// the suite's only real build: the installed command pointed at a commit of a repository made from
// this one, giving exactly what the built binary gives

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';

import { checkoutRepo } from './dev-cli/checkout.fixtures.ts';
import { MADE_BY } from './dev-cli/constants.ts';
import { createRepo, git, gitEnvironment } from './git.ts';
import { runProcess } from './process.ts';

// The launcher under test, run from source
const DEV_CLI = join(import.meta.dirname, 'dev-cli.ts');

// This repository's own folder, which the last suite makes a repository from
const THIS_REPOSITORY = join(import.meta.dirname, '..', '..', '..');

// A place bfloo-dev works in: a home folder, the checkout in it that bfloo-dev runs by default,
// and the folders it keeps its things in, all made new for the test
interface Place {
  home: string;
  repo: string;
  cache: string;
  env: Record<string, string>;
}

// Makes a place: the checkout is `~/bfloo`, so paths read as a person writes them
function place(): Place {
  const repo = checkoutRepo('bfloo');
  const home = dirname(repo);
  return {
    home,
    repo,
    cache: join(home, '.cache', 'bfloo-dev'),
    env: {
      ...gitEnvironment(),
      HOME: home,
      BFLOO_DEV_REPOSITORY: repo,
      BFLOO_DEV_ORIGIN: 'chore/dev-cli b49dc18'
    }
  };
}

// Runs the launcher from source with arguments, in the place, from a folder of its own
function launcher(where: Place, args: readonly string[], cwd = where.home) {
  return runProcess([process.execPath, '--no-env-file', DEV_CLI, ...args], {
    cwd,
    env: where.env
  });
}

// The short commit a repository is at
function shortHead(repo: string): string {
  return git(repo, 'rev-parse', '--short=7', 'HEAD').trim();
}

// A `which` text with the key of the build, which depends on this Bun, made the same every time
function withoutKey(text: string): string {
  return text.replace(/build [0-9a-f]{8}:/, 'build <key>:');
}

describe('--dev-help and a bare call', () => {
  test('say what each call does and where the launcher came from, on stdout, with exit code 0', async () => {
    const where = place();

    const run = await launcher(where, ['--dev-help']);

    expect(run.exitCode).toBe(0);
    expect(run.stderr).toBe('');
    expect(run.stdout).toContain('bfloo-dev use [<branch or folder>]\n');
    expect(run.stdout).toEndWith('Its launcher came from chore/dev-cli b49dc18.\n');
  });

  test('give the same help for a bare call from the repository’s script', async () => {
    const where = place();

    const [bare, asked] = await Promise.all([launcher(where, []), launcher(where, ['--dev-help'])]);

    expect(bare).toEqual(asked);
  });
});

describe('use, which and clean', () => {
  test('say what is run by default: the checkout, as it is, not built yet', async () => {
    const where = place();

    const run = await launcher(where, ['which']);

    expect(run.exitCode).toBe(0);
    expect(withoutKey(run.stdout)).toBe(
      `bfloo-dev runs ~/bfloo (a folder, on main), at ${shortHead(where.repo)}\n` +
        '  build <key>: not built yet\n'
    );
  });

  test('say a checkout with uncommitted changes has them', async () => {
    const where = place();
    writeFileSync(join(where.repo, 'new.ts'), 'x\n');

    const run = await launcher(where, ['which']);

    expect(withoutKey(run.stdout)).toBe(
      `bfloo-dev runs ~/bfloo (a folder, on main, with uncommitted changes), at ${shortHead(where.repo)}\n` +
        '  build <key>: not built yet\n'
    );
  });

  test('point at a branch, keep it, and say it follows the branch', async () => {
    const where = place();
    git(where.repo, 'branch', 'feat/x');

    const used = await launcher(where, ['use', 'feat/x']);
    const which = await launcher(where, ['which']);

    expect(used).toEqual({
      exitCode: 0,
      signal: null,
      stdout: `✓ bfloo-dev runs feat/x (a branch, now at ${shortHead(where.repo)})\n`,
      stderr: ''
    });
    expect(withoutKey(which.stdout)).toBe(
      `bfloo-dev runs feat/x (a branch), at ${shortHead(where.repo)}\n  build <key>: not built yet\n`
    );
  });

  test('point at a commit', async () => {
    const where = place();
    const short = shortHead(where.repo);

    const used = await launcher(where, ['use', short]);

    expect(used.stdout).toBe(`✓ bfloo-dev runs ${short} (a commit)\n`);
  });

  test('point at a folder, as typed from where it is run', async () => {
    const where = place();
    const other = checkoutRepo('other');

    const used = await launcher(where, ['use', './other'], dirname(other));

    expect(used.stdout).toBe(`✓ bfloo-dev runs ${other} (a folder, as it is)\n`);
  });

  test('point at the default again, and forget what was kept', async () => {
    const where = place();
    git(where.repo, 'branch', 'feat/x');
    await launcher(where, ['use', 'feat/x']);

    const used = await launcher(where, ['use']);

    expect(used.stdout).toBe('✓ bfloo-dev runs ~/bfloo (a folder, as it is), its default\n');
    expect(existsSync(join(where.home, '.config', 'bfloo-dev', 'target'))).toBe(false);
  });

  test('refuse a ref the repository does not have, never fetching, with 125, and keep nothing', async () => {
    const where = place();

    const run = await launcher(where, ['use', 'feat/new']);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        "✗ bfloo-dev: 'feat/new' is neither a branch nor a commit of ~/bfloo\n" +
        '  bfloo-dev never fetches: a branch only on GitHub needs git fetch, then origin/feat/new.\n'
    });
    expect(existsSync(join(where.home, '.config'))).toBe(false);
  });

  test('refuse a folder that is not a checkout, as typed, with 125, and keep nothing', async () => {
    const where = place();
    mkdirSync(join(where.home, 'notes'));

    const run = await launcher(where, ['use', './notes']);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        '✗ bfloo-dev: ./notes is not a checkout of this repository\n' +
        '  A folder target is the root of a checkout: the folder that holds package.json and packages/.\n'
    });
    expect(existsSync(join(where.home, '.config'))).toBe(false);
  });

  test('say a kept folder that has vanished is gone, with how to choose again', async () => {
    const where = place();
    const other = checkoutRepo('other');
    await launcher(where, ['use', other]);
    rmSync(other, { recursive: true });

    const run = await launcher(where, ['which']);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        `✗ bfloo-dev: ${other}, which it runs, no longer exists\n` +
        '  Choose another with bfloo-dev use <branch or folder>, or go back to its default with bfloo-dev use.\n'
    });
  });

  test.each([
    { args: ['use', 'a', 'b'], said: 'use takes one branch or folder, not 2.' },
    { args: ['which', 'x'], said: 'which takes no arguments, and got 1.' },
    { args: ['clean', 'x'], said: 'clean takes no arguments, and got 1.' }
  ])('refuse $args, with 125', async ({ args, said }) => {
    const where = place();

    const run = await launcher(where, args);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr: `✗ bfloo-dev: ${said}\n`
    });
  });

  test('say nothing was removed from a cache that is not there', async () => {
    const where = place();

    const run = await launcher(where, ['clean']);

    expect(run.stdout).toBe('✓ bfloo-dev removed 0 builds (0 B) from ~/.cache/bfloo-dev\n');
  });

  test('empty the cache, and say how much, leaving the kept target', async () => {
    const where = place();
    git(where.repo, 'branch', 'feat/x');
    await launcher(where, ['use', 'feat/x']);
    mkdirSync(join(where.cache, 'builds', 'abc'), { recursive: true });
    writeFileSync(join(where.cache, 'builds', 'abc', 'bfloo'), 'x'.repeat(2500));

    const run = await launcher(where, ['clean']);

    expect(run.stdout).toBe('✓ bfloo-dev removed 1 build (3 kB) from ~/.cache/bfloo-dev\n');
    expect(readFileSync(join(where.home, '.config', 'bfloo-dev', 'target'), 'utf8')).toBe(
      'feat/x\n'
    );
  });
});

describe('resolve, the shell script’s call', () => {
  test('gives 125 and prints nothing on stdout for a target that is not there', async () => {
    const where = place();

    const run = await launcher(where, ['resolve', '--at', 'feat/new', '--version']);

    expect(run.exitCode).toBe(125);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain("'feat/new' is neither a branch nor a commit of ~/bfloo");
  });

  test('gives 125 for --at with no target', async () => {
    const where = place();

    const run = await launcher(where, ['resolve', '--at']);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr: '✗ bfloo-dev: --at takes a branch, a commit or a folder.\n'
    });
  });

  test('gives 125 for an own word, which is not for it', async () => {
    const where = place();

    const run = await launcher(where, ['resolve', 'which']);

    expect(run.stderr).toBe("✗ bfloo-dev: which is bfloo-dev's own word, not for resolve.\n");
  });
});

describe('a call run from the repository’s script, not the installed command', () => {
  test('says that only the installed bfloo-dev runs bfloo, with 125', async () => {
    const where = place();

    const run = await launcher(where, ['review', '--json']);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        "✗ bfloo-dev: review is bfloo's: only the installed bfloo-dev runs bfloo\n" +
        '  Install it with bun run dev-cli install; --dev-help lists what this takes.\n'
    });
  });
});

describe('install and uninstall', () => {
  test('install the command into a folder, say what it runs, and warn when that folder is not on the PATH', async () => {
    const where = place();
    const bin = join(where.home, 'bin');

    const run = await launcher(where, ['install', '--dir', bin]);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout:
        `✓ bfloo-dev installed: ~/bin/bfloo-dev (its launcher from chore/dev-cli b49dc18)\n` +
        '  It runs bfloo built from ~/bfloo, as it is.\n' +
        '  Point it elsewhere with bfloo-dev use <branch or folder>.\n' +
        '⚠ ~/bin is not on your PATH, so your shell does not find bfloo-dev yet.\n' +
        '  Add this to your shell\'s startup file: export PATH="$HOME/bin:$PATH"\n',
      stderr: ''
    });
  });

  test('write a script that says bfloo-dev wrote it, a bundled launcher and a bunfig.toml', async () => {
    const where = place();
    const bin = join(where.home, 'bin');

    await launcher(where, ['install', '--dir', bin]);

    expect(readdirSync(bin)).toEqual(['bfloo-dev']);
    expect(readdirSync(join(where.home, '.local', 'share', 'bfloo-dev')).sort()).toEqual([
      'bunfig.toml',
      'launcher.js'
    ]);
    expect(readFileSync(join(bin, 'bfloo-dev'), 'utf8').split('\n')[1]).toBe(`# ${MADE_BY}`);
  });

  test('warn nothing when the folder is on the PATH', async () => {
    const where = place();
    const bin = join(where.home, 'bin');
    const onPath = { ...where, env: { ...where.env, PATH: `${where.env.PATH}:${bin}` } };

    const run = await launcher(onPath, ['install', '--dir', bin]);

    expect(run.stdout).not.toContain('⚠');
  });

  test('install a launcher that runs its own words: which says what the checkout is', async () => {
    const where = place();
    const bin = join(where.home, 'bin');
    await launcher(where, ['install', '--dir', bin]);

    const run = await runProcess(['sh', join(bin, 'bfloo-dev'), 'which'], {
      cwd: where.home,
      env: { HOME: where.home }
    });

    expect(run.exitCode).toBe(0);
    expect(withoutKey(run.stdout)).toBe(
      `bfloo-dev runs ~/bfloo (a folder, on main), at ${shortHead(where.repo)}\n` +
        '  build <key>: not built yet\n'
    );
  });

  test('refuse a file it did not write, with 125', async () => {
    const where = place();
    const bin = join(where.home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'bfloo-dev'), '#!/bin/sh\necho mine\n');

    const run = await launcher(where, ['install', '--dir', bin]);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        `✗ bfloo-dev: ${join(bin, 'bfloo-dev')} is not a file bfloo-dev wrote\n` +
        '  It is left as it is: remove it, or install somewhere else with --dir <folder>.\n'
    });
  });

  test('refuse a call it has no use for, with 125', async () => {
    const where = place();

    const run = await launcher(where, ['install', './bin']);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        '✗ bfloo-dev: Usage: bfloo-dev install or uninstall, then --dir <folder> if you like.\n'
    });
  });

  test('say nothing is installed where nothing is', async () => {
    const where = place();

    const run = await launcher(where, ['uninstall', '--dir', join(where.home, 'bin')]);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: '– bfloo-dev is not installed in ~/bin\n',
      stderr: ''
    });
  });

  test('refuse to remove a script it did not write, with 125, and leave it', async () => {
    const where = place();
    const bin = join(where.home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'bfloo-dev'), '#!/bin/sh\necho mine\n');

    const run = await launcher(where, ['uninstall', '--dir', bin]);

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr: '✗ bfloo-dev left ~/bin/bfloo-dev: it did not write it\n'
    });
    expect(readFileSync(join(bin, 'bfloo-dev'), 'utf8')).toBe('#!/bin/sh\necho mine\n');
  });
});

// Where Bun keeps the packages it has downloaded, so the real build installs from them and not
// from the network
function bunCache(): string {
  const run = Bun.spawnSync([process.execPath, 'pm', 'cache'], { stdin: 'ignore' });
  return run.stdout.toString().trim();
}

// A repository made from this one's last commit, its files and nothing else, as a commit of its own
function copyOfThisRepository(): { repo: string; commit: string } {
  const repo = createRepo('copy');
  const archive = join(dirname(repo), 'this.tar');
  const made = Bun.spawnSync(['git', 'archive', '--format=tar', '-o', archive, 'HEAD'], {
    cwd: THIS_REPOSITORY,
    stdin: 'ignore'
  });
  const unpacked = Bun.spawnSync(['tar', '-xf', archive, '-C', repo], { stdin: 'ignore' });
  if (!made.success || !unpacked.success) {
    throw new Error(
      `The copy could not be made: ${made.stderr.toString()}${unpacked.stderr.toString()}`
    );
  }
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--message', 'a copy of this repository');
  return { repo, commit: git(repo, 'rev-parse', 'HEAD').trim() };
}

// Fills a cache with six old builds, each used a day after the one before, in 2020, and a tree an
// old run left behind; gives the builds' names, the least recently used first
function seedOldCache(cache: string): string[] {
  // 1. The builds, each with a binary, its folder dated the day of its last use
  const names = ['seed0', 'seed1', 'seed2', 'seed3', 'seed4', 'seed5'];
  names.forEach((name, index) => {
    const folder = join(cache, 'builds', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'bfloo'), 'an old build');
    const used = new Date(Date.UTC(2020, 0, index + 1));
    utimesSync(folder, used, used);
  });

  // 2. The tree, dated long before any run could still be building in it
  const tree = join(cache, 'trees', 'stale');
  mkdirSync(tree, { recursive: true });
  utimesSync(tree, new Date('2020-01-01'), new Date('2020-01-01'));
  return names;
}

describe('the installed command, for real', () => {
  test('builds a commit once, runs bfloo as it is built, and passes its output and exit code through', async () => {
    // 1. A repository from this one, and the command installed from it, in a home of its own
    const { repo, commit } = copyOfThisRepository();
    const home = dirname(repo);
    const bin = join(home, 'bin');
    const env = {
      ...gitEnvironment(),
      HOME: home,
      BUN_INSTALL_CACHE_DIR: bunCache(),
      BFLOO_DEV_REPOSITORY: repo
    };
    const installed = await runProcess(
      [process.execPath, '--no-env-file', DEV_CLI, 'install', '--dir', bin],
      {
        cwd: home,
        env
      }
    );
    const shim = join(bin, 'bfloo-dev');
    const bfloo = (args: string[]) =>
      runProcess(['sh', shim, ...args], { cwd: home, env, timeout: 18_000 });

    // 2. A cache that already holds six old builds and a tree an old run left behind
    const cache = join(home, '.cache', 'bfloo-dev');
    const seeded = seedOldCache(cache);

    // 3. The first call builds, and prints what the binary prints, nothing of bfloo-dev's
    const version = await bfloo(['--at', commit, '--version']);

    // 4. The new build is the one that was not there; the same call again builds nothing new
    const builds = readdirSync(join(cache, 'builds'));
    const key = builds.find((name) => !seeded.includes(name));
    const binary = join(cache, 'builds', key ?? '', 'bfloo');
    const built = statSync(binary);
    const again = await bfloo(['--at', commit, 'env', '--help']);
    const rebuilt = statSync(binary);
    const direct = await runProcess([binary, 'env', '--help'], { cwd: home, env: { HOME: home } });
    const nope = await bfloo(['--at', commit, 'nope']);

    expect(installed.exitCode).toBe(0);
    expect(version).toEqual({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n', stderr: '' });
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect(again.exitCode).toBe(0);
    expect(again.stdout).toBe(direct.stdout);
    expect(again.stderr).toBe(direct.stderr);
    expect(nope.exitCode).toBe(2);

    // 5. The binary is the same file, never made again, and the cache was tidied by the build: the
    // two least recently used builds went, five stay with the new one, the old tree is swept
    expect(rebuilt.ino).toBe(built.ino);
    expect(rebuilt.mtimeMs).toBe(built.mtimeMs);
    expect(builds.sort()).toEqual([...seeded.slice(2), key ?? ''].sort());
    expect(readdirSync(join(cache, 'builds')).sort()).toEqual(builds);
    expect(readdirSync(join(cache, 'trees'))).toEqual([]);
  }, 20_000);
});
