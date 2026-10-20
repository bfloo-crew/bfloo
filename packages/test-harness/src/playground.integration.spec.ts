// The playground script run as a person runs it, in a home folder of the test's own and without
// Docker: a wrong call, a playground that can't start, and a clean-up that deletes the folders
// the script made, leaves the rest, and fails for the containers it couldn't reach. Never with
// Docker: a clean-up there would remove the developer's own playgrounds' containers

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { runProcess } from './process.ts';
import { MARKER, MARKER_TEXT } from './runner/playground.ts';
import { tempFolder } from './temp-folder.ts';

// The script under test
const PLAYGROUND = join(import.meta.dirname, 'playground.ts');

// Runs the script with its arguments in a home folder of the test's own, only Bun's own folder on
// the PATH, so no docker command is found
function playground(args: string[], home: string) {
  return runProcess([process.execPath, '--no-env-file', PLAYGROUND, ...args], {
    cwd: tempFolder(),
    env: { HOME: home, USERPROFILE: home, PATH: dirname(process.execPath) },
    timeout: 10_000
  });
}

// Whether the folder playgrounds go in was made in a home folder; Bun keeps caches of its own in
// one, such as macOS's Library, so the home folder itself is never empty
function playgroundsMade(home: string): boolean {
  return existsSync(join(home, 'bfloo-playground'));
}

describe('the playground script, without Docker', () => {
  test('refuses a call it has no use for, with exit code 2, making nothing', async () => {
    const home = tempFolder();

    expect({ ...(await playground(['--stop'], home)), made: playgroundsMade(home) }).toEqual({
      exitCode: 2,
      signal: null,
      stdout: '',
      stderr: 'Usage: bun run playground [--clean]\n',
      made: false
    });
  });

  test('makes no playground, with exit code 1, saying Docker runs its PostgreSQL', async () => {
    const home = tempFolder();

    expect({ ...(await playground([], home)), made: playgroundsMade(home) }).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: "Docker isn't installed: the playground's PostgreSQL runs in Docker.\n",
      made: false
    });
  });

  test('deletes the folders it made, leaves the rest, and fails for the containers it left', async () => {
    const home = tempFolder();
    const root = join(home, 'bfloo-playground');
    mkdirSync(join(root, '1'), { recursive: true });
    writeFileSync(join(root, '1', MARKER), MARKER_TEXT);
    mkdirSync(join(root, 'mine'));

    expect({ ...(await playground(['--clean'], home)), there: readdirSync(root) }).toEqual({
      exitCode: 1,
      signal: null,
      stdout: [
        `Deleted ${join(root, '1')}.`,
        `Left ${join(root, 'mine')}: the playground script didn't make it.`,
        ''
      ].join('\n'),
      stderr:
        "Docker isn't installed: the playgrounds' PostgreSQL containers are left until a clean-up with Docker.\n",
      there: ['mine']
    });
  });

  test('deletes the folder playgrounds go in once it made them all', async () => {
    const home = tempFolder();
    mkdirSync(join(home, 'bfloo-playground', '1'), { recursive: true });
    writeFileSync(join(home, 'bfloo-playground', '1', MARKER), MARKER_TEXT);

    await playground(['--clean'], home);

    expect(existsSync(join(home, 'bfloo-playground'))).toBe(false);
  });
});
