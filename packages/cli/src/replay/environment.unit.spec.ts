// The replay's environment decisions, pure: what the commands are given (the shell less its libpq
// variables, the extras, the address last), which secrets are kept out of their output, and how
// they are blanked out

import { describe, expect, test } from 'bun:test';

import { settingsOf } from '@bfloo/database/test/postgres.fixtures';

import { blankOut, commandEnvironment, secretsOf } from './environment.ts';
import type { ReplayInput } from './types.ts';

// A replay's input with what a test changes: an address, no extras, an empty shell
function inputWith(rest: Partial<ReplayInput> = {}): ReplayInput {
  return {
    repo: '/repo',
    base: 'main~1',
    head: 'main',
    command: 'migrate',
    settings: settingsOf({
      host: 'localhost',
      port: 5432,
      user: 'u',
      password: 'secret-password',
      database: 'd'
    }),
    url: 'postgresql://u:secret-password@localhost:5432/d',
    shell: {},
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
    'leaves the libpq variable %s of the shell out',
    (name) => {
      const environment = commandEnvironment(inputWith({ shell: { [name]: 'x', KEPT: 'yes' } }));

      expect(environment).not.toHaveProperty(name);
      expect(environment).toHaveProperty('KEPT', 'yes');
    }
  );

  test.each(['PG', 'PG_X', 'pghost', 'XPGHOST', 'PATH', 'HOME'])(
    'keeps the variable %s of the shell, which libpq does not read',
    (name) => {
      const environment = commandEnvironment(inputWith({ shell: { [name]: 'x' } }));

      expect(environment).toHaveProperty(name, 'x');
    }
  );

  test('passes on a shell variable without a value as it is', () => {
    const environment = commandEnvironment(inputWith({ shell: { EMPTY: undefined } }));

    expect(environment).toHaveProperty('EMPTY', undefined);
  });

  test('lets the extra variables override the shell’s', () => {
    const environment = commandEnvironment(
      inputWith({ shell: { MODE: 'shell', OTHER: 'kept' }, extraEnvironment: { MODE: 'extra' } })
    );

    expect(environment).toMatchObject({ MODE: 'extra', OTHER: 'kept' });
  });

  test('lets nothing override the address, an extra variable of its name included', () => {
    const environment = commandEnvironment(
      inputWith({
        url: 'postgresql://real',
        shell: { DATABASE_URL: 'from-shell' },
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

  test.each([
    { password: 'abc', secrets: ['postgresql://x'] },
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
    { text: '', secrets: ['abcd'], blanked: '' }
  ])('gives "$blanked" for "$text"', ({ text, secrets, blanked }) => {
    expect(blankOut(text, secrets)).toBe(blanked);
  });
});
