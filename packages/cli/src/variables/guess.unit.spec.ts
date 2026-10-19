// `guessConnections`: a project's connection guessed from its `.env` files and the shell, by the
// names a database's address goes by, likeliest first, never keeping a value

import { describe, expect, test } from 'bun:test';

import { type EnvFile, parseEnvFile } from './env-files.ts';
import { guessConnections } from './guess.ts';

// `.env` files read from their texts, by their paths as listed, in the order given
function read(texts: Readonly<Record<string, string>>): Map<string, EnvFile> {
  return new Map(
    Object.entries(texts).map(([file, text]) => [
      file,
      { found: 'file', values: parseEnvFile(text) } satisfies EnvFile
    ])
  );
}

// The guesses alone, from files and the shell
function guesses(
  files: ReadonlyMap<string, EnvFile>,
  shell: Readonly<Record<string, string>> = {}
) {
  return guessConnections(files, shell).guesses;
}

// A PostgreSQL address, as a file or the shell sets it
const ADDRESS = 'postgres://app@localhost/app';

// Every part of an address in libpq's names
const PG_PARTS = 'PGHOST=db\nPGPORT=5433\nPGDATABASE=app\nPGUSER=app\nPGPASSWORD=secret\n';

// The address in libpq's parts, as guessed with every part set
const PG_CONNECTION = {
  host: { env: 'PGHOST' },
  port: { env: 'PGPORT' },
  name: { env: 'PGDATABASE' },
  user: { env: 'PGUSER' },
  password: { env: 'PGPASSWORD' }
};

describe('guessConnections', () => {
  test.each([
    { name: 'DATABASE_URL', text: `DATABASE_URL=${ADDRESS}\n` },
    { name: 'POSTGRES_URL', text: `POSTGRES_URL="${ADDRESS}?schema=public"\n` },
    { name: 'DATABASE_URL', text: 'DATABASE_URL=postgresql://localhost/app\n' }
  ])('guesses a whole address from $name', ({ name, text }) => {
    expect(guesses(read({ '.env': text }))).toEqual([
      { files: ['.env'], connection: { url: { env: name } } }
    ]);
  });

  test.each([
    { kind: 'MySQL', value: 'mysql://app@localhost/app' },
    { kind: 'SQLite', value: 'file:./dev.db' },
    { kind: 'another variable, unexpanded', value: '${OTHER_URL}' },
    { kind: 'no address at all', value: 'localhost' }
  ])('passes over a whole address that is $kind, for the next guess', ({ value }) => {
    const files = read({ '.env': `DATABASE_URL=${value}\nPOSTGRES_URL=${ADDRESS}\n` });

    expect(guesses(files)).toEqual([
      { files: ['.env'], connection: { url: { env: 'POSTGRES_URL' } } }
    ]);
  });

  test('guesses an address in parts from the DB_* names, with its port and password', () => {
    const text = 'DB_HOST=localhost\nDB_PORT=5432\nDB_NAME=app\nDB_USER=app\nDB_PASSWORD=secret\n';

    expect(guesses(read({ '.env': text }))).toEqual([
      {
        files: ['.env'],
        connection: {
          host: { env: 'DB_HOST' },
          port: { env: 'DB_PORT' },
          name: { env: 'DB_NAME' },
          user: { env: 'DB_USER' },
          password: { env: 'DB_PASSWORD' }
        }
      }
    ]);
  });

  test("guesses an address in parts from libpq's PG* names", () => {
    expect(guesses(read({ '.env': PG_PARTS }))).toEqual([
      { files: ['.env'], connection: PG_CONNECTION }
    ]);
  });

  test('leaves out a port and a password that are not set', () => {
    expect(guesses(read({ '.env': 'PGHOST=db\nPGDATABASE=app\nPGUSER=app\n' }))).toEqual([
      {
        files: ['.env'],
        connection: {
          host: { env: 'PGHOST' },
          name: { env: 'PGDATABASE' },
          user: { env: 'PGUSER' }
        }
      }
    ]);
  });

  test.each([
    { missing: 'the host', text: 'DB_NAME=app\nDB_USER=app\n' },
    { missing: 'the name', text: 'DB_HOST=localhost\nDB_USER=app\n' },
    { missing: 'the user', text: 'DB_HOST=localhost\nDB_NAME=app\n' }
  ])('guesses no parts when $missing is not set', ({ text }) => {
    expect(guesses(read({ '.env': text }))).toEqual([]);
  });

  test('guesses no parts set half in one file and half in another', () => {
    const files = read({
      '.env.local': 'DB_HOST=localhost\nDB_NAME=app\n',
      '.env': 'DB_USER=app\n'
    });

    expect(guesses(files)).toEqual([]);
  });

  test('counts a variable set only to nothing as not set, in a file or the shell', () => {
    expect(guesses(read({ '.env': 'DATABASE_URL=\n' }), { POSTGRES_URL: '' })).toEqual([]);
  });

  test('counts a value an unquoted # cut short as set', () => {
    expect(guesses(read({ '.env': 'DATABASE_URL=postgres://app@localhost/app#2\n' }))).toEqual([
      { files: ['.env'], connection: { url: { env: 'DATABASE_URL' } } }
    ]);
  });

  test('puts whole addresses before parts in a file, and files in the order given', () => {
    const files = read({
      '.env.local': `DATABASE_URL=${ADDRESS}\n`,
      '.env': `${PG_PARTS}POSTGRES_URL=${ADDRESS}\n`
    });

    expect(guesses(files)).toEqual([
      { files: ['.env.local'], connection: { url: { env: 'DATABASE_URL' } } },
      { files: ['.env'], connection: { url: { env: 'POSTGRES_URL' } } },
      { files: ['.env'], connection: PG_CONNECTION }
    ]);
  });

  test('makes one guess of the same variables in several files, listing each', () => {
    const files = read({
      '.env.local': `DATABASE_URL=${ADDRESS}\n`,
      '.env.development': 'NODE_ENV=development\n',
      '.env': 'DATABASE_URL=postgres://app@elsewhere/app\n'
    });

    expect(guesses(files)).toEqual([
      { files: ['.env.local', '.env'], connection: { url: { env: 'DATABASE_URL' } } }
    ]);
  });

  test('guesses from the shell after every file, with no file listed', () => {
    const files = read({ '.env': `POSTGRES_URL=${ADDRESS}\n` });

    expect(guesses(files, { DATABASE_URL: ADDRESS })).toEqual([
      { files: ['.env'], connection: { url: { env: 'POSTGRES_URL' } } },
      { files: [], connection: { url: { env: 'DATABASE_URL' } } }
    ]);
  });

  test("guesses an address in parts from the shell's PG* names", () => {
    const shell = {
      PGHOST: 'db',
      PGPORT: '5433',
      PGDATABASE: 'app',
      PGUSER: 'app',
      PGPASSWORD: 'x'
    };

    expect(guesses(new Map(), shell)).toEqual([{ files: [], connection: PG_CONNECTION }]);
  });

  test("leaves out the shell's guess when a file names the same variables", () => {
    const files = read({ '.env': `DATABASE_URL=${ADDRESS}\n` });

    expect(guesses(files, { DATABASE_URL: 'postgres://app@elsewhere/app' })).toEqual([
      { files: ['.env'], connection: { url: { env: 'DATABASE_URL' } } }
    ]);
  });

  test('guesses nothing when no place sets an address', () => {
    expect(guesses(read({ '.env': 'NODE_ENV=development\n' }), { HOME: '/home/app' })).toEqual([]);
  });

  test('passes over a missing file, and names one that is there but unreadable', () => {
    const files = new Map<string, EnvFile>([
      ['.env.local', { found: 'unreadable', reason: 'permission denied' }],
      ['.env', { found: 'missing' }]
    ]);

    expect(guessConnections(files, {})).toEqual({
      guesses: [],
      unreadable: [{ file: '.env.local', reason: 'permission denied' }]
    });
  });
});
