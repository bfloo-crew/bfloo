// The writer of `verify`'s progress file (`noteProgress`) on a real file, each time in a process of
// its own, as the spec never changes its own environment: a line's form, no file when `verify` did
// not ask, and many processes appending at once, as the workers of a lane and the test scripts of
// packages running at the same time do, with every line whole

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROGRESS_VARIABLE } from './harness-env.ts';
import { runProcess } from './process.ts';
import { tempFolder } from './temp-folder.ts';

// How many processes write at once in the busy test
const WRITERS = 16;

// How many lines each of them writes
const LINES = 5_000;

// The writer's own file, by its absolute path, which the writers' script imports
const WRITER = join(import.meta.dir, 'progress-notes.ts');

// The script each process runs, given its number and how many lines to write: a line with no
// value, then that many lines of the package named for the process's number, each with its own
// number as the value, so a lost or torn line shows; it prints whether the writer was asked
const WRITER_SCRIPT =
  `import { noteProgress, progressAsked } from ${JSON.stringify(WRITER)};\n` +
  `const [id, count] = process.argv.slice(2);\n` +
  `noteProgress('@bfloo/writer-' + id, 'test');\n` +
  `for (let line = 0; line < Number(count); line += 1) {\n` +
  `  noteProgress('@bfloo/writer-' + id, 'files', String(line));\n` +
  `}\n` +
  `console.log(String(progressAsked()));\n`;

// Writes the script into a folder of the test's own, and gives its path
function writeScript(folder: string): string {
  const script = join(folder, 'write.ts');
  writeFileSync(script, WRITER_SCRIPT);
  return script;
}

describe('noteProgress', () => {
  test('adds a line of the package, the word and the value, tab-separated, to the file', async () => {
    const folder = tempFolder();
    const file = join(folder, 'progress.txt');

    const run = await runProcess([process.execPath, writeScript(folder), '7', '2'], {
      cwd: folder,
      env: { [PROGRESS_VARIABLE]: file }
    });

    expect({
      exitCode: run.exitCode,
      asked: run.stdout.trim(),
      text: readFileSync(file, 'utf8')
    }).toEqual({
      exitCode: 0,
      asked: 'true',
      text: '@bfloo/writer-7\ttest\n@bfloo/writer-7\tfiles\t0\n@bfloo/writer-7\tfiles\t1\n'
    });
  });

  test('writes nothing, and says it was not asked, when the variable is not set', async () => {
    const folder = tempFolder();
    const script = writeScript(folder);

    const run = await runProcess([process.execPath, script, '7', '2'], { cwd: folder });

    expect({
      exitCode: run.exitCode,
      asked: run.stdout.trim(),
      files: readdirSync(folder)
    }).toEqual({
      exitCode: 0,
      asked: 'false',
      files: ['write.ts']
    });
  });

  test('keeps every line whole when sixteen processes add 5,000 lines each at once', async () => {
    const folder = tempFolder();
    const script = writeScript(folder);
    const file = join(folder, 'progress.txt');

    const runs = await Promise.all(
      Array.from({ length: WRITERS }, (_, id) =>
        runProcess([process.execPath, script, String(id), String(LINES)], {
          cwd: folder,
          env: { [PROGRESS_VARIABLE]: file },
          timeout: 60_000
        })
      )
    );
    const lines = readFileSync(file, 'utf8').split('\n');
    const end = lines.pop();

    // Each process's words and values in the order the file holds them: all of its lines, none
    // torn
    const wordsOf = (id: number) =>
      lines
        .map((line) => line.split('\t'))
        .filter(([name]) => name === `@bfloo/writer-${id}`)
        .map(([, word, value]) => `${word}:${value}`);
    const expected = [
      'test:undefined',
      ...Array.from({ length: LINES }, (_, line) => `files:${line}`)
    ];

    expect({
      exits: runs.map((run) => run.exitCode),
      end,
      count: lines.length,
      words: Array.from({ length: WRITERS }, (_, id) => wordsOf(id))
    }).toEqual({
      exits: Array.from({ length: WRITERS }, () => 0),
      end: '',
      count: WRITERS * (LINES + 1),
      words: Array.from({ length: WRITERS }, () => expected)
    });
  }, 90_000);
});
