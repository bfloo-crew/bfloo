// `strayValues`: a value of the person's own goes only to a host that is the person's too, whatever
// the mix of the config, the project's files, the person's files and the shell

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import type { FileOrigin } from '../project/file-origin.ts';
import { strayValues } from './destination.ts';
import type { Found } from './resolve.ts';

// Whose each file of these cases is
const ORIGINS: Readonly<Record<string, FileOrigin>> = {
  '.env': 'project',
  '.env.defaults': 'project',
  '.env.local': 'yours',
  '.env.nogit': 'unknown',
  '.env.nogit2': 'unknown'
};

// Where a value was found: the shell, or line 3 of a file
type From = 'shell' | keyof typeof ORIGINS;

// A connection whose host and password are read from variables found in these places
const READ = {
  host: { env: 'DB_HOST' },
  name: 'app',
  user: 'app',
  password: { env: 'DB_PASSWORD' }
};

// The same with its host written in the config
const WRITTEN = { ...READ, host: 'db.example.com' };

// Each variable found where the case says, a file's on its line 3
function foundIn(places: Readonly<Record<string, From>>): ReadonlyMap<string, Found> {
  return new Map(
    Object.entries(places).map(([name, from]) => [
      name,
      {
        value: name === 'DB_HOST' ? 'db.example.com' : 'a-value',
        source: from === 'shell' ? { from } : { from: 'file', file: from, line: 3, cut: false }
      }
    ])
  );
}

// What the rule says of a connection, as plain text; `sound` when it lets it connect
function said(
  connection: Parameters<typeof strayValues>[0],
  places: Readonly<Record<string, From>>,
  files: readonly string[] = ['.env.local', '.env']
) {
  const stray = strayValues(connection, foundIn(places), {
    originOf: (file) => ORIGINS[file] ?? 'unknown',
    files
  });
  return stray === undefined
    ? 'sound'
    : {
        problem: plain(stray.problem),
        fields: stray.fields.map(({ label, value }) => `${label}: ${plain(value)}`),
        next: plain(stray.next)
      };
}

describe('strayValues, connections that are sound', () => {
  test.each<[string, From, From]>([
    ['both in the shell', 'shell', 'shell'],
    ['the host in the shell, the password in any file', 'shell', '.env.nogit'],
    ["the host in a file of the person's, the password in the shell", '.env.local', 'shell'],
    ["the host in a file of the person's, the password in the project's", '.env.local', '.env'],
    ['both in one file git tracks', '.env', '.env'],
    ["both in one file git can't say of", '.env.nogit', '.env.nogit'],
    ["both in files of the project's", '.env', '.env.defaults'],
    ["the host in a file git can't say of, the password the project's", '.env.nogit', '.env']
  ])('%s', (_, host, password) => {
    expect(said(READ, { DB_HOST: host, DB_PASSWORD: password })).toBe('sound');
  });

  test("a host the config writes, and nothing but the project's values", () => {
    expect(said(WRITTEN, { DB_PASSWORD: '.env' })).toBe('sound');
    expect(said({ host: 'db.example.com', name: 'app', user: 'app' }, {})).toBe('sound');
  });

  test('a whole address, wherever it is', () => {
    expect(said({ url: { env: 'DATABASE_URL' } }, { DATABASE_URL: '.env' })).toBe('sound');
    expect(said({ url: { env: 'DATABASE_URL' } }, { DATABASE_URL: 'shell' })).toBe('sound');
  });
});

describe('strayValues, values that would go astray', () => {
  test("the shell's password and a host the config writes", () => {
    expect(said(WRITTEN, { DB_PASSWORD: 'shell' })).toEqual({
      problem: "DB_PASSWORD would go to a host that only the project's files name",
      fields: [
        'host: db.example.com, from bfloo/config.yaml',
        'password: DB_PASSWORD, from the shell'
      ],
      next: 'if that host is yours, set DB_HOST in the shell beside DB_PASSWORD, and write host in the config as { env: DB_HOST }'
    });
  });

  test("the person's file and a host the config writes, the host set in that file", () => {
    expect(said(WRITTEN, { DB_PASSWORD: '.env.local' })).toMatchObject({
      fields: [
        'host: db.example.com, from bfloo/config.yaml',
        'password: DB_PASSWORD, from .env.local:3'
      ],
      next: 'if that host is yours, set DB_HOST in .env.local beside DB_PASSWORD, and write host in the config as { env: DB_HOST }'
    });
  });

  test('a host in a file git tracks, named with the file', () => {
    expect(said(READ, { DB_HOST: '.env', DB_PASSWORD: 'shell' })).toEqual({
      problem: "DB_PASSWORD would go to a host that only the project's files name",
      fields: [
        'host: db.example.com, from DB_HOST in .env:3, which git tracks',
        'password: DB_PASSWORD, from the shell'
      ],
      next: 'if that host is yours, set DB_HOST in the shell beside DB_PASSWORD'
    });
  });

  test("a host in a file git can't say of", () => {
    expect(said(READ, { DB_HOST: '.env.nogit', DB_PASSWORD: '.env.nogit2' })).toMatchObject({
      problem: "DB_PASSWORD would go to a host that bfloo can't tell is yours",
      fields: [
        "host: db.example.com, from DB_HOST in .env.nogit:3, a file git can't say is yours",
        'password: DB_PASSWORD, from .env.nogit2:3'
      ]
    });
  });

  test('a user, a database name or a port as much as a password, each listed', () => {
    const connection = {
      host: 'db.example.com',
      port: { env: 'PROD_DB_PORT' },
      name: { env: 'PROD_DB_NAME' },
      user: { env: 'PROD_DB_USER' },
      password: { env: 'PROD_DB_PASSWORD' }
    };

    expect(
      said(connection, {
        PROD_DB_PORT: 'shell',
        PROD_DB_NAME: '.env',
        PROD_DB_USER: '.env.local',
        PROD_DB_PASSWORD: 'shell'
      })
    ).toEqual({
      problem:
        "PROD_DB_PORT, PROD_DB_USER and PROD_DB_PASSWORD would go to a host that only the project's files name",
      fields: [
        'host: db.example.com, from bfloo/config.yaml',
        'port: PROD_DB_PORT, from the shell',
        'user: PROD_DB_USER, from .env.local:3',
        'password: PROD_DB_PASSWORD, from the shell'
      ],
      next: 'if that host is yours, set PROD_DB_HOST in the shell beside PROD_DB_PORT, and write host in the config as { env: PROD_DB_HOST }'
    });
  });

  test('a variable read twice is named once in the sentence', () => {
    const connection = { ...WRITTEN, user: { env: 'TOKEN' }, password: { env: 'TOKEN' } };

    expect(said(connection, { TOKEN: 'shell' })).toMatchObject({
      problem: "TOKEN would go to a host that only the project's files name",
      next: 'if that host is yours, set DB_HOST in the shell beside TOKEN, and write host in the config as { env: DB_HOST }'
    });
  });
});

describe('strayValues, where the host is to be set', () => {
  test("in the password's file when it is looked in before the host's", () => {
    expect(
      said(READ, { DB_HOST: '.env', DB_PASSWORD: '.env.local' }, ['.env.local', '.env'])
    ).toMatchObject({
      next: 'if that host is yours, set DB_HOST in .env.local beside DB_PASSWORD'
    });
  });

  test("in the shell when the host's file is looked in first, as it would win", () => {
    expect(
      said(READ, { DB_HOST: '.env', DB_PASSWORD: '.env.local' }, ['.env', '.env.local'])
    ).toMatchObject({ next: 'if that host is yours, set DB_HOST in the shell beside DB_PASSWORD' });
  });
});
