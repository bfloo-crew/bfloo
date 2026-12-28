// `writeOutput` on disk: a file made or replaced, never one reached through a symbolic link the
// folder holds, and a device or a pipe the person named still written

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { RunProblem } from './types.ts';
import { writeOutput } from './write.ts';

// A run at its repository's root, that folder, and a folder outside it that a link in the first
// points into
function folders(): { run: { root: string; cwd: string }; cwd: string; outside: string } {
  const cwd = tempFolder();
  const outside = tempFolder();
  return { run: { root: cwd, cwd }, cwd, outside };
}

// What a refused write says it could not do and what to do, as plain text; nothing for a file that
// was written
function saidOf(problem: RunProblem | undefined): string[] {
  return problem === undefined ? [] : [plain(problem.what), plain(problem.next)];
}

// A script that writes a line of so many `r` to a path, then prints one, as a command writes its
// record and then prints its report: run in a process of its own, as a spec's streams are the test
// runner's. It hears its stdout's errors as main.ts does, which makes a full pipe an error
function scriptWriting(cwd: string, path: string, length: number): string {
  const script = join(cwd, 'write.ts');
  writeFileSync(
    script,
    `import { writeOutput } from ${JSON.stringify(join(import.meta.dir, 'write.ts'))};
     process.stdout.on('error', (error) => { throw error; });
     const run = { root: process.cwd(), cwd: process.cwd() };
     const problem = writeOutput(run, ${JSON.stringify(path)}, 'r'.repeat(${length}) + '\\n');
     process.exitCode = problem === undefined ? 0 : 1;
     process.stdout.write('printed\\n');`
  );
  return script;
}

// Runs a script from a shell, its output sent where `to` says, as a person's shell does: the exit
// code, and what still came out; a shell ended by a signal, which has no code, throws
function shell(script: string, to: string, cwd: string): { exitCode: number; out: string } {
  const ran = Bun.spawnSync(['sh', '-c', `"$0" "$1" ${to}`, process.execPath, script], {
    cwd,
    stdout: 'pipe'
  });
  if (ran.exitCode === null) {
    throw new Error(`The shell was ended by ${ran.signalCode ?? 'a signal'}.`);
  }
  return { exitCode: ran.exitCode, out: ran.stdout.toString() };
}

describe('writeOutput', () => {
  test('creates a file, and replaces one that is there', () => {
    const { run, cwd } = folders();

    expect(writeOutput(run, 'comment.md', 'one\n')).toBeUndefined();
    expect(writeOutput(run, 'comment.md', 'two\n')).toBeUndefined();

    expect(readFileSync(join(cwd, 'comment.md'), 'utf8')).toBe('two\n');
  });

  test('writes a file in a folder of the run, and one at an absolute path outside it', () => {
    const { run, cwd, outside } = folders();
    mkdirSync(join(cwd, 'out'));

    expect(writeOutput(run, 'out/record.json', '{}\n')).toBeUndefined();
    expect(writeOutput(run, join(outside, 'summary.md'), 'text\n')).toBeUndefined();

    expect([
      readFileSync(join(cwd, 'out', 'record.json'), 'utf8'),
      readFileSync(join(outside, 'summary.md'), 'utf8')
    ]).toEqual(['{}\n', 'text\n']);
  });

  test('refuses a file that is a symbolic link to a file, leaving what it points at as it was', () => {
    const { run, cwd, outside } = folders();
    writeFileSync(join(outside, 'target'), 'mine\n');
    symlinkSync(join(outside, 'target'), join(cwd, 'comment.md'));

    const problem = writeOutput(run, 'comment.md', 'theirs\n');

    expect(saidOf(problem)).toEqual([
      'could not write comment.md',
      'write to the path the link leads to, or remove the link, then run it again.'
    ]);
    expect(readFileSync(join(outside, 'target'), 'utf8')).toBe('mine\n');
  });

  test('refuses a file that is a symbolic link to nothing, making nothing', () => {
    const { run, cwd, outside } = folders();
    symlinkSync(join(outside, 'new'), join(cwd, 'record.json'));

    const problem = writeOutput(run, 'record.json', '{}\n');

    expect(saidOf(problem)).toHaveLength(2);
    expect(existsSync(join(outside, 'new'))).toBe(false);
  });

  test('refuses a path through a folder that is a symbolic link', () => {
    const { run, cwd, outside } = folders();
    symlinkSync(outside, join(cwd, 'out'));

    const problem = writeOutput(run, 'out/comment.md', 'theirs\n');

    expect(saidOf(problem)).toHaveLength(2);
    expect(existsSync(join(outside, 'comment.md'))).toBe(false);
  });

  // The run is in `project`, and the link beside it, `out`, is the repository's as much as one below
  test.each([['../out/comment.md'], ['../project/../out/comment.md']])(
    'refuses a path through a link elsewhere in the repository: %s',
    (path) => {
      const { cwd: root, outside } = folders();
      mkdirSync(join(root, 'project'));
      symlinkSync(outside, join(root, 'out'));

      const problem = writeOutput({ root, cwd: join(root, 'project') }, path, 'theirs\n');

      expect(saidOf(problem)).toHaveLength(2);
      expect(existsSync(join(outside, 'comment.md'))).toBe(false);
    }
  );

  test('writes to a device the person named, and to a link outside the run that leads to one', () => {
    const { run, outside } = folders();
    symlinkSync('/dev/null', join(outside, 'null'));

    expect(writeOutput(run, '/dev/null', 'text\n')).toBeUndefined();
    expect(writeOutput(run, join(outside, 'null'), 'text\n')).toBeUndefined();
  });

  test.each(['/dev/stdout', '/dev/fd/1'])(
    'writes to %s before what is printed next, sent to a file or a pipe by a shell',
    (path) => {
      const { cwd } = folders();
      const script = scriptWriting(cwd, path, 4);

      const toFile = shell(script, '> out.txt', cwd);
      const toPipe = shell(script, '| cat', cwd);

      expect([toFile.exitCode, readFileSync(join(cwd, 'out.txt'), 'utf8')]).toEqual([
        0,
        'rrrr\nprinted\n'
      ]);
      expect(toPipe.out).toBe('rrrr\nprinted\n');
    }
  );

  // What `Bun.spawn` calls a pipe is a socket, as it is for a program in Node that starts bfloo:
  // Linux opens none by its name
  test('writes to /dev/stdout, read by a program through a socket', async () => {
    const { cwd } = folders();
    const script = scriptWriting(cwd, '/dev/stdout', 4);

    const started = Bun.spawn([process.execPath, script], { cwd, stdout: 'pipe' });

    expect(await new Response(started.stdout).text()).toBe('rrrr\nprinted\n');
    expect(await started.exited).toBe(0);
  });

  test('writes to /dev/stderr, apart from what is printed', () => {
    const { cwd } = folders();

    const { out } = shell(scriptWriting(cwd, '/dev/stderr', 4), '2> err.txt', cwd);

    expect([out, readFileSync(join(cwd, 'err.txt'), 'utf8')]).toEqual(['printed\n', 'rrrr\n']);
  });

  // A pipe holds far less than this, so it is full until the reader starts
  test('writes a long text whole to a reader that starts late', () => {
    const { cwd } = folders();
    const script = scriptWriting(cwd, '/dev/stdout', 1_000_000);

    const { out } = shell(script, '| (sleep 0.3; wc -c)', cwd);

    expect(Number(out)).toBe('\nprinted\n'.length + 1_000_000);
  });

  test('says that a stream that was never opened is not open', () => {
    const { run } = folders();

    const problem = writeOutput(run, '/dev/fd/99999', 'text\n');

    expect(saidOf(problem)[0]).toBe('could not write /dev/fd/99999');
    expect(problem?.fields).toEqual([{ label: 'why', value: ['no such stream is open'] }]);
  });

  test('refuses a link outside the run that leads to a file', () => {
    const { run, outside } = folders();
    writeFileSync(join(outside, 'target'), 'mine\n');
    symlinkSync(join(outside, 'target'), join(outside, 'link'));

    expect(saidOf(writeOutput(run, join(outside, 'link'), 'theirs\n'))).toHaveLength(2);
    expect(readFileSync(join(outside, 'target'), 'utf8')).toBe('mine\n');
  });
});
