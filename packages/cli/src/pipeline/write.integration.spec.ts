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

  // The stream of a real process: a spec's own are the test runner's
  test.each(['/dev/stdout', '/dev/fd/1'])(
    'writes to %s, sent to a pipe or to a file by the shell that started bfloo',
    async (path) => {
      const { cwd } = folders();
      const script = join(cwd, 'write.ts');
      writeFileSync(
        script,
        `import { writeOutput } from ${JSON.stringify(join(import.meta.dir, 'write.ts'))};
         const run = { root: process.cwd(), cwd: process.cwd() };
         const problem = writeOutput(run, ${JSON.stringify(path)}, 'text\\n');
         process.exit(problem === undefined ? 0 : 1);`
      );

      const piped = Bun.spawn([process.execPath, script], { cwd, stdout: 'pipe' });
      const sent = await new Response(piped.stdout).text();
      const redirected = Bun.spawnSync(
        ['sh', '-c', '"$0" "$1" > out.txt', process.execPath, script],
        {
          cwd
        }
      );

      expect([await piped.exited, sent, redirected.exitCode]).toEqual([0, 'text\n', 0]);
      expect(readFileSync(join(cwd, 'out.txt'), 'utf8')).toBe('text\n');
    }
  );

  test('refuses a link outside the run that leads to a file', () => {
    const { run, outside } = folders();
    writeFileSync(join(outside, 'target'), 'mine\n');
    symlinkSync(join(outside, 'target'), join(outside, 'link'));

    expect(saidOf(writeOutput(run, join(outside, 'link'), 'theirs\n'))).toHaveLength(2);
    expect(readFileSync(join(outside, 'target'), 'utf8')).toBe('mine\n');
  });
});
