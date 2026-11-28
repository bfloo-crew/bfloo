// `bfloo env` in a project on disk: its config and `.env` files read, the report, and the exit
// code with and without `--env`

import { describe, expect, spyOn, test } from 'bun:test';
import * as fs from 'node:fs';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { CONFIG_DOCS } from '../../config/constants.ts';
import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { COMMANDS } from '../registry.ts';

// A config with a project-wide `.env` and two environments, each reaching `main` by its own
// variable
const CONFIG = [
  'env_files: [.env]',
  'databases:',
  '  main: { schemas: [public] }',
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
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

describe('bfloo env', () => {
  test('shows every environment, with exit code 0 though one has a variable not set', async () => {
    expect(await env([], project())).toEqual({
      exitCode: 0,
      stdout: [
        'bfloo env · 1 not set · 2 environments read 2 variables',
        '',
        '  local        reads .env',
        '  └─ ✓ DATABASE_URL              .env, line 1',
        '  production   reads .env',
        '  └─ ✗ PRODUCTION_DATABASE_URL   not set: looked in the shell and .env',
        '',
        '  Next: set it in the shell or in a file the environment reads, then bfloo ping',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('fails for the environment --env names when a variable is not set, the verdict saying so, nothing on stderr', async () => {
    expect(await env(['--env', 'production'], project())).toEqual({
      exitCode: 1,
      stdout: [
        'bfloo env · 1 not set · production reads 1 variable',
        '',
        '  production   reads .env',
        '  └─ ✗ PRODUCTION_DATABASE_URL   not set: looked in the shell and .env',
        '',
        '  Next: set it in the shell or in a file the environment reads, then bfloo ping --env production',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('fails for an environment whose variable the shell sets empty', async () => {
    const outcome = await env(['--env', 'production'], project(), { PRODUCTION_DATABASE_URL: '' });

    expect(outcome).toEqual({
      exitCode: 1,
      stdout: [
        'bfloo env · 1 not set · production reads 1 variable',
        '',
        '  production   reads .env',
        '  └─ ✗ PRODUCTION_DATABASE_URL   set but empty in the shell',
        '',
        '  Next: set it in the shell or in a file the environment reads, then bfloo ping --env production',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('passes for the environment --env names when every variable is set', async () => {
    const outcome = await env(['--env', 'production'], project(), {
      PRODUCTION_DATABASE_URL: 'postgres://db/app'
    });

    expect(outcome).toEqual({
      exitCode: 0,
      stdout: [
        'bfloo env · all set · production reads 1 variable',
        '',
        '  production   reads .env',
        '  └─ ✓ PRODUCTION_DATABASE_URL   the shell',
        ''
      ].join('\n'),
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
      stdout: [
        'bfloo env · all set · production reads 1 variable',
        '',
        '  production   reads .env.production, then .env',
        '  └─ ✓ PRODUCTION_DATABASE_URL   .env.production, line 1',
        ''
      ].join('\n'),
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
      stdout: [
        'bfloo env · all set · local reads 1 variable',
        '',
        '  local   reads .env',
        '  └─ ✓ DATABASE_URL   .env, line 1',
        ''
      ].join('\n'),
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
        'bfloo env · all set · local reads 1 variable',
        '',
        '  local   reads .env, then .env.local, then .env.d',
        '  └─ ⚠ DATABASE_URL   .env, line 1',
        "                      the value stops at '#', and the rest is read as a comment. Quote the value to keep it.",
        '',
        "  • .env.local is listed but doesn't exist",
        "  ⚠ .env.d can't be read: it is a folder",
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('refuses an environment the config does not have, with what it likely meant', async () => {
    expect(await env(['--env', 'locl'], project())).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: [
        "✗ bfloo/config.yaml has no environment 'locl'. Did you mean local?",
        '',
        '  Next: bfloo env lists every environment and what it reads.',
        ''
      ].join('\n')
    });
  });

  test('refuses an environment like none the config has, naming those it has', async () => {
    expect(await env(['--env', 'staging'], project())).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: [
        "✗ bfloo/config.yaml has no environment 'staging'",
        '',
        '  environments   local and production',
        '',
        '  Next: bfloo env lists every environment and what it reads.',
        ''
      ].join('\n')
    });
  });

  test('says no project is here, with exit code 1', async () => {
    expect(await env([], tempFolder())).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it',
        '',
        '  Next: bfloo init starts one.',
        ''
      ].join('\n')
    });
  });

  test("shows the config's problems instead, with exit code 1", async () => {
    const root = project(`${CONFIG}colour: red\n`);

    expect(await env([], root)).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ bfloo/config.yaml has 1 problem',
        '',
        '  1  bfloo/config.yaml:11:1  colour',
        "     Unknown key 'colour': the keys here are env_files, databases and environments.",
        '',
        '  Next: put it right in bfloo/config.yaml.',
        '  See every config option: ' + CONFIG_DOCS,
        ''
      ].join('\n')
    });
  });
});

// The status of each variable a `--json` report gives, in order, environment by environment
function statuses(stdout: string): unknown[] {
  const report: unknown = JSON.parse(stdout);
  const environments =
    typeof report === 'object' && report !== null && 'environments' in report
      ? report.environments
      : [];
  return (Array.isArray(environments) ? environments : []).flatMap((environment: unknown) =>
    typeof environment === 'object' &&
    environment !== null &&
    'variables' in environment &&
    Array.isArray(environment.variables)
      ? environment.variables.map((variable: unknown) =>
          typeof variable === 'object' && variable !== null && 'status' in variable
            ? variable.status
            : undefined
        )
      : []
  );
}

describe('bfloo env --json', () => {
  test('gives the report as one line of JSON on stdout, never a value', async () => {
    const run = await env(['--json'], project());

    expect({ ...run, stdout: JSON.parse(run.stdout) }).toEqual({
      exitCode: 0,
      stdout: {
        environments: [
          {
            name: 'local',
            files: ['.env'],
            variables: [
              {
                name: 'DATABASE_URL',
                status: 'set',
                source: { from: 'file', file: '.env', line: 1, cut: false }
              }
            ]
          },
          {
            name: 'production',
            files: ['.env'],
            variables: [
              {
                name: 'PRODUCTION_DATABASE_URL',
                status: 'not_set',
                looked_in: [{ from: 'shell' }, { from: 'file', file: '.env' }]
              }
            ]
          }
        ],
        files: [{ path: '.env', status: 'read' }]
      },
      stderr: ''
    });
    expect(run.stdout).toMatch(/^\{[^\n]*\}\n$/);
    expect(run.stdout).not.toContain('postgres://');
  });

  test.each<{ variable: string; shell: Record<string, string>; status: string }>([
    { variable: 'not set', shell: {}, status: 'not_set' },
    { variable: 'set to nothing', shell: { PRODUCTION_DATABASE_URL: '' }, status: 'empty' }
  ])(
    'fails for the environment --env names with a variable $variable, nothing on stderr',
    async ({ shell, status }) => {
      const run = await env(['--env', 'production', '--json'], project(), shell);

      expect({ ...run, stdout: statuses(run.stdout) }).toEqual({
        exitCode: 1,
        stdout: [status],
        stderr: ''
      });
    }
  );

  test('passes for the environment --env names when every variable is set', async () => {
    const run = await env(['--env', 'local', '--json'], project());

    expect({ ...run, stdout: statuses(run.stdout) }).toEqual({
      exitCode: 0,
      stdout: ['set'],
      stderr: ''
    });
  });

  test("gives a config it can't read as a problem, with exit code 1", async () => {
    const root = tempFolder();
    mkdirSync(join(root, 'bfloo'));
    symlinkSync('config.yaml', join(root, 'bfloo', 'config.yaml'));

    const run = await env(['--json'], root);

    expect({ ...run, stdout: JSON.parse(run.stdout) }).toEqual({
      exitCode: 1,
      stdout: {
        problems: [
          {
            kind: 'unreadable',
            message:
              "Couldn't look for bfloo/config.yaml in this folder: a symbolic link points back at itself."
          }
        ]
      },
      stderr: ''
    });
  });

  test('gives an environment the config does not have as a problem, with exit code 2', async () => {
    const run = await env(['--env', 'prodution', '--json'], project());

    expect({ ...run, stdout: JSON.parse(run.stdout) }).toEqual({
      exitCode: 2,
      stdout: {
        problems: [
          {
            kind: 'unknown_environment',
            message: "bfloo/config.yaml has no environment 'prodution'. Did you mean production?"
          }
        ]
      },
      stderr: ''
    });
  });

  test('gives no project here as a problem, with exit code 1', async () => {
    const run = await env(['--json'], tempFolder());

    expect({ ...run, stdout: JSON.parse(run.stdout) }).toEqual({
      exitCode: 1,
      stdout: {
        problems: [
          {
            kind: 'no_project',
            message:
              'No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.'
          }
        ]
      },
      stderr: ''
    });
  });

  test("gives the config's problems at their places, with exit code 1", async () => {
    const run = await env(['--json'], project(`${CONFIG}colour: red\n`));

    expect({ ...run, stdout: JSON.parse(run.stdout) }).toEqual({
      exitCode: 1,
      stdout: {
        problems: [
          {
            kind: 'config',
            file: 'bfloo/config.yaml',
            line: 11,
            column: 1,
            path: 'colour',
            message:
              "Unknown key 'colour': the keys here are env_files, databases and environments."
          }
        ]
      },
      stderr: ''
    });
  });
});
