// A bare `bfloo` in folders on disk: that the config is fine and the help in a sound project, the
// config's problems, no project, and a folder it can't look in

import { describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { COMMANDS } from '../commands/registry.ts';
import { CONFIG_DOCS } from '../config/constants.ts';
import { render } from '../output/terminal.ts';
import { SOUND } from '../test/config.fixtures.ts';
import { run } from './run.ts';

// What `bfloo --help` prints
const HELP = [
  'Usage: bfloo <command> [options]',
  '',
  'Commands:',
  '  init    Start a project: its config, from the database address it already sets',
  "  env     Show where the config's variables come from, never their values",
  '  ping    Check that each database the config lists can be reached, safely',
  "  review  Replays a pull request's migrations and reviews what they do",
  '  gate    Blocks a deploy to a database that has drifted, or a dangerous change',
  '',
  'Options:',
  '  -h, --help     Show this help',
  "      --version  Show bfloo's version",
  '',
  "Run 'bfloo <command> --help' for a command's options.",
  ''
].join('\n');

// A project at `folder` whose config holds `text`, with a `src` folder to run in
function project(folder: string, text: string): string {
  mkdirSync(join(folder, 'bfloo'));
  writeFileSync(join(folder, 'bfloo', 'config.yaml'), text);
  mkdirSync(join(folder, 'src'));
  return join(folder, 'src');
}

// A run's outcome as a person reads it, with colour off
async function bare(cwd: string) {
  const outcome = await run([], COMMANDS, { cwd, shell: {} });
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

describe('run with no arguments', () => {
  test('says the config is fine, from where it runs, then prints the help, inside a sound project', async () => {
    const src = project(tempFolder(), SOUND);

    expect(await bare(src)).toEqual({
      exitCode: 0,
      stdout: `✓ ../bfloo/config.yaml is fine\n\n${HELP}`,
      stderr: ''
    });
  });

  test("names the config as bfloo/config.yaml when it runs in the project's own folder", async () => {
    const folder = tempFolder();
    project(folder, SOUND);

    expect(await bare(folder)).toEqual({
      exitCode: 0,
      stdout: `✓ bfloo/config.yaml is fine\n\n${HELP}`,
      stderr: ''
    });
  });

  test("shows the config's problems, from where it runs, with exit code 1", async () => {
    const src = project(tempFolder(), `${SOUND}colour: red\n`);

    expect(await bare(src)).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ ../bfloo/config.yaml has 1 problem',
        '',
        '  1  ../bfloo/config.yaml:7:1  colour',
        '     Unknown key colour: the keys here are env_files, databases and environments.',
        '',
        '  Next: put it right in ../bfloo/config.yaml; every option: ' + CONFIG_DOCS,
        ''
      ].join('\n')
    });
  });

  test('says no project is here and how to start one, then prints the help, outside one', async () => {
    expect(await bare(tempFolder())).toEqual({
      exitCode: 0,
      stdout:
        '– No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.\n' +
        'Next: bfloo init starts one.\n\n' +
        HELP,
      stderr: ''
    });
  });

  test("says where and why it can't look for a project, with exit code 1", async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    symlinkSync('config.yaml', join(folder, 'bfloo', 'config.yaml'));

    expect(await bare(folder)).toEqual({
      exitCode: 1,
      stdout: '',
      stderr:
        "✗ Couldn't look for bfloo/config.yaml in this folder: a symbolic link points back at itself\n"
    });
  });
});
