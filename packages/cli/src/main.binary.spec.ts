// Packages
import { describe, expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Project packages
import { runBfloo, runProcess, tempFolder } from '@bfloo/test-harness';

// A folder set up the way a project could be: its bunfig.toml preloads a script that leaves a file
// named `ran`, so a run that reads the folder's bunfig.toml shows it
function trap(): string {
  const folder = tempFolder();
  writeFileSync(join(folder, 'bunfig.toml'), 'preload = ["./preload.ts"]\n');
  writeFileSync(join(folder, 'preload.ts'), "await Bun.write('ran', '');\n");
  return folder;
}

describe('the compiled bfloo', () => {
  test('prints the greeting', async () => {
    const run = await runBfloo([], { cwd: tempFolder() });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: 'Hello, world!\n', stderr: '' });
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

    const run = await runBfloo([], { cwd: folder });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: 'Hello, world!\n', stderr: '' });
    expect(existsSync(join(folder, 'ran'))).toBe(false);
  });
});
