import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { bflooBinary, runBfloo, runProcess, tempFolder } from '@bfloo/test-harness';

const HELP = [
  'Usage: bfloo [options]',
  '',
  'Options:',
  '  -h, --help     Show this help',
  "      --version  Show bfloo's version",
  ''
].join('\n');

// A folder set up the way a project could be: its bunfig.toml preloads a script that leaves a file
// named `ran`, so a run that reads the folder's bunfig.toml shows it
function trap(): string {
  const folder = tempFolder();
  writeFileSync(join(folder, 'bunfig.toml'), 'preload = ["./preload.ts"]\n');
  writeFileSync(join(folder, 'preload.ts'), "await Bun.write('ran', '');\n");
  return folder;
}

describe('the compiled bfloo', () => {
  test('prints its version on stdout', async () => {
    const run = await runBfloo(['--version'], { cwd: tempFolder() });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n', stderr: '' });
  });

  // stdout is a pipe here, so the help's headings come without colour
  test('prints its help when run with nothing inside a sound project', async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(
      join(folder, 'bfloo', 'config.yaml'),
      'databases:\n  main: { file: main.yaml }\n' +
        'environments:\n  local:\n    connections:\n      main: { url: { env: DATABASE_URL } }\n'
    );

    const run = await runBfloo([], { cwd: folder });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: HELP, stderr: '' });
  });

  test("shows its config's problems when run with nothing inside a project", async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(
      join(folder, 'bfloo', 'config.yaml'),
      [
        'databases:',
        '  main: { file: main.yaml }',
        'environments:',
        '  local:',
        '    conections:',
        '      main: { url: { env: DATABASE_URL } }',
        ''
      ].join('\n')
    );
    mkdirSync(join(folder, 'src'));

    const run = await runBfloo([], { cwd: join(folder, 'src') });

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: [
        '../bfloo/config.yaml:5:5  environments.local.conections',
        "  Unknown key 'conections': did you mean 'connections'?",
        ''
      ].join('\n')
    });
  });

  test('says no project is here when run with nothing outside one', async () => {
    const run = await runBfloo([], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout:
        'No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.\n\n' +
        HELP,
      stderr: ''
    });
  });

  test('refuses an unknown command on stderr, with exit code 2', async () => {
    const run = await runBfloo(['chekc'], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 2,
      signal: null,
      stdout: '',
      stderr: "Unknown command 'chekc'.\nRun 'bfloo --help' to see the commands.\n"
    });
  });
});

// Runs the command after it with stdout a pipe whose reader is gone, as when `bfloo --help | head -1`
// has read its line: the reader end is closed before the command starts, so its first write fails
const CLOSED_PIPE = 'mkfifo pipe && exec 3<>pipe 4>pipe 3<&- && rm pipe && exec "$@" >&4';

describe('a pipe its reader closed', () => {
  // The positive control: a Bun program that doesn't handle it ends with a stack trace and code 1
  test('ends plain bun with exit code 1', async () => {
    const folder = tempFolder();

    const run = await runProcess(
      ['bash', '-c', CLOSED_PIPE, 'bash', process.execPath, '-e', 'process.stdout.write("x")'],
      { cwd: folder }
    );

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: expect.stringContaining('EPIPE: broken pipe')
    });
  });

  test('leaves bfloo to end with its own exit code, saying nothing', async () => {
    const folder = tempFolder();

    const run = await runProcess(['bash', '-c', CLOSED_PIPE, 'bash', bflooBinary(), '--help'], {
      cwd: folder
    });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '', stderr: '' });
  });
});

// A binary built with Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs in, so
// a preload in a project's bunfig.toml would run inside bfloo. scripts/build.ts turns both off; this
// holds the bunfig.toml half
describe('a bunfig.toml in the folder', () => {
  // The positive control: without the build's switch, Bun runs the preload, so the trap works
  test('runs its preload in plain bun', async () => {
    const folder = trap();

    await runProcess([process.execPath, '-e', '0'], { cwd: folder });

    expect(existsSync(join(folder, 'ran'))).toBe(true);
  });

  test('runs no preload in the compiled bfloo', async () => {
    const folder = trap();

    const run = await runBfloo(['--version'], { cwd: folder });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n', stderr: '' });
    expect(existsSync(join(folder, 'ran'))).toBe(false);
  });
});
