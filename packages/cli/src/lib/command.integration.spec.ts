// `runCommand`: real shell commands in a real folder: how they end, the environment they get, the
// output kept to a bound, and the time limit, the abort and bfloo's own end that stop a command
// with its children. It starts processes, so by docs/testing/unit.md it is an integration spec

import { describe, expect, onTestFinished, test } from 'bun:test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kill } from 'node:process';

import { eventually, tempFolder } from '@bfloo/test-harness';

import { type CommandOptions, runCommand } from './command.ts';

// A command that starts `sleep 20` in a session of its own, so outside the command's process group,
// holding the command's pipes; it writes the straggler's pid to $PIDFILE and ends
const STRAGGLER = `perl -MPOSIX -e '$p = fork(); if (!$p) { POSIX::setsid(); exec "sleep", "20" } open F, ">$ENV{PIDFILE}"; print F $p'`;

// The time limit of the tests that stop a command at its limit, in milliseconds: short, as the
// limit is what they test, and under the 30 s the commands sleep. They assert nothing of what the
// command did before it, as a limit that starts at the spawn cannot wait for the command to start;
// a test that needs the command running stops it with an abort signal after a marker instead
const SHORT_LIMIT = 1_000;

// The time limit of a test that stops its command by an abort signal, in milliseconds: far past
// the test, so the limit never stops the command first
const LONG_LIMIT = 30_000;

// Waits until a file the command writes holds something, which says the command has run that far
async function expectWritten(file: string): Promise<void> {
  await eventually(() => {
    expect(existsSync(file) && readFileSync(file, 'utf8').trim() !== '').toBe(true);
  });
}

// The options of a run in a fresh folder, the shell's PATH only, a long limit and a large bound,
// with whatever a test changes
function optionsFor(command: string, rest: Partial<CommandOptions> = {}): CommandOptions {
  return {
    command,
    folder: tempFolder(),
    env: { PATH: '/usr/bin:/bin' },
    timeLimit: 10_000,
    keep: 1024 * 1024,
    ...rest
  };
}

// Waits until the process of a pid file is gone
async function expectGone(pidFile: string): Promise<void> {
  const pid = Number(readFileSync(pidFile, 'utf8'));
  await eventually(() => {
    expect(() => kill(pid, 0)).toThrow('ESRCH');
  });
}

// Reads the straggler's pid once its command has written it, and makes sure that process is killed
// when the test ends, whatever happened; called right after the run, as the pid file's folder may
// be gone by the time the test ends, so nothing is read then
async function stopStragglerAfter(pidFile: string): Promise<void> {
  // 1. The pid, once the file holds one
  let pid = Number.NaN;
  await eventually(() => {
    pid = Number(existsSync(pidFile) ? readFileSync(pidFile, 'utf8').trim() : '');

    expect(Number.isInteger(pid) && pid > 0).toBe(true);
  });

  // 2. Its kill at the test's end; only a process already gone (ESRCH) is fine
  onTestFinished(() => {
    try {
      kill(pid, 'SIGKILL');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
    }
  });
}

describe('runCommand', () => {
  test('gives exit code 0 and the output of a command that succeeds', async () => {
    const run = await runCommand(optionsFor('echo hello'));

    expect(run).toEqual({
      exit: 0,
      signal: null,
      timedOut: false,
      aborted: false,
      output: 'hello\n',
      truncated: false
    });
  });

  test('gives the exit code of a command that fails', async () => {
    const run = await runCommand(optionsFor('echo before; exit 3'));

    expect(run).toMatchObject({ exit: 3, signal: null, timedOut: false, output: 'before\n' });
  });

  test('gives the signal that ended a command, and no exit code', async () => {
    const run = await runCommand(optionsFor('kill -9 $$'));

    expect(run).toMatchObject({ exit: null, signal: 'SIGKILL', timedOut: false });
  });

  test('keeps standard output and standard error together', async () => {
    const run = await runCommand(optionsFor('echo out; sleep 0.1; echo err >&2'));

    expect(run.output).toBe('out\nerr\n');
  });

  test('runs in the folder it is given', async () => {
    const folder = tempFolder();

    const run = await runCommand(optionsFor('pwd', { folder }));

    expect(run.output).toBe(`${folder}\n`);
  });

  test('gives the command the environment it is given and nothing of the process', async () => {
    const run = await runCommand(
      optionsFor('echo "[$WANTED] [$HOME]"', { env: { PATH: '/usr/bin:/bin', WANTED: 'yes' } })
    );

    expect(run.output).toBe('[yes] []\n');
  });

  test('keeps exactly the last bytes of an output longer than its bound', async () => {
    const run = await runCommand(optionsFor('seq 1 2000', { keep: 100 }));

    const last20 = Array.from({ length: 20 }, (_, index) => `${1981 + index}\n`).join('');

    expect(run).toMatchObject({ output: last20, truncated: true });
  });

  test('keeps a whole output that fits its bound', async () => {
    const run = await runCommand(optionsFor('echo short', { keep: 100 }));

    expect(run).toMatchObject({ output: 'short\n', truncated: false });
  });

  test('drops the half of a character the bound cut, and keeps the whole ones', async () => {
    const run = await runCommand(optionsFor("printf 'é%.0s' $(seq 1 100)", { keep: 101 }));

    expect(run.truncated).toBe(true);
    expect(run.output).toBe('é'.repeat(50));
  });

  test('keeps the last bytes of an output that came in bursts, older bursts dropped', async () => {
    const run = await runCommand(
      optionsFor('echo aaaa; sleep 0.2; echo bbbb; sleep 0.2; echo cccccc', { keep: 8 })
    );

    expect(run).toMatchObject({ output: '\ncccccc\n', truncated: true });
  });

  test('keeps the end of a burst and the start of the one before it, when both fit', async () => {
    const run = await runCommand(
      optionsFor('echo first-line; sleep 0.2; echo second-line', { keep: 15 })
    );

    expect(run.output).toBe('first-line\nsecond-line\n'.slice(-15));
  });

  test('stops a command that runs past its time limit, and says so', async () => {
    const started = performance.now();

    const run = await runCommand(optionsFor('sleep 30', { timeLimit: SHORT_LIMIT }));

    expect(run).toMatchObject({ exit: null, signal: 'SIGKILL', timedOut: true, aborted: false });
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  test('stops a command that closed its output and runs on past its time limit', async () => {
    const started = performance.now();

    const run = await runCommand(optionsFor('exec >&- 2>&-; sleep 30', { timeLimit: 500 }));

    expect(run).toMatchObject({ signal: 'SIGKILL', timedOut: true });
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test('stops the children of a command with it', async () => {
    const pidFile = join(tempFolder(), 'child.pid');
    const abort = new AbortController();

    const running = runCommand(
      optionsFor('sleep 30 & echo $! > "$PIDFILE"; wait', {
        env: { PATH: '/usr/bin:/bin', PIDFILE: pidFile },
        timeLimit: LONG_LIMIT,
        signal: abort.signal
      })
    );
    await expectWritten(pidFile);
    abort.abort();
    const run = await running;

    expect(run.aborted).toBe(true);

    await expectGone(pidFile);
  });

  test('stops a child a finished command left running, so the run does not wait for it', async () => {
    const pidFile = join(tempFolder(), 'child.pid');

    const run = await runCommand(
      optionsFor('sleep 30 & echo $! > "$PIDFILE"', {
        env: { PATH: '/usr/bin:/bin', PIDFILE: pidFile }
      })
    );

    expect(run).toMatchObject({ exit: 0, timedOut: false });

    await expectGone(pidFile);
  });

  test('abandons a process that left the group and holds the output, when its signal aborts', async () => {
    const pidFile = join(tempFolder(), 'straggler.pid');
    const abort = new AbortController();

    const running = runCommand(
      optionsFor(`${STRAGGLER}; sleep 30`, {
        env: { PATH: '/usr/bin:/bin', PIDFILE: pidFile },
        timeLimit: LONG_LIMIT,
        signal: abort.signal
      })
    );
    await expectWritten(pidFile);
    const stopped = performance.now();
    abort.abort();
    const run = await running;
    await stopStragglerAfter(pidFile);

    // Stopped, and far before the 20 seconds the straggler holds the output for
    expect(run).toMatchObject({ exit: null, signal: 'SIGKILL', timedOut: false, aborted: true });
    expect(performance.now() - stopped).toBeLessThan(10_000);
  });

  test('abandons a process that left the group and holds the output, after the command ends', async () => {
    const pidFile = join(tempFolder(), 'straggler.pid');
    const started = performance.now();

    const run = await runCommand(
      optionsFor(`${STRAGGLER}; echo done`, { env: { PATH: '/usr/bin:/bin', PIDFILE: pidFile } })
    );
    await stopStragglerAfter(pidFile);

    expect(run).toMatchObject({ exit: 0, timedOut: false, output: 'done\n' });
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test('stops a command, its children with it, when its signal aborts, and says so', async () => {
    const folder = tempFolder();
    const pidFile = join(folder, 'child.pid');
    const abort = new AbortController();

    const running = runCommand(
      optionsFor('echo started; sleep 30 & echo $! > "$PIDFILE"; wait', {
        folder,
        env: { PATH: '/usr/bin:/bin', PIDFILE: pidFile },
        signal: abort.signal
      })
    );
    await eventually(() => {
      expect(existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '').toBe(true);
    });
    abort.abort();
    const run = await running;

    expect(run).toMatchObject({ exit: null, signal: 'SIGKILL', timedOut: false, aborted: true });
    expect(run.output).toBe('started\n');

    await expectGone(pidFile);
  });

  test('stops a command at once when its signal has already aborted', async () => {
    const run = await runCommand(optionsFor('sleep 30', { signal: AbortSignal.abort() }));

    expect(run).toMatchObject({ signal: 'SIGKILL', timedOut: false, aborted: true });
  });

  test('stops the commands it started when bfloo ends', async () => {
    // 1. A script that starts a command, waits until it has run, and ends the way bfloo does
    const folder = tempFolder();
    const pidFile = join(folder, 'child.pid');
    const script = join(folder, 'ends.ts');
    writeFileSync(
      script,
      `import { existsSync, readFileSync } from 'node:fs';
      import { runCommand } from '${join(import.meta.dirname, 'command.ts')}';
      void runCommand({
        command: 'sleep 30 & echo $! > "$PIDFILE"; wait',
        folder: '${folder}',
        env: { PATH: '/usr/bin:/bin', PIDFILE: '${pidFile}' },
        timeLimit: 60000,
        keep: 1000
      });
      setInterval(() => {
        if (existsSync('${pidFile}') && readFileSync('${pidFile}', 'utf8').trim() !== '') {
          process.exit(0);
        }
      }, 20);`
    );

    // 2. The script run to its end, and the command it started gone
    const ended = Bun.spawn([process.execPath, script], { stdout: 'ignore', stderr: 'ignore' });

    expect(await ended.exited).toBe(0);

    await expectGone(pidFile);
  });

  test('throws when the folder does not exist', async () => {
    const options = optionsFor('echo hi', { folder: join(tempFolder(), 'missing') });

    await expect(runCommand(options)).rejects.toThrow('ENOENT');
  });
});
