// The replay's environment decisions, pure: what the commands are given (the environment they
// start from less its libpq variables, never the shell bfloo's own programs run with, the extras,
// the address last), which secrets are kept out of their output, and how
// they are blanked out

import { describe, expect, test } from 'bun:test';

import { settingsOf } from '@bfloo/database/test/postgres.fixtures';

import { blankOut, commandEnvironment, secretsOf } from './environment.ts';
import type { ReplayInput } from './types.ts';

// A replay's input with what a test changes: an address, no extras, an empty shell and environment
function inputWith(rest: Partial<ReplayInput> = {}): ReplayInput {
  return {
    repo: '/repo',
    base: 'main~1',
    head: 'main',
    schemas: ['public'],
    command: 'migrate',
    settings: settingsOf({
      host: 'localhost',
      port: 5432,
      user: 'u',
      password: 'secret-password',
      major: 16,
      database: 'd'
    }),
    url: 'postgresql://u:secret-password@localhost:5432/d',
    shell: {},
    environment: {},
    timeLimit: 1000,
    ...rest
  };
}

describe('commandEnvironment', () => {
  test('gives the address in DATABASE_URL, the variable it is given in unless another is named', () => {
    expect(commandEnvironment(inputWith({ url: 'postgresql://x' }))).toEqual({
      DATABASE_URL: 'postgresql://x'
    });
  });

  test('gives the address in the variable named, and in no other', () => {
    const environment = commandEnvironment(
      inputWith({ url: 'postgresql://x', urlVariable: 'APP_DB_URL' })
    );

    expect(environment).toEqual({ APP_DB_URL: 'postgresql://x' });
  });

  test.each(['PGHOST', 'PGPASSFILE', 'PGSSLMODE', 'PGDATABASE', 'PGPASSWORD'])(
    'leaves the libpq variable %s of the environment out',
    (name) => {
      const environment = commandEnvironment(
        inputWith({ environment: { [name]: 'x', KEPT: 'yes' } })
      );

      expect(environment).not.toHaveProperty(name);
      expect(environment).toHaveProperty('KEPT', 'yes');
    }
  );

  test.each(['PG', 'PG_X', 'pghost', 'XPGHOST', 'PATH', 'HOME'])(
    'keeps the variable %s of the environment, which libpq does not read',
    (name) => {
      const environment = commandEnvironment(inputWith({ environment: { [name]: 'x' } }));

      expect(environment).toHaveProperty(name, 'x');
    }
  );

  test('passes on a variable without a value as it is', () => {
    const environment = commandEnvironment(inputWith({ environment: { EMPTY: undefined } }));

    expect(environment).toHaveProperty('EMPTY', undefined);
  });

  test('gives none of the shell’s variables, which bfloo’s own programs run with', () => {
    const environment = commandEnvironment(
      inputWith({ shell: { DOCKER_HOST: 'tcp://x', SECRET: 'y' }, environment: { PATH: '/bin' } })
    );

    expect(environment).toEqual({
      PATH: '/bin',
      DATABASE_URL: 'postgresql://u:secret-password@localhost:5432/d'
    });
  });

  test('lets the extra variables override the environment’s', () => {
    const environment = commandEnvironment(
      inputWith({
        environment: { MODE: 'shell', OTHER: 'kept' },
        extraEnvironment: { MODE: 'extra' }
      })
    );

    expect(environment).toMatchObject({ MODE: 'extra', OTHER: 'kept' });
  });

  test('lets nothing override the address, an extra variable of its name included', () => {
    const environment = commandEnvironment(
      inputWith({
        url: 'postgresql://real',
        environment: { DATABASE_URL: 'from-shell' },
        extraEnvironment: { DATABASE_URL: 'evil' }
      })
    );

    expect(environment.DATABASE_URL).toBe('postgresql://real');
  });

  test('lets nothing override the address in the variable named, either', () => {
    const environment = commandEnvironment(
      inputWith({
        url: 'postgresql://real',
        urlVariable: 'APP_DB_URL',
        extraEnvironment: { APP_DB_URL: 'evil' }
      })
    );

    expect(environment.APP_DB_URL).toBe('postgresql://real');
  });
});

describe('secretsOf', () => {
  test('gives the address first and the password after it', () => {
    expect(secretsOf(inputWith())).toEqual([
      'postgresql://u:secret-password@localhost:5432/d',
      'secret-password'
    ]);
  });

  test('lists the password percent-encoded too, where it differs, as an address holds it', () => {
    const base = inputWith({ url: 'postgresql://x' });
    const settings = { ...base.settings, password: 'p@ss word' };

    expect(secretsOf({ ...base, settings })).toEqual([
      'postgresql://x',
      'p@ss word',
      'p%40ss%20word'
    ]);
  });

  test.each([
    // A short password is listed too: `blankOut` hides it only where it stands alone
    { password: 'abc', secrets: ['postgresql://x', 'abc'] },
    { password: 'p', secrets: ['postgresql://x', 'p'] },
    { password: 'abcd', secrets: ['postgresql://x', 'abcd'] },
    { password: '', secrets: ['postgresql://x'] },
    { password: undefined, secrets: ['postgresql://x'] }
  ])('gives $secrets for the password $password', ({ password, secrets }) => {
    const base = inputWith({ url: 'postgresql://x' });
    const settings = { ...base.settings, password };

    expect(secretsOf({ ...base, settings })).toEqual([...secrets]);
  });
});

describe('blankOut', () => {
  test.each([
    { text: 'no secret here', secrets: ['abcd'], blanked: 'no secret here' },
    { text: 'abcd and abcd', secrets: ['abcd'], blanked: '*** and ***' },
    { text: 'a://b:abcd@h then abcd', secrets: ['a://b:abcd@h', 'abcd'], blanked: '*** then ***' },
    { text: 'abcd', secrets: [], blanked: 'abcd' },
    { text: '', secrets: ['abcd'], blanked: '' },

    // The rule every secret is hidden by (`hideSecrets`): a short one only where it stands alone,
    // as a migrate command's output holds ordinary words, addresses and the secret in both
    { text: 'permission denied', secrets: ['p'], blanked: 'permission denied' },
    { text: 'permission denied for p', secrets: ['p'], blanked: 'permission denied for ***' },
    { text: 'p', secrets: ['p'], blanked: '***' },
    {
      text: 'p at the start, p at the end: p',
      secrets: ['p'],
      blanked: '*** at the start, *** at the end: ***'
    },
    { text: 'postgres://u:p@host/d', secrets: ['p'], blanked: 'postgres://u:***@host/d' },
    { text: 'a p1 and a 2p stay', secrets: ['p'], blanked: 'a p1 and a 2p stay' },
    { text: 'abs and absent', secrets: ['abs'], blanked: '*** and absent' },
    { text: 'xabcdx and abcd', secrets: ['abcd'], blanked: 'x***x and ***' },
    { text: 'x!a', secrets: ['!a'], blanked: 'x***' },
    { text: 'a!x', secrets: ['a!'], blanked: '***x' },
    { text: 'end . here', secrets: ['.'], blanked: 'end *** here' },
    { text: 'a.b', secrets: ['.'], blanked: 'a.b' },
    // The password of an address no one listed, whatever tool printed it
    {
      text: 'dialing postgres://app:s3cret@other.example.com:5432/app failed',
      secrets: ['abcd'],
      blanked: 'dialing postgres://app:***@other.example.com:5432/app failed'
    },
    {
      text: 'dialing postgres://app:s3cret@other.example.com:5432/app failed',
      secrets: [],
      blanked: 'dialing postgres://app:***@other.example.com:5432/app failed'
    },
    {
      text: 'connecting to postgresql://u:p@localhost/d: permission denied',
      secrets: ['postgresql://u:p@localhost/d', 'p'],
      blanked: 'connecting to ***: permission denied'
    }
  ])('gives "$blanked" for "$text"', ({ text, secrets, blanked }) => {
    expect(blankOut(text, secrets)).toBe(blanked);
  });
});

// The address of a database bfloo started, ending with the parameter that says no TLS, and the
// password in it
const STARTED = {
  password: 'ab12'.repeat(12),
  url: `postgresql://postgres:${'ab12'.repeat(12)}@127.0.0.1:49152/postgres?sslmode=disable`
};

describe('an address that ends with a query string', () => {
  const input = inputWith({
    url: STARTED.url,
    settings: settingsOf({
      host: '127.0.0.1',
      port: 49_152,
      user: 'postgres',
      password: STARTED.password,
      major: 16,
      database: 'postgres'
    })
  });

  test('is given to the command exactly as it is, in the variable', () => {
    expect(commandEnvironment(input)).toEqual({ DATABASE_URL: STARTED.url });
  });

  test.each([
    'postgresql://u:pw@127.0.0.1:5432/replay',
    'postgresql://u:pw@127.0.0.1:5432/replay?sslmode=disable',
    'postgresql://u:pw@127.0.0.1:5432/replay?application_name=x&sslmode=disable',
    'postgresql://u:pw@db.example.com:5432/replay?sslmode=verify-full&sslrootcert=ca.pem'
  ])('is given exactly as written when a person gave it: %s', (url) => {
    expect(commandEnvironment(inputWith({ url })).DATABASE_URL).toBe(url);
  });

  test('is one secret, with the password listed on its own', () => {
    expect(secretsOf(input)).toEqual([STARTED.url, STARTED.password]);
  });

  test('is blanked whole from output that prints it, query and all', () => {
    const output = `could not connect to ${STARTED.url}`;

    expect(blankOut(output, secretsOf(input))).toBe('could not connect to ***');
  });

  test('has its password hidden when a tool prints the address without the query', () => {
    const printed = `dial postgresql://postgres:${STARTED.password}@127.0.0.1:49152/postgres failed`;

    expect(blankOut(printed, secretsOf(input))).toBe(
      'dial postgresql://postgres:***@127.0.0.1:49152/postgres failed'
    );
    expect(blankOut(`password ${STARTED.password} rejected`, secretsOf(input))).toBe(
      'password *** rejected'
    );
  });
});
