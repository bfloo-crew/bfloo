// `clientConfig`: the pg options a database is reached with, from its settings: the limits, the
// name, the refused password, the authority reaching the TLS options, and channel binding

import { describe, expect, test } from 'bun:test';

import { clientConfig } from './client-config.ts';
import { KEEP_ALIVE_DELAY_MILLIS, NO_PASSWORD } from './constants.ts';
import type { Settings } from './settings.ts';

// A connection to db.example.com with a password, its TLS chosen as verify-full
const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  password: 'the-password',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 3000, query: 5000 }
};

// What the options give when the server asks for the password, as pg asks
function askedForPassword(settings: Settings): Promise<string | undefined> {
  const { password } = clientConfig(settings);
  return typeof password === 'function' ? Promise.resolve(password()) : Promise.resolve(password);
}

describe('clientConfig', () => {
  test('opens a connection that names itself and never waits past the limits it is given', () => {
    expect(clientConfig(SETTINGS)).toEqual({
      host: 'db.example.com',
      port: 5432,
      database: 'app',
      user: 'app',
      password: 'the-password',
      application_name: 'bfloo',
      connectionTimeoutMillis: 3000,
      query_timeout: 5000,
      enableChannelBinding: true,
      ssl: { rejectUnauthorized: true }
    });
  });

  // A session that sits idle (the lock's) must not be dropped silently by a NAT or a balancer
  test('asks for keep-alive probes only when told to', () => {
    const plain = clientConfig(SETTINGS);
    const kept = clientConfig(SETTINGS, undefined, { keepAlive: true });

    expect(plain.keepAlive).toBeUndefined();
    expect({ on: kept.keepAlive, delay: kept.keepAliveInitialDelayMillis }).toEqual({
      on: true,
      delay: KEEP_ALIVE_DELAY_MILLIS
    });
  });

  // 0 is pg's own "no limit", so it is passed on as it is
  test('passes a limit of 0, which is none, on to pg', () => {
    const config = clientConfig({ ...SETTINGS, limits: { connect: 0, query: 0 } });

    expect({ connect: config.connectionTimeoutMillis, query: config.query_timeout }).toEqual({
      connect: 0,
      query: 0
    });
  });

  // pg would read ~/.pgpass for a password it isn't given
  test('answers a server that asks for a password it was not given with an error', async () => {
    const { password: _, ...without } = SETTINGS;

    const asked = askedForPassword(without);

    await expect(asked).rejects.toThrow(Error);
    await expect(asked).rejects.toThrow(
      new Error('The server asks for a password, and the connection has none.')
    );
    await expect(asked).rejects.toHaveProperty('code', NO_PASSWORD);
  });

  // The TLS options of each mode have their own specs (`sslOptions`); this shows the authority
  // reaches them
  test('checks the certificate against the authority given', () => {
    const config = clientConfig(SETTINGS, 'THE CERTIFICATE');

    expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: 'THE CERTIFICATE' });
  });

  test.each([
    { binding: 'prefer', enabled: true },
    { binding: 'require', enabled: true },
    { binding: 'disable', enabled: false }
  ] as const)(
    'binds SCRAM to TLS where offered for channel binding $binding: $enabled',
    ({ binding, enabled }) => {
      expect(clientConfig({ ...SETTINGS, channelBinding: binding }).enableChannelBinding).toBe(
        enabled
      );
    }
  );
});
