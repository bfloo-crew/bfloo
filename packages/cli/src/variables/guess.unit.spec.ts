// `guessConnections`: a project's connection guessed from its `.env` files and the shell, by the
// names a database's address goes by, likeliest first, names reaching one address folded into one
// guess, never keeping a value; and `fallbackFile` and `fallbackVariable`, for when none is found

import { describe, expect, test } from 'bun:test';

import { type EnvFile, parseEnvFile } from './env-files.ts';
import { fallbackFile, fallbackVariable, guessConnections } from './guess.ts';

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

// Another PostgreSQL address, reaching another server
const ELSEWHERE = 'postgres://app@elsewhere/app';

// Every part of an address in libpq's names, reaching another server than ADDRESS
const PG_PARTS = 'PGHOST=db\nPGPORT=5433\nPGDATABASE=app\nPGUSER=app\nPGPASSWORD=secret\n';

// The address in libpq's parts, as guessed with every part set
const PG_CONNECTION = {
  host: { env: 'PGHOST' },
  port: { env: 'PGPORT' },
  name: { env: 'PGDATABASE' },
  user: { env: 'PGUSER' },
  password: { env: 'PGPASSWORD' }
};

// A whole address read from a variable
const url = (name: string) => ({ url: { env: name } });

// What Vercel's and Neon's `.env.local` holds: one address, under every name
const ONE_ADDRESS_EVERY_NAME = [
  'DATABASE_URL=postgres://neon:pw@ep-x.example.com/shop?sslmode=require',
  'POSTGRES_URL=postgresql://neon:pw@EP-X.example.com:5432/shop',
  'PGHOST=ep-x.example.com',
  'PGDATABASE=shop',
  'PGUSER=neon',
  'PGPASSWORD=pw',
  ''
].join('\n');

describe('guessConnections', () => {
  test.each([
    { name: 'DATABASE_URL', text: `DATABASE_URL=${ADDRESS}\n` },
    { name: 'POSTGRES_URL', text: `POSTGRES_URL="${ADDRESS}?schema=public"\n` },
    { name: 'DATABASE_URL', text: 'DATABASE_URL=postgresql://localhost/app\n' }
  ])('guesses a whole address from $name', ({ name, text }) => {
    expect(guesses(read({ '.env': text }))).toEqual([
      { files: ['.env'], connection: url(name), alsoSet: [] }
    ]);
  });

  test.each([
    { kind: 'MySQL', value: 'mysql://app@localhost/app' },
    { kind: 'SQLite', value: 'file:./dev.db' },
    { kind: 'another variable, unexpanded', value: '${OTHER_URL}' },
    { kind: 'no address at all', value: 'localhost' }
  ])('passes over a whole address that is $kind, naming it, for the next guess', ({ value }) => {
    const files = read({ '.env': `DATABASE_URL=${value}\nPOSTGRES_URL=${ADDRESS}\n` });

    expect(guessConnections(files, {})).toEqual({
      guesses: [{ files: ['.env'], connection: url('POSTGRES_URL'), alsoSet: [] }],
      unreadable: [],
      passedOver: [{ name: 'DATABASE_URL', file: '.env' }]
    });
  });

  test('names an address passed over in the shell, without a file', () => {
    expect(guessConnections(new Map(), { DATABASE_URL: 'mysql://app@db/app' })).toEqual({
      guesses: [],
      unreadable: [],
      passedOver: [{ name: 'DATABASE_URL' }]
    });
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
        },
        alsoSet: []
      }
    ]);
  });

  test("guesses an address in parts from libpq's PG* names", () => {
    expect(guesses(read({ '.env': PG_PARTS }))).toEqual([
      { files: ['.env'], connection: PG_CONNECTION, alsoSet: [] }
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
        },
        alsoSet: []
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
    expect(guessConnections(read({ '.env': 'DATABASE_URL=\n' }), { POSTGRES_URL: '' })).toEqual({
      guesses: [],
      unreadable: [],
      passedOver: []
    });
  });

  test('counts a value an unquoted # cut short as set', () => {
    expect(guesses(read({ '.env': 'DATABASE_URL=postgres://app@localhost/app#2\n' }))).toEqual([
      { files: ['.env'], connection: url('DATABASE_URL'), alsoSet: [] }
    ]);
  });

  test('puts whole addresses before parts in a file, and files in the order given', () => {
    const files = read({
      '.env.local': `DATABASE_URL=${ADDRESS}\n`,
      '.env': `${PG_PARTS}POSTGRES_URL=${ELSEWHERE}\n`
    });

    expect(guesses(files)).toEqual([
      { files: ['.env.local'], connection: url('DATABASE_URL'), alsoSet: [] },
      { files: ['.env'], connection: url('POSTGRES_URL'), alsoSet: [] },
      { files: ['.env'], connection: PG_CONNECTION, alsoSet: [] }
    ]);
  });

  test('makes one guess of the same variables in several files, listing each', () => {
    const files = read({
      '.env.local': `DATABASE_URL=${ADDRESS}\n`,
      '.env.development': 'NODE_ENV=development\n',
      '.env': `DATABASE_URL=${ELSEWHERE}\n`
    });

    expect(guesses(files)).toEqual([
      { files: ['.env.local', '.env'], connection: url('DATABASE_URL'), alsoSet: [] }
    ]);
  });

  test('folds every name reaching one address into one guess, as Vercel and Neon set them', () => {
    expect(guesses(read({ '.env.local': ONE_ADDRESS_EVERY_NAME }))).toEqual([
      {
        files: ['.env.local'],
        connection: url('DATABASE_URL'),
        alsoSet: [
          { files: ['.env.local'], connection: url('POSTGRES_URL') },
          {
            files: ['.env.local'],
            connection: {
              host: { env: 'PGHOST' },
              name: { env: 'PGDATABASE' },
              user: { env: 'PGUSER' },
              password: { env: 'PGPASSWORD' }
            }
          }
        ]
      }
    ]);
  });

  test.each([
    { differs: 'the host', other: 'postgres://app@db.example.com/app' },
    { differs: 'the port', other: 'postgres://app@localhost:5433/app' },
    { differs: 'the database', other: 'postgres://app@localhost/app_test' },
    { differs: 'the role', other: 'postgres://admin@localhost/app' },
    { differs: 'the host its query names', other: 'postgres://app@localhost/app?host=/tmp' }
  ])('keeps two addresses apart when $differs differs', ({ other }) => {
    const files = read({ '.env': `DATABASE_URL=${ADDRESS}\nPOSTGRES_URL=${other}\n` });

    expect(guesses(files).map(({ connection }) => connection)).toEqual([
      url('DATABASE_URL'),
      url('POSTGRES_URL')
    ]);
  });

  test('reads a value the shell sets before the file, as bfloo would, to tell addresses apart', () => {
    const files = read({ '.env': `DATABASE_URL=${ADDRESS}\nPOSTGRES_URL=${ADDRESS}\n` });

    expect(guesses(files, { POSTGRES_URL: ELSEWHERE }).map(({ alsoSet }) => alsoSet)).toEqual([
      [],
      []
    ]);
  });

  test('guesses from the shell after every file, with no file listed', () => {
    const files = read({ '.env': `POSTGRES_URL=${ADDRESS}\n` });

    expect(guesses(files, { DATABASE_URL: ELSEWHERE })).toEqual([
      { files: ['.env'], connection: url('POSTGRES_URL'), alsoSet: [] },
      { files: [], connection: url('DATABASE_URL'), alsoSet: [] }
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

    expect(guesses(new Map(), shell)).toEqual([
      { files: [], connection: PG_CONNECTION, alsoSet: [] }
    ]);
  });

  test("leaves out the shell's guess when a file names the same variables", () => {
    const files = read({ '.env': `DATABASE_URL=${ADDRESS}\n` });

    expect(guesses(files, { DATABASE_URL: ELSEWHERE })).toEqual([
      { files: ['.env'], connection: url('DATABASE_URL'), alsoSet: [] }
    ]);
  });

  test('guesses nothing when no place sets an address', () => {
    expect(guesses(read({ '.env': 'NODE_ENV=development\n' }), { HOME: '/home/app' })).toEqual([]);
  });

  test('passes over a missing file, and names one that is there but unreadable', () => {
    const files = new Map<string, EnvFile>([
      ['.env.local', { found: 'unreadable', reason: 'permission denied', code: 'EACCES' }],
      ['.env', { found: 'missing' }]
    ]);

    expect(guessConnections(files, {})).toEqual({
      guesses: [],
      unreadable: [{ file: '.env.local', reason: 'permission denied', code: 'EACCES' }],
      passedOver: []
    });
  });

  test.each([
    { case: 'an unquoted # cut its password', value: 'postgres://app:pa#ss@localhost/app' },
    { case: 'its port is no number', value: 'postgres://app:pw@localhost:abc/app' }
  ])("still guesses a PostgreSQL address bfloo can't read whole, as $case", ({ value }) => {
    expect(guessConnections(read({ '.env': `DATABASE_URL=${value}\n` }), {})).toEqual({
      guesses: [{ files: ['.env'], connection: url('DATABASE_URL'), alsoSet: [] }],
      unreadable: [],
      passedOver: []
    });
  });

  test.each([
    { part: 'the role', value: 'postgres://us%er@localhost/app' },
    { part: 'the database', value: 'postgres://app@localhost/my%db' },
    { part: 'bytes that are no UTF-8', value: 'postgres://u%ff@localhost/app' }
  ])("guesses an address whose $part can't be decoded, never folding it", ({ value }) => {
    const files = read({ '.env': `DATABASE_URL=${value}\nPOSTGRES_URL=${value}\n` });

    expect(guesses(files).map(({ alsoSet }) => alsoSet)).toEqual([[], []]);
  });

  test("reads an address as bfloo's reader does, its query's dbname, user and port ignored", () => {
    const other = `${ADDRESS}?dbname=other&user=admin&port=6543`;
    const files = read({ '.env': `DATABASE_URL=${ADDRESS}\nPOSTGRES_URL=${other}\n` });

    expect(guesses(files)).toEqual([
      {
        files: ['.env'],
        connection: url('DATABASE_URL'),
        alsoSet: [{ files: ['.env'], connection: url('POSTGRES_URL') }]
      }
    ]);
  });

  test('takes the role as the database of an address that names none, as libpq does', () => {
    const files = read({
      '.env': 'DATABASE_URL=postgres://app@localhost/\nPOSTGRES_URL=postgres://app@localhost/app\n'
    });

    expect(guesses(files).map(({ alsoSet }) => alsoSet.length)).toEqual([1]);
  });
});

describe('fallbackFile', () => {
  test.each([
    { case: 'only .env there', files: read({ '.env': 'A=1\n' }), file: '.env' },
    { case: 'nothing there', files: new Map<string, EnvFile>(), file: '.env' },
    {
      case: '.env.local there',
      files: read({ '.env.local': 'A=1\n', '.env': 'B=2\n' }),
      file: '.env.local'
    }
  ])('lists $file with $case', ({ files, file }) => {
    expect(fallbackFile(files, false)).toEqual({ file });
  });

  test('lists .env.local when .env is a folder, saying so', () => {
    const files = new Map<string, EnvFile>([
      ['.env', { found: 'unreadable', reason: 'it is a folder', code: 'EISDIR' }]
    ]);

    expect(fallbackFile(files, false)).toEqual({ file: '.env.local', envPassedOver: 'folder' });
  });

  test('lists .env.local when git tracks .env, so no password lands in a committed file', () => {
    expect(fallbackFile(read({ '.env': 'A=1\n' }), true)).toEqual({
      file: '.env.local',
      envPassedOver: 'tracked'
    });
  });

  test('keeps .env.local when it is there, whatever .env is', () => {
    expect(fallbackFile(read({ '.env.local': 'A=1\n', '.env': 'B=2\n' }), true)).toEqual({
      file: '.env.local'
    });
  });

  test('keeps .env when it is there but unreadable for another reason', () => {
    const files = new Map<string, EnvFile>([
      ['.env', { found: 'unreadable', reason: 'permission denied', code: 'EACCES' }]
    ]);

    expect(fallbackFile(files, false)).toEqual({ file: '.env' });
  });
});

describe('fallbackVariable', () => {
  test.each([
    { case: 'nothing passed over', passedOver: [], name: 'DATABASE_URL' },
    {
      case: 'DATABASE_URL holding another database',
      passedOver: [{ name: 'DATABASE_URL', file: '.env' }],
      name: 'POSTGRES_URL'
    },
    {
      case: 'every name holding another database',
      passedOver: [{ name: 'DATABASE_URL' }, { name: 'POSTGRES_URL' }],
      name: 'BFLOO_DATABASE_URL'
    }
  ])('reads $name with $case', ({ passedOver, name }) => {
    expect(fallbackVariable(passedOver)).toBe(name);
  });
});
