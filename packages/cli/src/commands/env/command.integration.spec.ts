// `bfloo env` in a project on disk: its config and `.env` files read, the report, and the exit
// code with and without `--env`

import { describe, expect, spyOn, test } from 'bun:test';
import * as fs from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { COMMANDS } from '../index.ts';

// A config with a project-wide `.env` and two environments, each reaching `main` by its own
// variable
const CONFIG = [
  'env_files: [.env]',
  'databases:',
  '  main: { file: main.yaml }',
  'environments:',
  '  local:',
  '    connections:',
  '      main: { url: { env: DATABASE_URL } }',
  '  production:',
  '    connections:',
  '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
  ''
].join('\n');

// A project whose config is `config`, with a `.env` setting the local database's address
function project(config = CONFIG): string {
  const root = tempFolder();
  mkdirSync(join(root, 'bfloo'));
  writeFileSync(join(root, 'bfloo', 'config.yaml'), config);
  writeFileSync(join(root, '.env'), 'DATABASE_URL=postgres://localhost/app\n');
  return root;
}

// `bfloo env` with its arguments, as a person reads its outcome
async function env(args: string[], cwd: string, shell: Record<string, string> = {}) {
  const outcome = await run(['env', ...args], COMMANDS, { cwd, shell });
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, false),
    stderr: render(outcome.stderr, false)
  };
}

describe('bfloo env', () => {
  test('shows every environment, with exit code 0 though one has a variable not set', async () => {
    expect(await env([], project())).toEqual({
      exitCode: 0,
      stdout: [
        'local',
        '  DATABASE_URL             .env, line 1',
        'production',
        '  PRODUCTION_DATABASE_URL  not set: looked in the shell and .env',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('fails for the environment --env names when a variable is not set, saying so', async () => {
    expect(await env(['--env', 'production'], project())).toEqual({
      exitCode: 1,
      stdout: 'production\n  PRODUCTION_DATABASE_URL  not set: looked in the shell and .env\n',
      stderr: "1 variable isn't set in production.\n"
    });
  });

  test('fails for an environment whose variable the shell sets empty', async () => {
    const outcome = await env(['--env', 'production'], project(), { PRODUCTION_DATABASE_URL: '' });

    expect(outcome).toEqual({
      exitCode: 1,
      stdout: 'production\n  PRODUCTION_DATABASE_URL  set but empty in the shell\n',
      stderr: "1 variable isn't set in production.\n"
    });
  });

  test('passes for the environment --env names when every variable is set', async () => {
    const outcome = await env(['--env', 'production'], project(), {
      PRODUCTION_DATABASE_URL: 'postgres://db/app'
    });

    expect(outcome).toEqual({
      exitCode: 0,
      stdout: 'production\n  PRODUCTION_DATABASE_URL  the shell\n',
      stderr: ''
    });
  });

  test("looks in the environment's own files before the project's", async () => {
    const root = project(
      CONFIG.replace('  production:\n', '  production:\n    env_files: [.env.production]\n')
    );
    writeFileSync(join(root, '.env.production'), 'PRODUCTION_DATABASE_URL=postgres://db/app\n');
    writeFileSync(join(root, '.env'), 'PRODUCTION_DATABASE_URL=postgres://other/app\n');

    expect(await env(['--env', 'production'], root)).toEqual({
      exitCode: 0,
      stdout: 'production\n  PRODUCTION_DATABASE_URL  .env.production, line 1\n',
      stderr: ''
    });
  });

  test('reads only the files of the environment --env names', async () => {
    const root = project(
      CONFIG.replace('  production:\n', '  production:\n    env_files: [.env.production]\n')
    );
    writeFileSync(join(root, '.env.production'), 'PRODUCTION_DATABASE_URL=postgres://db/app\n');
    const reads = spyOn(fs, 'readFileSync');

    expect(await env(['--env', 'local'], root)).toEqual({
      exitCode: 0,
      stdout: 'local\n  DATABASE_URL  .env, line 1\n',
      stderr: ''
    });
    expect(reads.mock.calls.map(([path]) => path)).not.toContain(join(root, '.env.production'));
  });

  test('ends with each file it could not read and each value a # cut short', async () => {
    const root = project(
      CONFIG.replace('env_files: [.env]', 'env_files: [.env, .env.local, .env.d]')
    );
    writeFileSync(join(root, '.env'), 'DATABASE_URL=postgres://localhost/app#2\n');
    mkdirSync(join(root, '.env.d'));

    expect(await env(['--env', 'local'], root)).toEqual({
      exitCode: 0,
      stdout: [
        'local',
        '  DATABASE_URL  .env, line 1',
        '',
        ".env.local is listed but doesn't exist.",
        ".env.d can't be read: it is a folder.",
        "DATABASE_URL in .env, line 1: the value stops at '#', and the rest is read as a comment. " +
          'Quote the value to keep it.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('refuses an environment the config does not have, with what it likely meant', async () => {
    expect(await env(['--env', 'locl'], project())).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: "Unknown environment 'locl': did you mean 'local'?\n"
    });
  });

  test('refuses an environment like none the config has, naming those it has', async () => {
    expect(await env(['--env', 'staging'], project())).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: "Unknown environment 'staging': the environments are 'local' and 'production'.\n"
    });
  });

  test('says no project is here, with exit code 1', async () => {
    expect(await env([], tempFolder())).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.\n'
    });
  });

  test("shows the config's problems instead, with exit code 1", async () => {
    const root = project(`${CONFIG}colour: red\n`);

    expect(await env([], root)).toEqual({
      exitCode: 1,
      stdout: '',
      stderr:
        'bfloo/config.yaml:11:1  colour\n' +
        "  Unknown key 'colour': the keys here are 'env_files', 'databases' and 'environments'.\n"
    });
  });
});
