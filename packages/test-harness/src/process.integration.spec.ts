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

  test('kills a program still running when its time is up, and fails with what it wrote', async () => {
    const folder = tempFolder();
    const started = performance.now();

    const run = runProcess(['sh', '-c', 'echo started; sleep 5'], { cwd: folder, timeout: 200 });

    await expect(run).rejects.toThrow(
      new Error(
        'sh -c echo started; sleep 5 was still running after 200 ms, and was killed.\n' +
          'stdout:\nstarted\n\nstderr:\n'
      )
    );
    // Well before the 5 seconds the program asked for: the time limit, plus the moment its output
    // is allowed to finish arriving
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});

describe('runBfloo', () => {
  // This package has no binary specs, so the test script builds no binary for its run
  test('fails in a package with no binary specs, saying why', async () => {
    const folder = tempFolder();

    const run = runBfloo(['--version'], { cwd: folder });

    await expect(run).rejects.toThrow(
      new Error(
        'runBfloo() has no binary: the test script builds one only for a package with a *.binary.spec.ts.'
      )
    );
  });
});

describe('bflooBinary', () => {
  // This package has no binary specs, so the test script builds no binary for its run
  test('fails in a package with no binary specs, saying why', () => {
    expect(() => bflooBinary()).toThrow(
      new Error(
        'bflooBinary() has no binary: the test script builds one only for a package with a *.binary.spec.ts.'
      )
    );
  });
});
