// `runStep` with real shell commands: a success and what it gives back, every way a command can
// end badly told whole as data with its output (an exit code, a signal, no output, a timeout, an
// interruption), the bound on the output kept, and the secrets blanked out of what it gives back
// and says. It starts processes, so it is an integration spec

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { eventually, tempFolder } from '@bfloo/test-harness';

import { OUTPUT_KEPT } from './constants.ts';
import { runStep, type StepContext } from './step.ts';
import type { ReplayProblem } from './types.ts';

// What a command is run with: the shell's PATH only, a long limit, and the secrets a test names
function contextWith(rest: Partial<StepContext> = {}): StepContext {
  return { env: { PATH: '/usr/bin:/bin' }, secrets: [], timeLimit: 10_000, ...rest };
}

// A migrate command run at the base in a fresh folder, its problem as data; the test fails when it
// succeeded
async function problemOf(
  command: string,
  context: StepContext = contextWith()
): Promise<ReplayProblem> {
  const ran = await runStep('migrate', 'base', 'main', command, tempFolder(), context);
  if (!('problem' in ran)) {
    throw new Error('The command succeeded.');
  }
  return ran.problem;
}

// The lines `from` to `to`, one number each, as `seq` prints them
function numbers(from: number, to: number): string {
  return Array.from({ length: to - from + 1 }, (_, index) => `${from + index}`).join('\n');
}

describe('runStep', () => {
  test('gives the exit code 0 and the output of a command that succeeds', async () => {
    const ran = await runStep('migrate', 'base', 'main', 'echo ok', tempFolder(), contextWith());

    expect(ran).toEqual({ exit: 0, output: 'ok\n' });
  });

  test('gives no output for a command that prints nothing', async () => {
    const ran = await runStep('migrate', 'base', 'main', 'exit 0', tempFolder(), contextWith());

    expect(ran).toEqual({ exit: 0, output: '' });
  });

  test('says a command that exits with a code did, and gives its output', async () => {
    const problem = await problemOf('echo bad; exit 2');

    expect(problem).toEqual({
      found: 'command',
      step: 'migrate',
      at: 'base',
      ref: 'main',
      command: 'echo bad; exit 2',
      ended: { found: 'exit', code: 2 },
      output: 'bad'
    });
  });

  test('tells which command, at which commit and by which ref', async () => {
    const hash = '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c';

    const install = await runStep('install', 'head', hash, 'exit 2', tempFolder(), contextWith());

    expect(install).toMatchObject({
      problem: { found: 'command', step: 'install', at: 'head', ref: hash }
    });
  });

  test('says the signal that ended a command, and gives no output for it', async () => {
    const problem = await problemOf('kill -9 $$');

    expect(problem).toMatchObject({ ended: { found: 'signal', signal: 'SIGKILL' }, output: '' });
  });

  test('says a command that ran past its time limit did, with the limit, and gives no output', async () => {
    const problem = await problemOf('sleep 30', contextWith({ timeLimit: 1000 }));

    expect(problem).toMatchObject({ ended: { found: 'timed_out', limit: 1000 }, output: '' });
  });

  test('gives the output of a command stopped because the run was interrupted', async () => {
    // The command prints, then writes a marker, so the run is interrupted once it has printed; a
    // time limit would start its clock at the spawn and could not wait for the print
    const folder = tempFolder();
    const abort = new AbortController();
    const command = 'echo working; touch ready; sleep 30';

    const running = runStep(
      'migrate',
      'base',
      'main',
      command,
      folder,
      contextWith({ signal: abort.signal, timeLimit: 30_000 })
    );
    await eventually(() => {
      expect(existsSync(join(folder, 'ready'))).toBe(true);
    });
    abort.abort();
    const ran = await running;

    expect(ran).toMatchObject({
      problem: { found: 'command', ended: { found: 'interrupted' }, output: 'working' }
    });
  });

  test('says a command that was interrupted before it printed was, and gives no output', async () => {
    const problem = await problemOf('sleep 30', contextWith({ signal: AbortSignal.abort() }));

    expect(problem).toMatchObject({ ended: { found: 'interrupted' }, output: '' });
  });

  test('gives the whole output kept, its last lines cut by the one who shows them', async () => {
    const problem = await problemOf('seq 1 25; exit 2');

    expect(problem).toMatchObject({ found: 'command', output: numbers(1, 25) });
  });

  test('says a command whose output is only blank lines printed nothing', async () => {
    const problem = await problemOf('echo; echo; exit 2');

    expect(problem).toMatchObject({ ended: { found: 'exit', code: 2 }, output: '' });
  });

  test('keeps the last 64 KB of the output of a command that succeeds', async () => {
    const ran = await runStep(
      'migrate',
      'base',
      'main',
      'seq 1 30000',
      tempFolder(),
      contextWith()
    );

    const whole = `${numbers(1, 30000)}\n`;

    expect(ran).toEqual({ exit: 0, output: whole.slice(-OUTPUT_KEPT) });
  });

  test('blanks the secrets out of the output of a command that succeeds', async () => {
    const context = contextWith({ secrets: ['postgresql://u:hunter2@localhost/d', 'hunter2'] });

    const ran = await runStep(
      'migrate',
      'base',
      'main',
      'echo postgresql://u:hunter2@localhost/d; echo pw hunter2',
      tempFolder(),
      context
    );

    expect(ran).toEqual({ exit: 0, output: '***\npw ***\n' });
  });

  test('blanks a secret a colour code was written inside of', async () => {
    const context = contextWith({ secrets: ['postgresql://u:hunter2@localhost/d'] });

    const ran = await runStep(
      'migrate',
      'base',
      'main',
      "printf 'postgresql://u:hun\\033[0mter2@localhost/d\\n'",
      tempFolder(),
      context
    );

    expect(ran).toEqual({ exit: 0, output: '***\n' });
  });

  test('blanks the secrets out of the output a problem gives', async () => {
    const context = contextWith({ secrets: ['hunter2'] });

    const problem = await problemOf('echo pw hunter2; exit 1', context);

    expect(problem).toMatchObject({ output: 'pw ***' });
  });

  test('blanks the secrets and the password of an address out of the command line a problem gives', async () => {
    const context = contextWith({ secrets: ['hunter2'] });

    const problem = await problemOf(
      'echo hunter2 postgres://app:s3cret-pw@db.example.com/app; exit 1',
      context
    );

    expect(problem).toMatchObject({
      command: 'echo *** postgres://app:***@db.example.com/app; exit 1'
    });
  });
});
