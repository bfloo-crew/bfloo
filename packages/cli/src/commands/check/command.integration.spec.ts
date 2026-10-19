// `bfloo check` in a project on disk: what it says without reaching a server (not set up, weak
// TLS, a missing authority, `--env` and `--db` refused), then against the run's PostgreSQL 16 (a
// database reached with and without TLS, from the shell or a `.env`), the report and its JSON,
// and the exit code of each outcome

import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  serverTls,
  tempFolder
} from '@bfloo/test-harness';

import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { recordedProgress } from '../../test/progress.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// A config of two environments: local reaches main by DATABASE_URL and analytics by
// ANALYTICS_URL, production main alone by PRODUCTION_DATABASE_URL
const CONFIG = [
  'databases:',
  '  main: { file: main.yaml }',
  '  analytics: { file: analytics.yaml }',
  'environments:',
  '  local:',
  '    connections:',
  '      main: { url: { env: DATABASE_URL } }',
  '      analytics: { url: { env: ANALYTICS_URL } }',
  '  production:',
  '    connections:',
  '      main: { url: { env: PRODUCTION_DATABASE_URL } }',
  ''
].join('\n');

// A project whose config is `config`, in a folder of the test's own
function project(config = CONFIG): string {
  const root = tempFolder();
  mkdirSync(join(root, 'bfloo'));
  writeFileSync(join(root, 'bfloo', 'config.yaml'), config);
  return root;
}

// The address of a test's database as the superuser, with the parameters given
function addressOf(connection: DatabaseConnection, parameters = ''): string {
  const { user, password, host, port, database } = connection;
  return `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}${parameters}`;
}

// `bfloo check` with its arguments and the shell given, as a person reads its outcome
async function check(args: string[], cwd: string, shell: Record<string, string> = {}) {
  const outcome = await run(['check', ...args], COMMANDS, { cwd, shell });
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, false),
    stderr: render(outcome.stderr, false)
  };
}

// An address for another machine asking for TLS that checks nothing, refused before connecting
const WEAK = 'postgres://app:secret@db.example.com/app?sslmode=require';

// What the weak address is told, before its fix
const WEAK_SAID =
  'DATABASE_URL asks for sslmode=require: the connection is encrypted, but nothing checks it ' +
  'reaches your server. Use sslmode=verify-full, or allow it for this connection in the ' +
  'configuration file with:';

// What the server's version is said as, in a line of the report
const VERSION = String.raw`PostgreSQL 16\.\d+`;

// A place in a line of the report, its dots read as dots
const placeIn = (connection: DatabaseConnection) =>
  `${connection.host}:${connection.port}/${connection.database}`.replaceAll('.', String.raw`\.`);

describe('bfloo check, without a server', () => {
  test('fails with exit code 1 when --env names an environment not set up here', async () => {
    expect(await check(['--env', 'production'], project())).toEqual({
      exitCode: 1,
      stdout: [
        'production',
        "  main  ✗   PRODUCTION_DATABASE_URL isn't set (bfloo env --env production shows where it's looked for)",
        '',
        '1 of 1 connection failed.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('fails with exit code 1 when nothing could be checked', async () => {
    const outcome = await check([], project());

    expect({
      exitCode: outcome.exitCode,
      last: outcome.stdout.trimEnd().split('\n').at(-1)
    }).toEqual({
      exitCode: 1,
      last: 'Nothing could be checked here: no environment is set up.'
    });
  });

  test('refuses TLS that leaves another machine unchecked, with the key that allows it', async () => {
    expect(
      await check(['--db', 'main', '--env', 'local'], project(), { DATABASE_URL: WEAK })
    ).toEqual({
      exitCode: 1,
      stdout: [
        'local',
        `  main  ✗   ${WEAK_SAID}`,
        '              allow_unverified_tls: true',
        '',
        '1 of 1 connection failed.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test("says an address's sslrootcert that doesn't exist, without connecting", async () => {
    const root = realpathSync(project());

    const outcome = await check(['--db', 'main', '--env', 'local'], root, {
      DATABASE_URL: 'postgres://app@127.0.0.1:1/app?sslmode=verify-full&sslrootcert=certs/none.pem'
    });

    expect({ exitCode: outcome.exitCode, line: outcome.stdout.split('\n')[1] }).toEqual({
      exitCode: 1,
      line: `  main  ✗   DATABASE_URL's sslrootcert names ${join(root, 'certs', 'none.pem')}, which doesn't exist.`
    });
  });

  test('gives each database failed or not set up as one line of JSON with --json', async () => {
    const outcome = await check(['--json'], project(), { DATABASE_URL: WEAK });

    expect({
      ...outcome,
      lines: outcome.stdout.split('\n').length,
      stdout: JSON.parse(outcome.stdout)
    }).toEqual({
      exitCode: 1,
      lines: 2,
      stdout: {
        environments: [
          {
            name: 'local',
            connections: [
              {
                database: 'main',
                status: 'failed',
                problem: {
                  kind: 'weak_tls',
                  message: WEAK_SAID,
                  fix: ['allow_unverified_tls: true']
                }
              },
              { database: 'analytics', status: 'not_set_up', variables: ['ANALYTICS_URL'] }
            ]
          },
          {
            name: 'production',
            connections: [
              { database: 'main', status: 'not_set_up', variables: ['PRODUCTION_DATABASE_URL'] }
            ]
          }
        ]
      },
      stderr: ''
    });
  });

  test.each([
    {
      call: '--db alone',
      args: ['--db', 'mian'],
      said: "Unknown database 'mian': did you mean 'main'?"
    },
    {
      call: '--db with an --env that lacks it',
      args: ['--env', 'production', '--db', 'analytics'],
      said: "Unknown database 'analytics' in production: the databases are 'main'."
    }
  ])(
    // Each row's arguments are copied out of the table, which Bun hands back read-only
    'refuses with exit code 2 a database $call names that the config lacks',
    async ({ args, said }) => {
      expect(await check([...args], project())).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: `${said}\n`
      });
    }
  );

  test('refuses an unknown database as a --json problem with --json', async () => {
    const outcome = await check(['--json', '--db', 'mian'], project());

    expect({ ...outcome, stdout: JSON.parse(outcome.stdout) }).toEqual({
      exitCode: 2,
      stdout: {
        problems: [
          { kind: 'unknown_database', message: "Unknown database 'mian': did you mean 'main'?" }
        ]
      },
      stderr: ''
    });
  });

  test('says no project is here, with exit code 1', async () => {
    const outcome = await check([], tempFolder());

    expect({ exitCode: outcome.exitCode, stderr: outcome.stderr }).toEqual({
      exitCode: 1,
      stderr: expect.stringMatching(/^No Bfloo project here/)
    });
  });
});

describe('bfloo check, its progress', () => {
  test('shows each environment and a task per database, laid out as the report, each ended as the report says, then finishes it', async () => {
    const shown = recordedProgress();

    await run(['check'], COMMANDS, {
      cwd: project(),
      shell: { DATABASE_URL: WEAK },
      progress: shown.start
    });

    expect(shown.events).toEqual([
      'start transient',
      'line local (bold)',
      'task   main       Connecting…',
      'task   analytics  Connecting…',
      'line production (bold)',
      'task   main       Connecting…',
      `fail   main       ${WEAK_SAID}`,
      "skip   analytics  not set up here: ANALYTICS_URL isn't set (bfloo env --env local shows where it's looked for)",
      "skip   main       not set up here: PRODUCTION_DATABASE_URL isn't set (bfloo env --env production shows where it's looked for)",
      'finish'
    ]);
  });

  // The report's lines below read as the tasks ended: each label, the task's mark in its slot,
  // then its words; with --env, a database not set up fails rather than skips
  test('ends each task as the report then shows it, a database not set up failing with --env', async () => {
    const shown = recordedProgress();

    const outcome = await run(['check', '--env', 'local'], COMMANDS, {
      cwd: project(),
      shell: { DATABASE_URL: WEAK },
      progress: shown.start
    });

    expect({
      ended: shown.events.filter((event) => /^(fail|skip|succeed) /.test(event)),
      report: render(outcome.stdout, false).split('\n').slice(1, 4)
    }).toEqual({
      ended: [
        `fail   main       ${WEAK_SAID}`,
        "fail   analytics  ANALYTICS_URL isn't set (bfloo env --env local shows where it's looked for)"
      ],
      report: [
        `  main       ✗   ${WEAK_SAID}`,
        '                   allow_unverified_tls: true',
        "  analytics  ✗   ANALYTICS_URL isn't set (bfloo env --env local shows where it's looked for)"
      ]
    });
  });

  test('starts none with --json, whose line is for a program', async () => {
    const shown = recordedProgress();

    await run(['check', '--json'], COMMANDS, {
      cwd: project(),
      shell: {},
      progress: shown.start
    });

    expect(shown.events).toEqual([]);
  });
});

describePostgres('bfloo check', () => {
  test('reaches a database without TLS on this machine, and lists the rest not set up, with exit code 0', async () => {
    const { connection } = await freshDatabase();

    const outcome = await check([], project(), { DATABASE_URL: addressOf(connection) });

    expect(outcome).toEqual({
      exitCode: 0,
      stdout: expect.stringMatching(
        new RegExp(
          [
            '^local',
            `  main       ✓   ${VERSION} · ${placeIn(connection)}, role postgres, superuser · no TLS \\(this machine\\)`,
            String.raw`  analytics  –   not set up here: ANALYTICS_URL isn't set \(bfloo env --env local shows where it's looked for\)`,
            'production',
            String.raw`  main       –   not set up here: PRODUCTION_DATABASE_URL isn't set \(bfloo env --env production shows where it's looked for\)`,
            '',
            String.raw`1 connection is reachable; 2 connections aren't set up here\.`,
            '$'
          ].join('\n')
        )
      ),
      stderr: ''
    });
  });

  test("reaches the databases of two environments at once, reported in the config's order", async () => {
    const { connection } = await freshDatabase();
    const address = addressOf(connection);

    const outcome = await check(['--db', 'main'], project(), {
      DATABASE_URL: address,
      PRODUCTION_DATABASE_URL: address
    });

    expect({
      exitCode: outcome.exitCode,
      environments: outcome.stdout.split('\n').filter((line) => !line.startsWith(' ')),
      last: outcome.stdout.trimEnd().split('\n').at(-1)
    }).toEqual({
      exitCode: 0,
      environments: ['local', 'production', '', 'All 2 connections are reachable.', ''],
      last: 'All 2 connections are reachable.'
    });
  });

  test("takes a database's address from a .env file the config lists", async () => {
    const { connection } = await freshDatabase();
    const root = project(`env_files: [.env]\n${CONFIG}`);
    writeFileSync(join(root, '.env'), `DATABASE_URL=${addressOf(connection)}\n`);

    const outcome = await check(['--env', 'local', '--db', 'main'], root);

    expect({ exitCode: outcome.exitCode, line: outcome.stdout.split('\n')[1] }).toEqual({
      exitCode: 0,
      line: expect.stringMatching(new RegExp(`^  main  ✓   ${VERSION} · ${placeIn(connection)},`))
    });
  });

  test('fails with exit code 1 for a password the server refuses, never printing it', async () => {
    const { connection } = await freshDatabase();
    const password = 'not-the-password-7f3a';

    const outcome = await check(['--db', 'main', '--env', 'local'], project(), {
      DATABASE_URL: addressOf({ ...connection, password })
    });

    expect({
      ...outcome,
      printed: `${outcome.stdout}${outcome.stderr}`.includes(password)
    }).toEqual({
      exitCode: 1,
      stdout: [
        'local',
        "  main  ✗   The server refused the password for 'postgres', or has no role by that name.",
        '',
        '1 of 1 connection failed.',
        ''
      ].join('\n'),
      stderr: '',
      printed: false
    });
  });

  test('gives the report as one line of JSON with --json, what the config reached apart from what the server said', async () => {
    const { connection } = await freshDatabase();

    const outcome = await check(['--json', '--env', 'local', '--db', 'main'], project(), {
      DATABASE_URL: addressOf(connection)
    });

    expect({
      ...outcome,
      lines: outcome.stdout.split('\n').length,
      stdout: JSON.parse(outcome.stdout)
    }).toEqual({
      exitCode: 0,
      lines: 2,
      stdout: {
        environments: [
          {
            name: 'local',
            connections: [
              {
                database: 'main',
                status: 'reachable',
                target: {
                  host: connection.host,
                  port: connection.port,
                  database: connection.database,
                  role: 'postgres'
                },
                server: { version: expect.stringMatching(/^16\.\d+$/), superuser: true },
                tls: { mode: 'disable', default: true, version: null, allowed_unverified: false }
              }
            ]
          }
        ]
      },
      stderr: ''
    });
  });
});

describePostgres(
  'bfloo check, over TLS',
  () => {
    test("reaches a database verified in full against the project's own authority", async () => {
      const { connection } = await freshDatabase();
      const root = project();
      mkdirSync(join(root, 'certs'));
      writeFileSync(join(root, 'certs', 'ca.pem'), serverTls(connection).authority);

      const outcome = await check(['--env', 'local', '--db', 'main'], root, {
        DATABASE_URL: addressOf(connection, '?sslmode=verify-full&sslrootcert=certs/ca.pem')
      });

      expect({ exitCode: outcome.exitCode, line: outcome.stdout.split('\n')[1] }).toEqual({
        exitCode: 0,
        line: expect.stringMatching(/ · TLS 1\.[23], server verified$/)
      });
    });
  },
  { tls: true }
);
