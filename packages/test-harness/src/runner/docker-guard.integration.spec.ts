// The stand-in `docker` that guards the quick lane: made in a folder of its own, failing with its
// message when run, first on the PATH of a spec that runs `docker`, and removed with its folder

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess } from '../process.ts';
import { DOCKER_GUARD_MESSAGE, makeDockerGuard, withFirstOnPath } from './docker-guard.ts';

// The message a spec that runs docker in the quick lane reads, word for word
const MESSAGE =
  'This spec runs docker: name it *.docker.spec.ts, so it runs in the container lane.';

describe('makeDockerGuard', () => {
  test('writes the message to stderr and exits with 1 when run as docker', async () => {
    const guard = makeDockerGuard('linux');

    const run = await runProcess([join(guard.folder, 'docker'), 'ps'], { cwd: guard.folder });
    guard.remove();

    expect(run).toEqual({ exitCode: 1, signal: null, stdout: '', stderr: `${MESSAGE}\n` });
  });

  test('says the same thing the exported message does', () => {
    expect(DOCKER_GUARD_MESSAGE).toBe(MESSAGE);
  });

  test('makes the stand-in executable, and on Windows a docker.cmd beside it', () => {
    const posix = makeDockerGuard('linux');
    const windows = makeDockerGuard('win32');
    const found = {
      posixCmd: existsSync(join(posix.folder, 'docker.cmd')),
      windowsCmd: readFileSync(join(windows.folder, 'docker.cmd'), 'utf8'),
      executable: (statSync(join(posix.folder, 'docker')).mode & 0o111) !== 0
    };
    posix.remove();
    windows.remove();

    expect(found).toEqual({
      posixCmd: false,
      windowsCmd: `@echo off\r\necho ${MESSAGE} 1>&2\r\nexit /b 1\r\n`,
      executable: true
    });
  });

  test('removes its folder', () => {
    const guard = makeDockerGuard();

    guard.remove();

    expect(existsSync(guard.folder)).toBe(false);
  });

  test('makes a folder of its own for each call', () => {
    const first = makeDockerGuard();
    const second = makeDockerGuard();
    first.remove();
    second.remove();

    expect(first.folder).not.toBe(second.folder);
  });
});

describe('withFirstOnPath', () => {
  test('puts the folder before the PATH, and leaves the rest of the environment', () => {
    const env = { PATH: '/usr/bin:/bin', HOME: '/home/a' };

    const guarded = withFirstOnPath(env, '/guard', 'linux');

    expect(guarded).toEqual({ PATH: '/guard:/usr/bin:/bin', HOME: '/home/a' });
  });

  test('leaves the environment it was given as it was', () => {
    const env = { PATH: '/usr/bin' };

    withFirstOnPath(env, '/guard', 'linux');

    expect(env).toEqual({ PATH: '/usr/bin' });
  });

  test('is the PATH alone when there was none', () => {
    expect(withFirstOnPath({ HOME: '/home/a' }, '/guard', 'linux')).toEqual({
      HOME: '/home/a',
      PATH: '/guard'
    });
  });

  test('finds the variable under any case on Windows, and separates folders with ;', () => {
    const guarded = withFirstOnPath({ Path: 'C:\\Windows' }, 'C:\\guard', 'win32');

    expect(guarded).toEqual({ Path: 'C:\\guard;C:\\Windows' });
  });
});
