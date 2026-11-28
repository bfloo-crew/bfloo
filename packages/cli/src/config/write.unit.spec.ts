// `writeConfig`: a config as the text of bfloo/config.yaml, which `readConfig` reads back as the
// same config, each part under its comment

import { describe, expect, test } from 'bun:test';

import { CONFIG_DOCS } from './constants.ts';
import { readConfig } from './read.ts';
import { writeConfig } from './write.ts';

// A project's first config, as `bfloo init` writes it when it finds DATABASE_URL in .env.local
const FOUND_URL = {
  databases: { main: { schemas: ['public'] } },
  environments: {
    local: { env_files: ['.env.local'], connections: { main: { url: { env: 'DATABASE_URL' } } } }
  }
};

// A config with every part: the project's .env files, two databases, and a connection by parts
const EVERY_PART = {
  env_files: ['.env'],
  databases: {
    main: { schemas: ['public', 'app'], version: 17 },
    analytics: { schemas: ['public'] }
  },
  environments: {
    local: {
      connections: {
        main: {
          host: { env: 'DB_HOST' },
          port: 5432,
          name: { env: 'DB_NAME' },
          user: 'app',
          password: { env: 'DB_PASSWORD' },
          tls: { mode: 'verify-full' as const, ca_file: 'certs/ca.pem' }
        },
        analytics: { url: { env: 'ANALYTICS_URL' }, allow_unverified_tls: true }
      }
    },
    production: {
      env_files: ['.env.production', 'secrets/my env'],
      connections: { main: { url: { env: 'DATABASE_URL' } } }
    }
  }
};

// One `connections` object, which two environments share in the config below
const CONNECTIONS = { main: { url: { env: 'DATABASE_URL' } } };

// Two environments holding the same object, which YAML would otherwise write as an alias
const SHARED_CONNECTIONS = {
  databases: { main: { schemas: ['public'] } },
  environments: { local: { connections: CONNECTIONS }, ci: { connections: CONNECTIONS } }
};

describe('writeConfig', () => {
  test('writes the config init writes, each part under its comment', () => {
    expect(writeConfig(FOUND_URL)).toBe(
      [
        "# bfloo's config: the project's databases, and where they run. It is committed with the code,",
        '# so it holds no secret: a password, or an address with one, is read from a variable.',
        `# Every option: ${CONFIG_DOCS}`,
        '',
        '# Each database, by a name you choose: each environment below says how to reach it.',
        'databases:',
        '  main:',
        '    # The schemas bfloo review and bfloo gate compare: list every schema your migrations make.',
        '    schemas:',
        '      - public',
        '',
        '# Where the databases run: how each environment reaches them, by name.',
        'environments:',
        '  local:',
        '    # .env files this environment reads variables from, before any the whole project reads.',
        '    # A variable set in the shell wins over them.',
        '    env_files:',
        '      - .env.local',
        '',
        '    # How to reach each database: its address, or its parts, each read from a variable or',
        '    # written here (a password only read).',
        '    connections:',
        '      main:',
        '        url: { env: DATABASE_URL }',
        ''
      ].join('\n')
    );
  });

  test.each([
    { kind: 'the config init writes', config: FOUND_URL },
    { kind: 'a config with every part', config: EVERY_PART },
    { kind: 'two environments sharing one connections object', config: SHARED_CONNECTIONS }
  ])('writes $kind so readConfig reads it back the same', ({ config }) => {
    expect(readConfig(writeConfig(config))).toEqual({ config });
  });

  test("comments the project's .env files, every database's schemas and every environment's keys", () => {
    const text = writeConfig(EVERY_PART);

    expect(
      text.match(
        /# The schemas bfloo review and bfloo gate compare: list every schema your migrations make\./g
      )
    ).toHaveLength(2);
    expect(text).toContain(
      '# .env files every environment reads variables from, relative to the folder that holds bfloo/.'
    );
    expect(text.match(/# How to reach each database/g)).toHaveLength(2);
    expect(text.match(/# \.env files this environment/g)).toHaveLength(1);
  });
});
