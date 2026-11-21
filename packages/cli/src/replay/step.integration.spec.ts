// `runStep` with real shell commands: a success and what it gives back, every way a command can
// end badly told whole in a person's words with the end of its output (how many lines, a signal,
// no output, a timeout), the bound on the output kept, and the secrets blanked out of what it
// gives back and says. It starts processes, so it is an integration spec

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { eventually, tempFolder } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { OUTPUT_KEPT } from './constants.ts';
import { runStep, type StepContext } from './step.ts';

// What a command is run with: the shell's PATH only, a long limit, and the secrets a test names
function contextWith(rest: Partial<StepContext> = {}): StepContext {
  return { env: { PATH: '/usr/bin:/bin' }, secrets: [], timeLimit: 10_000, ...rest };
}

// A migrate command run at the base in a fresh folder, its problem as text; the test fails when it
// succeeded
async function problemOf(command: string, context: StepContext = contextWith()): Promise<string> {
  const ran = await runStep('migrate', 'base', 'main', command, tempFolder(), context);
  if (!('problem' in ran)) {
    throw new Error('The command succeeded.');
  }
  return plain(ran.problem);
}

// The first words of every problem below, for the command given
function failedWords(command: string): string {
  return `The migrate command ${command} failed at the base commit 'main': `;
}

// The lines `from` to `to`, one number each, as `seq` prints them and a problem shows them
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

  test('says a command that exits with a code did, and shows its output', async () => {
    const problem = await problemOf('echo bad; exit 2');

    expect(problem).toBe(
      `${failedWords('echo bad; exit 2')}it exited with code 2.\nThe end of its output:\nbad`
    );
  });

  test('quotes a full commit hash in its short form, and a ref as it was named', async () => {
    const hash = '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c';

    const byHash = await runStep('migrate', 'base', hash, 'exit 2', tempFolder(), contextWith());
    const byRef = await runStep('migrate', 'head', 'main~1', 'exit 2', tempFolder(), contextWith());

    expect('problem' in byHash && plain(byHash.problem)).toStartWith(
      "The migrate command exit 2 failed at the base commit '6d062a8': "
    );
    expect('problem' in byRef && plain(byRef.problem)).toStartWith(
      "The migrate command exit 2 failed at the head commit 'main~1': "
    );
  });

  test('says the signal that ended a command, and that it printed nothing', async () => {
    const problem = await problemOf('kill -9 $$');

    expect(problem).toBe(
      `${failedWords('kill -9 $$')}it was ended by SIGKILL. It printed nothing.`
    );
  });

  test('says a command that ran past its time limit was stopped, and that it printed nothing', async () => {
    const problem = await problemOf('sleep 30', contextWith({ timeLimit: 1000 }));

    expect(problem).toBe(
      `${failedWords('sleep 30')}it ran past its time limit of 1 s and was stopped. It printed nothing.`
    );
  });

  test('shows the output of a command stopped because the run was interrupted', async () => {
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

    expect('problem' in ran && plain(ran.problem)).toBe(
      `${failedWords(command)}it was stopped because the run was interrupted.\nThe end of its output:\nworking`
    );
  });

  test('says a command that was interrupted was, and that it printed nothing', async () => {
    const problem = await problemOf('sleep 30', contextWith({ signal: AbortSignal.abort() }));

    expect(problem).toBe(
      `${failedWords('sleep 30')}it was stopped because the run was interrupted. It printed nothing.`
    );
  });

  test.each([
    { total: 20, shown: [1, 20] },
    { total: 21, shown: [2, 21] },
    { total: 25, shown: [6, 25] }
  ])('shows the last 20 lines of $total', async ({ total, shown }) => {
    const command = `seq 1 ${total}; exit 2`;

    const problem = await problemOf(command);

    expect(problem).toBe(
      `${failedWords(command)}it exited with code 2.\nThe end of its output:\n${numbers(shown[0] ?? 0, shown[1] ?? 0)}`
    );
  });

  test('says a command whose output is only blank lines printed nothing', async () => {
    const problem = await problemOf('echo; echo; exit 2');

    expect(problem).toBe(
      `${failedWords('echo; echo; exit 2')}it exited with code 2. It printed nothing.`
    );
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

  test('blanks the secrets out of the end of the output a problem shows', async () => {
    const context = contextWith({ secrets: ['hunter2'] });

    const problem = await problemOf('echo pw hunter2; exit 1', context);

    expect(problem).toBe(
      `${failedWords('echo pw hunter2; exit 1')}it exited with code 1.\nThe end of its output:\npw ***`
    );
  });
});
