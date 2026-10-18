import { describe, expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';
import type { PeerCertificate } from 'node:tls';

import { clientConfig, NO_PASSWORD } from './client-config.ts';
import type { Settings } from './settings.ts';

const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  password: 'the-password',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: []
};

// A certificate for db.internal, as a server presents it: its public part only, made for these
// tests with openssl, valid until 2126
const DB_INTERNAL: PeerCertificate = new X509Certificate(
  [
    '-----BEGIN CERTIFICATE-----',
    'MIIBmjCCAUGgAwIBAgIUWv/6XQl8hc0m4+4mlrS3bRVgM+wwCgYIKoZIzj0EAwIw',
    'FjEUMBIGA1UEAwwLZGIuaW50ZXJuYWwwIBcNMjYxMDE4MTYyNzM0WhgPMjEyNjA5',
    'MjQxNjI3MzRaMBYxFDASBgNVBAMMC2RiLmludGVybmFsMFkwEwYHKoZIzj0CAQYI',
    'KoZIzj0DAQcDQgAE1fX5W3A6fS2OMp140n/J28V20nWWY8fni8wM6pHqIuUKozxj',
    'hEGUHTPtw94xIXfk1qHESR/FkzwCiO1D96Cko6NrMGkwHQYDVR0OBBYEFAxjkezD',
    'syANnyJ/bhL2d94eG5iZMB8GA1UdIwQYMBaAFAxjkezDsyANnyJ/bhL2d94eG5iZ',
    'MA8GA1UdEwEB/wQFMAMBAf8wFgYDVR0RBA8wDYILZGIuaW50ZXJuYWwwCgYIKoZI',
    'zj0EAwIDRwAwRAIgK2LEW6WnFVvDUfWecYqGP9izJPWZVux7q1H+NKIbbuUCIHtk',
    'lzkfqXjt+nISdtHOfvEzq55+qBfroQdaR8cZIIyo',
    '-----END CERTIFICATE-----',
    ''
  ].join('\n')
).toLegacyObject();

// The settings with TLS as given
function withTls(tls: Settings['tls']): Settings {
  return { ...SETTINGS, tls };
}

// How the options' own name check judges a certificate presented for a host: no error is a pass
function identity(settings: Settings, host: string): Error | undefined | 'no check of its own' {
  const { ssl } = clientConfig(settings);
  return typeof ssl === 'object' && ssl.checkServerIdentity !== undefined
    ? ssl.checkServerIdentity(host, DB_INTERNAL)
    : 'no check of its own';
}

// What the options give when the server asks for the password, as pg asks
function askedForPassword(settings: Settings): Promise<string | undefined> {
  const { password } = clientConfig(settings);
  return typeof password === 'function' ? Promise.resolve(password()) : Promise.resolve(password);
}

describe('clientConfig', () => {
  test('opens a connection that names itself and never waits past ten seconds', () => {
    expect(clientConfig(SETTINGS)).toEqual({
      host: 'db.example.com',
      port: 5432,
      database: 'app',
      user: 'app',
      password: 'the-password',
      application_name: 'bfloo',
      connectionTimeoutMillis: 10_000,
      query_timeout: 10_000,
      enableChannelBinding: true,
      ssl: { rejectUnauthorized: true }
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

  test('turns TLS off for disable', () => {
    expect(clientConfig(withTls({ mode: 'disable', chosen: false })).ssl).toBe(false);
  });

  test('encrypts without checking the certificate for require', () => {
    expect(clientConfig(withTls({ mode: 'require', chosen: false })).ssl).toEqual({
      rejectUnauthorized: false
    });
  });

  test('checks the certificate against the authority given for verify-full', () => {
    const config = clientConfig(withTls({ mode: 'verify-full', chosen: false }), 'THE CERTIFICATE');

    expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: 'THE CERTIFICATE' });
  });

  // pg names the host to TLS for every host name, over any servername, so the name given is
  // checked by the options' own check
  test('checks the certificate for the server name given, whatever the host', () => {
    const settings = withTls({ mode: 'verify-full', chosen: false, serverName: 'db.internal' });

    expect(identity(settings, 'db.example.com')).toBe(undefined);
  });

  test('refuses a certificate for another name than the server name given', () => {
    const settings = withTls({ mode: 'verify-full', chosen: false, serverName: 'db.other' });

    expect(identity(settings, 'db.example.com')).toBeInstanceOf(Error);
  });

  test('passes a certificate for any name for verify-ca, its signer checked by TLS itself', () => {
    const settings = withTls({ mode: 'verify-ca', chosen: false });

    expect({
      ssl: clientConfig(settings).ssl,
      identity: identity(settings, 'db.example.com')
    }).toEqual({
      ssl: { rejectUnauthorized: true, checkServerIdentity: expect.any(Function) },
      identity: undefined
    });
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
