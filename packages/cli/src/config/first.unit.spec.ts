// `firstConfig`: a project's first config, which `writeConfig` writes and `readConfig` reads back
// the same, its `.env` files above its connection

import { describe, expect, test } from 'bun:test';

import { firstConfig } from './first.ts';
import { readConfig } from './read.ts';
import { writeConfig } from './write.ts';

// A connection by its whole address
const URL = { url: { env: 'DATABASE_URL' } };

// A connection by its parts, libpq's names
const PARTS = {
  host: { env: 'PGHOST' },
  port: { env: 'PGPORT' },
  name: { env: 'PGDATABASE' },
  user: { env: 'PGUSER' },
  password: { env: 'PGPASSWORD' }
};

describe('firstConfig', () => {
  test('names the schema file after the database, and lists the files above the connection', () => {
    const config = firstConfig({
      database: 'shop',
      environment: 'dev',
      connection: URL,
      files: ['.env.local', '.env']
    });

    expect(writeConfig(config).split('\n').slice(4)).toEqual([
      '# Each database: a name you choose, and its schema file, relative to bfloo/.',
      'databases:',
      '  shop: { file: shop.yaml }',
      '',
      '# Where the databases run: how each environment reaches them, by name.',
      'environments:',
      '  dev:',
      '    # .env files this environment reads variables from, before any the whole project reads.',
      '    # A variable set in the shell wins over them.',
      '    env_files:',
      '      - .env.local',
      '      - .env',
      '',
      '    # How to reach each database: its address, or its parts, each read from a variable or',
      '    # written here (a password only read).',
      '    connections:',
      '      shop:',
      '        url: { env: DATABASE_URL }',
      ''
    ]);
  });

  test.each([
    { kind: 'a whole address read from a file', connection: URL, files: ['.env'] },
    { kind: 'parts read from the shell alone', connection: PARTS, files: [] }
  ])('builds a config readConfig reads back the same, for $kind', ({ connection, files }) => {
    const config = firstConfig({ database: 'main', environment: 'local', connection, files });

    expect(readConfig(writeConfig(config))).toEqual({ config });
  });

  test('lists no .env files for variables from the shell alone', () => {
    expect(
      firstConfig({ database: 'main', environment: 'local', connection: URL, files: [] })
    ).toEqual({
      databases: { main: { file: 'main.yaml' } },
      environments: { local: { connections: { main: URL } } }
    });
  });
});
