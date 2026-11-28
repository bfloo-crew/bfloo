// `resolveEnvironment` and `envFilesOf`: where each variable comes from, the shell first, then
// the files in order, an empty value passed over

import { describe, expect, test } from 'bun:test';

import type { EnvFile } from './env-files.ts';
import { envFilesOf, resolveEnvironment } from './resolve.ts';

// A project whose `production` reads three variables, from its own file before the project's
const CONFIG = {
  env_files: ['.env'],
  databases: { main: { schemas: ['public'] } },
  environments: {
    production: {
      env_files: ['.env.production'],
      connections: {
        main: {
          host: { env: 'DB_HOST' },
          name: 'app',
          user: { env: 'DB_USER' },
          password: { env: 'DB_PASSWORD' }
        }
      }
    }
  }
};

// A project whose `local` reads one variable, `name`, with `.env` listed
function reading(name: string) {
  return {
    env_files: ['.env'],
    databases: { main: { schemas: ['public'] } },
    environments: { local: { connections: { main: { url: { env: name } } } } }
  };
}

// A read file setting the variables given, each on the line of its place in the list
function file(...settings: [string, string][]): EnvFile {
  return {
    found: 'file',
    values: new Map(
      settings.map(([name, value], index) => [name, { value, line: index + 1, cut: false }])
    )
  };
}

describe('resolveEnvironment', () => {
  test("takes each variable from the shell, the environment's file, then the project's", () => {
    const files = new Map([
      ['.env.production', file(['DB_USER', 'from-production'])],
      ['.env', file(['DB_USER', 'from-project'], ['DB_PASSWORD', 'from-project'])]
    ]);

    expect(resolveEnvironment(CONFIG, 'production', { DB_HOST: 'from-shell' }, files)).toEqual({
      variables: [
        { name: 'DB_HOST', found: { value: 'from-shell', source: { from: 'shell' } } },
        {
          name: 'DB_USER',
          found: {
            value: 'from-production',
            source: { from: 'file', file: '.env.production', line: 1, cut: false }
          }
        },
        {
          name: 'DB_PASSWORD',
          found: {
            value: 'from-project',
            source: { from: 'file', file: '.env', line: 2, cut: false }
          }
        }
      ],
      files: ['.env.production', '.env']
    });
  });

  test('names the file whose different value the shell hides', () => {
    const files = new Map([['.env', file(['DB_URL', 'from-file'])]]);

    const { variables } = resolveEnvironment(
      reading('DB_URL'),
      'local',
      { DB_URL: 'shell' },
      files
    );

    expect(variables).toEqual([
      {
        name: 'DB_URL',
        found: { value: 'shell', source: { from: 'shell', hides: { file: '.env', line: 1 } } }
      }
    ]);
  });

  test('names no file when the shell holds the same value', () => {
    const files = new Map([['.env', file(['DB_URL', 'same'])]]);

    const { variables } = resolveEnvironment(reading('DB_URL'), 'local', { DB_URL: 'same' }, files);

    expect(variables).toEqual([
      { name: 'DB_URL', found: { value: 'same', source: { from: 'shell' } } }
    ]);
  });

  test('finds a variable set nowhere not set', () => {
    const { variables } = resolveEnvironment(CONFIG, 'production', {}, new Map());

    expect(variables).toEqual([
      { name: 'DB_HOST', found: undefined },
      { name: 'DB_USER', found: undefined },
      { name: 'DB_PASSWORD', found: undefined }
    ]);
  });

  test('passes over an empty value in the shell for one in a file', () => {
    const files = new Map([['.env', file(['DB_URL', 'from-file'])]]);

    const { variables } = resolveEnvironment(reading('DB_URL'), 'local', { DB_URL: '' }, files);

    expect(variables).toEqual([
      {
        name: 'DB_URL',
        found: { value: 'from-file', source: { from: 'file', file: '.env', line: 1, cut: false } }
      }
    ]);
  });

  test('finds a variable set only to nothing not set, naming where it is empty', () => {
    const files = new Map([['.env', file(['DB_URL', ''])]]);

    const { variables } = resolveEnvironment(reading('DB_URL'), 'local', {}, files);

    expect(variables).toEqual([
      { name: 'DB_URL', found: undefined, empty: { from: 'file', file: '.env', line: 1 } }
    ]);
  });

  test('names the shell first where it and a file are both empty', () => {
    const files = new Map([['.env', file(['DB_URL', ''])]]);

    const { variables } = resolveEnvironment(reading('DB_URL'), 'local', { DB_URL: '' }, files);

    expect(variables).toEqual([{ name: 'DB_URL', found: undefined, empty: { from: 'shell' } }]);
  });

  // Every object answers to `constructor`, `toString` and `__proto__`: a shell or a file that
  // doesn't set one hasn't set it
  test.each([{ name: 'constructor' }, { name: 'toString' }, { name: '__proto__' }])(
    'finds $name not set when nothing sets it',
    ({ name }) => {
      const { variables } = resolveEnvironment(reading(name), 'local', {}, new Map());

      expect(variables).toEqual([{ name, found: undefined }]);
    }
  );

  test.each([
    { place: 'missing', read: { found: 'missing' } as const },
    {
      place: 'unreadable',
      read: { found: 'unreadable', reason: 'permission denied', code: 'EACCES' } as const
    }
  ])('looks past a file that is $place', ({ read }) => {
    const files = new Map<string, EnvFile>([
      ['.env.production', read],
      ['.env', file(['DB_HOST', 'from-project'])]
    ]);

    const { variables } = resolveEnvironment(CONFIG, 'production', {}, files);

    expect(variables[0]).toEqual({
      name: 'DB_HOST',
      found: {
        value: 'from-project',
        source: { from: 'file', file: '.env', line: 1, cut: false }
      }
    });
  });

  test('marks a value from a file an unquoted # cut short', () => {
    const files = new Map<string, EnvFile>([
      [
        '.env',
        { found: 'file', values: new Map([['DB_URL', { value: 'db', line: 3, cut: true }]]) }
      ]
    ]);

    const { variables } = resolveEnvironment(reading('DB_URL'), 'local', {}, files);

    expect(variables).toEqual([
      {
        name: 'DB_URL',
        found: { value: 'db', source: { from: 'file', file: '.env', line: 3, cut: true } }
      }
    ]);
  });

  test('reads each variable once, in the order the connections write them', () => {
    const config = {
      databases: { main: { schemas: ['public'] }, logs: { schemas: ['public'] } },
      environments: {
        local: {
          connections: {
            main: { url: { env: 'DATABASE_URL' } },
            logs: {
              host: { env: 'DB_HOST' },
              port: { env: 'DB_PORT' },
              name: 'logs',
              user: 'logs',
              tls: { mode: 'verify-full' as const, ca_file: { env: 'DB_CA' } }
            },
            again: { url: { env: 'DATABASE_URL' } }
          }
        }
      }
    };

    const { variables } = resolveEnvironment(config, 'local', {}, new Map());

    expect(variables).toEqual([
      { name: 'DATABASE_URL', found: undefined },
      { name: 'DB_HOST', found: undefined },
      { name: 'DB_PORT', found: undefined },
      { name: 'DB_CA', found: undefined }
    ]);
  });
});

describe('envFilesOf', () => {
  test("lists the environment's own files, then the project's", () => {
    expect(envFilesOf(CONFIG, 'production')).toEqual(['.env.production', '.env']);
  });

  test('lists a file named by both once, where the environment names it', () => {
    expect(envFilesOf({ ...CONFIG, env_files: ['.env.production', '.env'] }, 'production')).toEqual(
      ['.env.production', '.env']
    );
  });
});
