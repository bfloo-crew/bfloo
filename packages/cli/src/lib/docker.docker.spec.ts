// `runDocker` against the real docker command: an answer kept whole with its exit code, an
// argument passed as it is with no shell, a value passed on through the environment, a daemon that
// is not running, no docker on the PATH, and a time limit. A fake `docker` script, with no daemon,
// shows what the real one can't be made to do: an output cut to its end, a daemon text told only
// on a failed exit, the environment given and nothing besides, a stop at the limit, and a program
// that can't be started

import { describe, expect, test } from 'bun:test';

import { describePostgres, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { dockerShell, fakeDocker } from '../test/docker.fixtures.ts';
import { runDocker } from './docker.ts';

describe('runDocker, with no docker on the PATH', () => {
  test('says there is none', async () => {
    // An empty folder as the whole PATH: no docker to find, wherever it is installed
    const run = await runDocker(['version'], { env: { PATH: tempFolder() }, timeLimit: 10_000 });

    expect(run).toEqual({ found: 'no_docker', exit: null, stdout: '', stderr: '' });
  });
});

describe('runDocker, with a fake docker and no daemon', () => {
  test('keeps the end of an output longer than it keeps, where docker says why it failed', async () => {
    const docker = fakeDocker(
      "i=0; while [ $i -lt 2000 ]; do printf '0123456789'; i=$((i+1)); done; printf 'END'"
    );

    const run = await runDocker(['x'], { env: docker.shell, timeLimit: 10_000 });

    expect(run.stdout).toHaveLength(16_000);
    expect(run.stdout).toEndWith('END');
  });

  test('says the daemon is down only for a failed run: a zero exit that says so stays ran', async () => {
    const down = 'echo "Cannot connect to the Docker daemon at unix:///x" >&2';
    const succeeded = fakeDocker(`${down}; exit 0`);
    const failed = fakeDocker(`${down}; exit 1`);

    const ok = await runDocker(['x'], { env: succeeded.shell, timeLimit: 10_000 });
    const bad = await runDocker(['x'], { env: failed.shell, timeLimit: 10_000 });

    expect(ok.found).toBe('ran');
    expect(bad.found).toBe('no_daemon');
  });

  test.each([
    'error during connect: something',
    'Is the docker daemon running?',
    'docker daemon is not running',
    'failed to connect to the docker API at unix:///x; check if the path is correct and if the daemon is running'
  ])('reads %p, with a failed exit, as a daemon that is down', async (said) => {
    const docker = fakeDocker(`echo "${said}" >&2; exit 1`);

    const run = await runDocker(['x'], { env: docker.shell, timeLimit: 10_000 });

    expect(run.found).toBe('no_daemon');
  });

  test('gives docker the environment it is given and nothing besides', async () => {
    const docker = fakeDocker('/usr/bin/env');

    const run = await runDocker(['x'], {
      env: { ...docker.shell, ONLY_THIS: 'yes' },
      timeLimit: 10_000
    });

    expect(run.stdout).toContain('ONLY_THIS=yes');
    expect(run.stdout).not.toMatch(/^(HOME|USER)=/m);
  });

  test('stops a docker at the time limit, with no exit code and what it printed', async () => {
    const docker = fakeDocker('exec /bin/sleep 30');

    const run = await runDocker(['x'], { env: docker.shell, timeLimit: 300 });

    expect(run).toEqual({ found: 'timed_out', exit: null, stdout: '', stderr: '' });
  });

  test('rejects when the program is there but can not be started', async () => {
    const docker = fakeDocker('exit 0');

    await expect(
      runDocker(['x'], { env: { ...docker.shell, BIG: 'x'.repeat(8_000_000) }, timeLimit: 10_000 })
    ).rejects.toThrow(/E2BIG|too long/i);
  });
});

describePostgres("the run's docker", () => {
  test('keeps what docker printed and the exit code it ended with', async () => {
    const run = await runDocker(['info', '--format', '{{.ServerVersion}}'], {
      env: dockerShell(),
      timeLimit: 30_000
    });

    expect(run).toEqual({
      found: 'ran',
      exit: 0,
      stdout: expect.stringMatching(/^\d+\.\d+/),
      stderr: ''
    });
  });

  test('passes an argument as it is, with no shell to read it', async () => {
    const run = await runDocker(['info', '--format', '$(echo shell); `echo shell` {{.Name}}'], {
      env: dockerShell(),
      timeLimit: 30_000
    });

    expect(run.stdout).toContain('$(echo shell); `echo shell` ');
  });

  test('says a command that docker refuses ended with its exit code and what it said', async () => {
    const run = await runDocker(['no-such-command'], { env: dockerShell(), timeLimit: 30_000 });

    expect(run).toEqual({
      found: 'ran',
      exit: 1,
      stdout: '',
      stderr: expect.stringContaining('no-such-command')
    });
  });

  test('says the daemon is not running when docker cannot reach it', async () => {
    const run = await runDocker(['info'], {
      env: { ...gitEnvironment(), DOCKER_HOST: 'tcp://127.0.0.1:1' },
      timeLimit: 30_000
    });

    expect(run.found).toBe('no_daemon');
  });

  test('stops docker at the time limit', async () => {
    const run = await runDocker(['events'], { env: dockerShell(), timeLimit: 500 });

    expect(run).toEqual({
      found: 'timed_out',
      exit: null,
      stdout: expect.any(String),
      stderr: expect.any(String)
    });
  });
});
