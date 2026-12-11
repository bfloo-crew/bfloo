// `runProcess`, `runBfloo` and `bflooBinary` with real programs: the exact environment, input and
// output kept apart, a signal reported, a program past its time killed, and no binary where none
// was built

import { describe, expect, test } from 'bun:test';

import { bflooBinary, runBfloo, runProcess } from './process.ts';
import { tempFolder } from './temp-folder.ts';

describe('runProcess', () => {
  test('gives the program exactly the variables it is given, and PATH', async () => {
    const folder = tempFolder();

    const run = await runProcess(['sh', '-c', 'echo "$GIVEN ${HOME-no-home} ${PATH:+has-path}"'], {
      cwd: folder,
      env: { GIVEN: 'given' }
    });

    expect(run.stdout).toBe('given no-home has-path\n');
  });

  test('feeds its input, and keeps its two streams and its exit code apart', async () => {
    const folder = tempFolder();

    const run = await runProcess(
      ['sh', '-c', 'read line; echo "out: $line"; echo "err" >&2; exit 3'],
      { cwd: folder, stdin: 'hello\n' }
    );

    expect(run).toEqual({ exitCode: 3, signal: null, stdout: 'out: hello\n', stderr: 'err\n' });
  });

  test('closes the input when none is given, so a program reading it goes on', async () => {
    const folder = tempFolder();

    const run = await runProcess(['sh', '-c', 'cat; echo done'], { cwd: folder });

    expect(run.stdout).toBe('done\n');
  });

  test('keeps a character whole when it arrives in two pieces', async () => {
    const folder = tempFolder();

    // 70,000 two-byte characters fill more than one read, so one is split between two
    const run = await runProcess(
      [process.execPath, '-e', "process.stdout.write('é'.repeat(70_000))"],
      { cwd: folder }
    );

    expect(run.stdout).toBe('é'.repeat(70_000));
  });

  test('reports the signal that ended the program', async () => {
    const folder = tempFolder();

    const run = await runProcess(['sh', '-c', 'kill -TERM $$'], { cwd: folder });

    expect(run).toEqual({ exitCode: null, signal: 'SIGTERM', stdout: '', stderr: '' });
  });

  test("lets a program run past the old 3 s and Bun's old 5 s when no limit is given", async () => {
    const folder = tempFolder();

    // 6 seconds: killed by the limit this harness had until 2026-11-12, and past the 5 seconds Bun
    // gives a test unless the test script sets its own limit; well inside the 15 and 20 seconds
    // it has now
    const run = await runProcess(['sh', '-c', 'sleep 6; echo done'], { cwd: folder });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: 'done\n', stderr: '' });
  });

  test('kills a program still running when its time is up, and fails saying so', async () => {
    const folder = tempFolder();
    const started = performance.now();

    // The limit starts at the spawn, so the test says nothing of what the program wrote before it:
    // the program may not have started yet when a short limit passes
    const run = runProcess(['sh', '-c', 'sleep 30'], { cwd: folder, timeout: 200 });

    await expect(run).rejects.toThrow(
      'sh -c sleep 30 was still running after 200 ms, and was killed.'
    );
    // Before the 30 seconds the program asked for, so the kill ended it, not the program: the time
    // limit is a fraction of a second, and the margin is wide (up to 10 s) so a busy machine can't
    // break the assertion, which only tells a kill from waiting the program out
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});

describe('runBfloo', () => {
  // This package has no binary specs, so the test script builds no binary for its run
  test('fails in a package with no binary specs, saying why', async () => {
    const folder = tempFolder();

    const run = runBfloo(['--version'], { cwd: folder });

    await expect(run).rejects.toThrow(
      new Error(
        'runBfloo() has no binary: the test script builds one only for a run that runs a *.binary.spec.ts.'
      )
    );
  });
});

describe('bflooBinary', () => {
  // This package has no binary specs, so the test script builds no binary for its run
  test('fails in a package with no binary specs, saying why', () => {
    expect(() => bflooBinary()).toThrow(
      new Error(
        'bflooBinary() has no binary: the test script builds one only for a run that runs a *.binary.spec.ts.'
      )
    );
  });
});
