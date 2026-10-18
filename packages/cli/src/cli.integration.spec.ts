import { describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { run } from './cli.ts';
import { COMMANDS } from './commands.ts';
import { render } from './output.ts';

const HELP = [
  'Usage: bfloo [options]',
  '',
  'Options:',
  '  -h, --help     Show this help',
  "      --version  Show bfloo's version",
  ''
].join('\n');

describe('run with no arguments', () => {
  test('prints the help inside a project', async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(join(folder, 'bfloo', 'config.yaml'), '');
    mkdirSync(join(folder, 'src'));

    const outcome = await run([], COMMANDS, { cwd: join(folder, 'src') });

    expect({ ...outcome, stdout: render(outcome.stdout, false) }).toEqual({
      exitCode: 0,
      stdout: HELP,
      stderr: []
    });
  });

  test('says no project is here, then prints the help, outside one', async () => {
    const outcome = await run([], COMMANDS, { cwd: tempFolder() });

    expect({ ...outcome, stdout: render(outcome.stdout, false) }).toEqual({
      exitCode: 0,
      stdout:
        'No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.\n\n' +
        HELP,
      stderr: []
    });
  });

  test("says where and why it can't look for a project, with exit code 1", async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    symlinkSync('config.yaml', join(folder, 'bfloo', 'config.yaml'));

    const outcome = await run([], COMMANDS, { cwd: folder });

    expect({ ...outcome, stderr: render(outcome.stderr, false) }).toEqual({
      exitCode: 1,
      stdout: [],
      stderr: `Can't look for bfloo/config.yaml in '${folder}': a symbolic link points back at itself.\n`
    });
  });
});
