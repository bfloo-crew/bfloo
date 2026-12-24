// `bfloo ping` in a project on disk: what it says without reaching a server (not set up, weak
// TLS, a missing authority, `--env` and `--db` refused), then against the run's PostgreSQL (a
// database reached with and without TLS, from the shell or a `.env`), the report and its JSON,
// and the exit code of each outcome

import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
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
  '  main: { schemas: [public] }',
  '  analytics: { schemas: [public] }',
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

// A config whose production reaches main by its parts: the host as given, the password from
// DB_PASSWORD
function configInParts(host: string): string {
  return [
    'databases:',
    '  main: { schemas: [public] }',
    'environments:',
    '  production:',
    '    connections:',
    `      main: { host: ${host}, name: app, user: app, password: { env: DB_PASSWORD } }`,
    ''
  ].join('\n');
}

// The project's config written in the folder given
function writeProject(root: string, config: string): void {
  mkdirSync(join(root, 'bfloo'));
  writeFileSync(join(root, 'bfloo', 'config.yaml'), config);
}

// A project whose config is `config`, in a folder of the test's own
function project(config = CONFIG): string {
  const root = tempFolder();
  writeProject(root, config);
  return root;
}

// The address of a test's database as the superuser, with the parameters given
function addressOf(connection: DatabaseConnection, parameters = ''): string {
  const { user, password, host, port, database } = connection;
  return `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}${parameters}`;
}

// `bfloo ping` with its arguments and the shell given, as a person reads its outcome
async function ping(args: string[], cwd: string, shell: Record<string, string> = {}) {
  const outcome = await run(['ping', ...args], COMMANDS, { cwd, shell });
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// An address for another machine asking for TLS that checks nothing, refused before connecting
const WEAK = 'postgres://app:secret@db.example.com/app?sslmode=require';

// What the weak address is told, before its fix
const WEAK_SAID =
  'DATABASE_URL asks for sslmode=require: the connection is encrypted, but nothing checks it ' +
  'reaches your server. Use sslmode=verify-full, or allow it for this connection in the ' +
  'configuration file';

// What the server's version is said as, in a line of the report: the major the run's server runs,
// and any minor
const versionIn = (connection: DatabaseConnection) =>
  String.raw`PostgreSQL ${connection.major}\.\d+`;

// A place in a line of the report, its dots read as dots
const placeIn = (connection: DatabaseConnection) =>
  `${connection.host}:${connection.port}/${connection.database}`.replaceAll('.', String.raw`\.`);

describe('bfloo ping, without a server', () => {
  test('fails with exit code 1 when --env names an environment not set up here', async () => {
    expect(await ping(['--env', 'production'], project())).toEqual({
      exitCode: 1,
      stdout: [
        'bfloo ping · 1 failed · 0 of 1 database reached',
        '',
        '  production',
        "  └─ ✗ main   PRODUCTION_DATABASE_URL isn't set",
        "              Next: bfloo env --env production shows where it's looked for",
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('fails with exit code 1 when nothing could be checked', async () => {
    const outcome = await ping([], project());

    expect({
      exitCode: outcome.exitCode,
      verdict: outcome.stdout.split('\n')[0],
      next: outcome.stdout.trimEnd().split('\n').at(-1)
    }).toEqual({
      exitCode: 1,
      verdict:
        'bfloo ping · nothing checked · no database could be tried: their variables are not set',
      next: '  Next: bfloo env shows where each variable is looked for'
    });
  });

  test('says one database could not be tried for want of its variables, with where they are looked for', async () => {
    const outcome = await ping(['--db', 'analytics'], project());

    expect(outcome).toEqual({
      exitCode: 1,
      stdout: [
        'bfloo ping · nothing checked · no database could be tried: its variables are not set',
        '',
        '  local',
        "  └─ – analytics   not set up here: ANALYTICS_URL isn't set",
        '',
        '  Next: bfloo env shows where each variable is looked for',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('refuses TLS that leaves another machine unchecked, with the key that allows it', async () => {
    expect(
      await ping(['--db', 'main', '--env', 'local'], project(), { DATABASE_URL: WEAK })
    ).toEqual({
      exitCode: 1,
      stdout: [
        'bfloo ping · 1 failed · 0 of 1 database reached',
        '',
        '  local',
        `  └─ ✗ main   ${WEAK_SAID}`,
        '              Fix:',
        '              │ allow_unverified_tls: true',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  // `.invalid` is no server's name anywhere, so a run that tried it would say it was not found
  describe("a value of the person's own", () => {
    test('is not sent to a host only the config names, and the report says where both come from', async () => {
      const outcome = await ping([], project(configInParts('db.invalid')), {
        DB_PASSWORD: 'the-password'
      });

      expect(outcome).toEqual({
        exitCode: 1,
        stdout: [
          'bfloo ping · 1 failed · 0 of 1 database reached',
          '',
          '  production',
          "  └─ ✗ main   DB_PASSWORD would go to a host that only the project's files name",
          '              host       db.invalid, from bfloo/config.yaml',
          '              password   DB_PASSWORD, from the shell',
          '              Next: if that host is yours, set DB_HOST in the shell beside DB_PASSWORD, and write host in the config as { env: DB_HOST }',
          ''
        ].join('\n'),
        stderr: ''
      });
    });

    test('is refused in JSON as one message of its settings', async () => {
      const { stdout } = await ping(['--json'], project(configInParts('db.invalid')), {
        DB_PASSWORD: 'the-password'
      });

      expect(JSON.parse(stdout).environments[0].connections[0].problem).toEqual({
        kind: 'settings',
        message:
          "DB_PASSWORD would go to a host that only the project's files name: " +
          'host db.invalid, from bfloo/config.yaml; password DB_PASSWORD, from the shell. ' +
          'If that host is yours, set DB_HOST in the shell beside DB_PASSWORD, ' +
          'and write host in the config as { env: DB_HOST }.'
      });
    });

    test('is not sent to a host named in a .env file git tracks', async () => {
      const root = createRepo();
      writeProject(root, `env_files: [.env]\n${configInParts('{ env: DB_HOST }')}`);
      writeFileSync(join(root, '.env'), 'DB_HOST=db.invalid\n');
      git(root, 'add', '.env');

      const { stdout } = await ping([], root, {
        ...gitEnvironment(),
        DB_PASSWORD: 'the-password'
      });

      expect(stdout).toContain('host       DB_HOST, from .env:1, which git tracks');
      expect(stdout).not.toContain('db.invalid');
    });

    // `0.0.0.0` is not one of this machine's names (`LOCAL_HOSTS`), and nothing listens on its
    // port 1: a run that goes there is refused at once, without the network
    test('goes to a host named in a .env file git does not track', async () => {
      const root = createRepo();
      writeProject(root, `env_files: [.env]\n${configInParts('{ env: DB_HOST }, port: 1')}`);
      writeFileSync(join(root, '.env'), 'DB_HOST=0.0.0.0\n');

      const { stdout } = await ping([], root, {
        ...gitEnvironment(),
        DB_PASSWORD: 'the-password'
      });

      expect(stdout).toContain('0.0.0.0:1 refused the connection');
    });
  });

  // A value that is no address at all says what an address looks like, as a Next line in the
  // row and in the sentence of the JSON; the other problems of an address say what to change
  test('gives a value that is no address a Next line, in the row and in JSON', async () => {
    const shell = { DATABASE_URL: 'not an address' };
    const next =
      'check DATABASE_URL: an address looks like postgres://user:password@localhost:5432/database';

    const text = await ping(['--db', 'main', '--env', 'local'], project(), shell);
    const asJson = await ping(['--db', 'main', '--env', 'local', '--json'], project(), shell);

    expect({
      lines: text.stdout.split('\n').slice(3, 5),
      message: JSON.parse(asJson.stdout).environments[0].connections[0].problem.message
    }).toEqual({
      lines: [
        "  └─ ✗ main   DATABASE_URL isn't an address bfloo can read.",
        `              Next: ${next}`
      ],
      message: `DATABASE_URL isn't an address bfloo can read. ${next.replace('check', 'Check')}.`
    });
  });

  test.each([
    ['not a PostgreSQL address', 'mysql://app@db/app'],
    ['a Unix socket', 'postgres:///app']
  ])('gives %s no Next line: its sentence says what to change', async (_, address) => {
    const text = await ping(['--db', 'main', '--env', 'local'], project(), {
      DATABASE_URL: address
    });

    expect(text.stdout).not.toContain('Next:');
  });

  test("says an address's sslrootcert that doesn't exist, without connecting", async () => {
    const root = realpathSync(project());

    const outcome = await ping(['--db', 'main', '--env', 'local'], root, {
      DATABASE_URL: 'postgres://app@127.0.0.1:1/app?sslmode=verify-full&sslrootcert=certs/none.pem'
    });

    expect({ exitCode: outcome.exitCode, line: outcome.stdout.split('\n')[3] }).toEqual({
      exitCode: 1,
      line: `  └─ ✗ main   DATABASE_URL's sslrootcert names ${join(root, 'certs', 'none.pem')}, which doesn't exist`
    });
  });

  // A port nothing listens on: the phrase and its next in the row, one sentence in the JSON
  test('says a refused connection as a phrase and what to do, and as one sentence in JSON', async () => {
    const shell = { DATABASE_URL: 'postgres://app:secret@127.0.0.1:1/app?sslmode=disable' };

    const text = await ping(['--db', 'main', '--env', 'local'], project(), shell);
    const asJson = await ping(['--db', 'main', '--env', 'local', '--json'], project(), shell);

    expect({
      exitCode: text.exitCode,
      lines: text.stdout.split('\n').slice(3, 5),
      message: JSON.parse(asJson.stdout).environments[0].connections[0].problem.message
    }).toEqual({
      exitCode: 1,
      lines: [
        '  └─ ✗ main   127.0.0.1:1 refused the connection',
        '              Next: start PostgreSQL there, or check the host and port'
      ],
      message:
        '127.0.0.1:1 refused the connection: start PostgreSQL there, or check the host and port.'
    });
  });

  test('gives each database failed or not set up as one line of JSON with --json', async () => {
    const outcome = await ping(['--json'], project(), { DATABASE_URL: WEAK });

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
      said: [
        "✗ bfloo/config.yaml has no database 'mian'. Did you mean main?",
        '',
        '  Next: bfloo env lists every database and what it reads.',
        ''
      ].join('\n')
    },
    {
      call: '--db with an --env that lacks it',
      args: ['--env', 'production', '--db', 'analytics'],
      said: [
        "✗ bfloo/config.yaml has no database 'analytics' in production",
        '',
        '  databases   main',
        '',
        '  Next: bfloo env lists every database and what it reads.',
        ''
      ].join('\n')
    }
  ])(
    // Each row's arguments are copied out of the table, which Bun hands back read-only
    'refuses with exit code 2 a database $call names that the config lacks',
    async ({ args, said }) => {
      expect(await ping([...args], project())).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: said
      });
    }
  );

  test('refuses an unknown database as a --json problem with --json', async () => {
    const outcome = await ping(['--json', '--db', 'mian'], project());

    expect({ ...outcome, stdout: JSON.parse(outcome.stdout) }).toEqual({
      exitCode: 2,
      stdout: {
        problems: [
          {
            kind: 'unknown_database',
            message: "bfloo/config.yaml has no database 'mian'. Did you mean main?"
          }
        ]
      },
      stderr: ''
    });
  });

  test("says the config's problems with their heading and next step, with exit code 1", async () => {
    const root = project(`${CONFIG}colour: red\n`);

    const outcome = await ping([], root);

    expect({
      exitCode: outcome.exitCode,
      stdout: outcome.stdout,
      lines: outcome.stderr.split('\n').filter((line) => /has 1 problem|Next:|See every/.test(line))
    }).toEqual({
      exitCode: 1,
      stdout: '',
      lines: [
        '✗ bfloo/config.yaml has 1 problem',
        '  Next: put it right in bfloo/config.yaml.',
        expect.stringMatching(/^ {2}See every config option: /)
      ]
    });
  });

  test('says no project is here, with exit code 1', async () => {
    const outcome = await ping([], tempFolder());

    expect({ exitCode: outcome.exitCode, stderr: outcome.stderr }).toEqual({
      exitCode: 1,
      stderr: expect.stringMatching(/^✗ No Bfloo project here/)
    });
  });
});

describe('bfloo ping, its progress', () => {
  test('shows each environment and a task per database, laid out as the report, each ended as the report says, then finishes it', async () => {
    const shown = recordedProgress();

    await run(['ping'], COMMANDS, {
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
      "skip   analytics  not set up here: ANALYTICS_URL isn't set",
      "skip   main       not set up here: PRODUCTION_DATABASE_URL isn't set",
      'finish'
    ]);
  });

  // The report's lines below read as the tasks ended: each label, the task's mark in its slot,
  // then its words; with --env, a database not set up fails rather than skips
  test('ends each task as the report then shows it, a database not set up failing with --env', async () => {
    const shown = recordedProgress();

    const outcome = await run(['ping', '--env', 'local'], COMMANDS, {
      cwd: project(),
      shell: { DATABASE_URL: WEAK },
      progress: shown.start
    });

    expect({
      ended: shown.events.filter((event) => /^(fail|skip|succeed) /.test(event)),
      report: render(outcome.stdout, 0).split('\n').slice(3, 7)
    }).toEqual({
      ended: [`fail   main       ${WEAK_SAID}`, "fail   analytics  ANALYTICS_URL isn't set"],
      report: [
        `  ├─ ✗ main        ${WEAK_SAID}`,
        '  │                Fix:',
        '  │                │ allow_unverified_tls: true',
        "  └─ ✗ analytics   ANALYTICS_URL isn't set"
      ]
    });
  });

  test('starts none with --json, whose line is for a program', async () => {
    const shown = recordedProgress();

    await run(['ping', '--json'], COMMANDS, {
      cwd: project(),
      shell: {},
      progress: shown.start
    });

    expect(shown.events).toEqual([]);
  });
});

describePostgres(
  'bfloo ping',
  () => {
    test('reaches a database without TLS on this machine, and lists the rest not set up, with exit code 0', async () => {
      const { connection } = await freshDatabase();

      const outcome = await ping([], project(), { DATABASE_URL: addressOf(connection) });

      expect(outcome).toEqual({
        exitCode: 0,
        stdout: expect.stringMatching(
          new RegExp(
            [
              '^bfloo ping · reached · the database reached; 2 not set up here',
              '',
              '  local',
              `  ├─ ✓ main        ${versionIn(connection)}   ${placeIn(connection)}   postgres \\(superuser\\)   no TLS, this machine`,
              String.raw`  └─ – analytics   not set up here: ANALYTICS_URL isn't set`,
              '  production',
              String.raw`  └─ – main        not set up here: PRODUCTION_DATABASE_URL isn't set`,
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

      const outcome = await ping(['--db', 'main'], project(), {
        DATABASE_URL: address,
        PRODUCTION_DATABASE_URL: address
      });

      expect({
        exitCode: outcome.exitCode,
        verdict: outcome.stdout.split('\n')[0],
        environments: outcome.stdout
          .split('\n')
          .filter((line) => /^ {2}\S/.test(line) && !/[├└]/.test(line))
      }).toEqual({
        exitCode: 0,
        verdict: 'bfloo ping · reached · all 2 databases reached',
        environments: ['  local', '  production']
      });
    });

    test("takes a database's address from a .env file the config lists", async () => {
      const { connection } = await freshDatabase();
      const root = project(`env_files: [.env]\n${CONFIG}`);
      writeFileSync(join(root, '.env'), `DATABASE_URL=${addressOf(connection)}\n`);

      const outcome = await ping(['--env', 'local', '--db', 'main'], root);

      expect({ exitCode: outcome.exitCode, line: outcome.stdout.split('\n')[3] }).toEqual({
        exitCode: 0,
        line: expect.stringMatching(
          new RegExp(`^  └─ ✓ main   ${versionIn(connection)}   ${placeIn(connection)}   `)
        )
      });
    });

    test('fails with exit code 1 for a password the server refuses, never printing it', async () => {
      const { connection } = await freshDatabase();
      const password = 'not-the-password-7f3a';

      const outcome = await ping(['--db', 'main', '--env', 'local'], project(), {
        DATABASE_URL: addressOf({ ...connection, password })
      });

      expect({
        ...outcome,
        printed: `${outcome.stdout}${outcome.stderr}`.includes(password)
      }).toEqual({
        exitCode: 1,
        stdout: [
          'bfloo ping · 1 failed · 0 of 1 database reached',
          '',
          '  local',
          '  └─ ✗ main   the server refused the password for postgres, or has no role by that name',
          '              Next: check DATABASE_URL with bfloo env --env local',
          ''
        ].join('\n'),
        stderr: '',
        printed: false
      });
    });

    // A connection written in parts: the password's own variable is the one to check
    test('names the password variable of a connection in parts for a password the server refuses', async () => {
      const { connection } = await freshDatabase();
      const config = [
        'databases:',
        '  main: { schemas: [public] }',
        'environments:',
        '  local:',
        '    connections:',
        '      main:',
        `        host: ${connection.host}`,
        `        port: ${connection.port}`,
        `        name: ${connection.database}`,
        `        user: ${connection.user}`,
        '        password: { env: DB_PASSWORD }',
        '        tls: { mode: disable }',
        ''
      ].join('\n');

      const outcome = await ping(['--env', 'local'], project(config), {
        DB_PASSWORD: 'not-the-password-7f3a'
      });

      expect(outcome.stdout.split('\n').slice(3, 5)).toEqual([
        `  └─ ✗ main   the server refused the password for ${connection.user}, or has no role by that name`,
        '              Next: check DB_PASSWORD with bfloo env --env local'
      ]);
    });

    test('gives the report as one line of JSON with --json, what the config reached apart from what the server said', async () => {
      const { connection } = await freshDatabase();

      const outcome = await ping(['--json', '--env', 'local', '--db', 'main'], project(), {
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
                  server: {
                    version: expect.stringMatching(new RegExp(`^${connection.major}\\.\\d+$`)),
                    superuser: true
                  },
                  tls: { mode: 'disable', default: true, version: null, allowed_unverified: false }
                }
              ]
            }
          ]
        },
        stderr: ''
      });
    });
  },
  { versions: 'every' }
);

describePostgres(
  'bfloo ping, over TLS',
  () => {
    test("reaches a database verified in full against the project's own authority", async () => {
      const { connection } = await freshDatabase();
      const root = project();
      mkdirSync(join(root, 'certs'));
      writeFileSync(join(root, 'certs', 'ca.pem'), serverTls(connection).authority);

      const outcome = await ping(['--env', 'local', '--db', 'main'], root, {
        DATABASE_URL: addressOf(connection, '?sslmode=verify-full&sslrootcert=certs/ca.pem')
      });

      expect({ exitCode: outcome.exitCode, line: outcome.stdout.split('\n')[3] }).toEqual({
        exitCode: 0,
        line: expect.stringMatching(/ {3}TLS 1\.[23], server verified$/)
      });
    });
  },
  { tls: true, versions: 'every' }
);
