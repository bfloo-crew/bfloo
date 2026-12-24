// The TLS rules: the mode chosen for a host, an address's `sslmode` and `sslrootcert`, and the
// options each mode gives pg, its name check tried on a real certificate

import { describe, expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';
import type { PeerCertificate } from 'node:tls';

import { asVariable, say } from '@bfloo/words';

import { defaultMode, sslOptions, type TlsSettings, unverified, urlTls } from './tls.ts';

// The variable the address is read from, as a problem marks it
const URL_VARIABLE = asVariable('DATABASE_URL');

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

// An authority's path, found from a project at /work/app as the settings find it
const file = (path: string) => (path.startsWith('/') ? path : `/work/app/${path}`);

// An address's TLS at host `db`, from DATABASE_URL, as its `sslmode` and `sslrootcert` ask
function fromAddress(sslmode?: string, sslrootcert?: string) {
  return urlTls(sslmode, sslrootcert, 'DATABASE_URL', 'db', file);
}

// How the options' own name check judges a certificate presented for a host: no error is a pass
function identity(tls: TlsSettings, host: string): Error | undefined | 'no check of its own' {
  const ssl = sslOptions(tls, undefined);
  return typeof ssl === 'object' && ssl.checkServerIdentity !== undefined
    ? ssl.checkServerIdentity(host, DB_INTERNAL)
    : 'no check of its own';
}

describe('unverified', () => {
  test.each<{ tls: TlsSettings; host: string; unchecked: boolean }>([
    { tls: { mode: 'require', chosen: false }, host: 'db.example.com', unchecked: true },
    { tls: { mode: 'disable', chosen: false }, host: 'db', unchecked: true },
    { tls: { mode: 'disable', chosen: false }, host: '127.0.0.2', unchecked: true },
    { tls: { mode: 'verify-ca', chosen: false }, host: 'db.example.com', unchecked: true },
    {
      tls: { mode: 'verify-ca', chosen: false, caFile: '/work/ca.pem' },
      host: 'db.example.com',
      unchecked: false
    },
    { tls: { mode: 'verify-full', chosen: false }, host: 'db.example.com', unchecked: false },
    { tls: { mode: 'require', chosen: false }, host: 'localhost', unchecked: false },
    { tls: { mode: 'verify-ca', chosen: false }, host: 'localhost', unchecked: false },
    { tls: { mode: 'disable', chosen: false }, host: '::1', unchecked: false },
    { tls: { mode: 'disable', chosen: false }, host: 'LOCALHOST.', unchecked: false }
  ])('judges $tls to $host unchecked: $unchecked', ({ tls, host, unchecked }) => {
    expect(unverified(tls, host)).toBe(unchecked);
  });
});

describe('defaultMode', () => {
  test.each([
    { host: 'localhost' },
    { host: '127.0.0.1' },
    { host: '::1' },
    { host: 'LOCALHOST' },
    { host: 'localhost.' }
  ])('chooses no TLS for $host, this machine', ({ host }) => {
    expect(defaultMode(host)).toBe('disable');
  });

  // Each looks local and isn't: the default must not turn TLS off for one of them
  test.each([
    { host: '127.0.0.2' },
    { host: '0.0.0.0' },
    { host: 'localhost.example.com' },
    { host: '::ffff:7f00:1' },
    { host: 'db.example.com' }
  ])('chooses verify-full for $host', ({ host }) => {
    expect(defaultMode(host)).toBe('verify-full');
  });
});

describe('urlTls', () => {
  test('chooses the mode for the host when the address asks for none', () => {
    expect(fromAddress()).toEqual({ mode: 'verify-full', chosen: true });
  });

  test.each([
    { mode: 'disable' },
    { mode: 'require' },
    { mode: 'verify-ca' },
    { mode: 'verify-full' }
  ] as const)('keeps the sslmode $mode the address asks for', ({ mode }) => {
    expect(fromAddress(mode)).toEqual({ mode, chosen: false });
  });

  test.each([{ mode: 'allow' }, { mode: 'prefer' }])(
    'refuses sslmode=$mode, which may connect without encryption',
    ({ mode }) => {
      expect(fromAddress(mode)).toEqual({
        problem: say`${URL_VARIABLE} asks for sslmode=${mode}, which may connect without encryption and never checks the server: use sslmode=verify-full.`
      });
    }
  );

  test.each([{ mode: 'strict' }, { mode: '' }])('refuses the sslmode "$mode"', ({ mode }) => {
    expect(fromAddress(mode)).toEqual({
      problem: say`${URL_VARIABLE} asks for sslmode=${mode}: it is disable, require, verify-ca or verify-full.`
    });
  });

  test('checks against the authority sslrootcert names, found as the settings find it', () => {
    expect(fromAddress('verify-full', 'certs/ca.pem')).toEqual({
      mode: 'verify-full',
      chosen: false,
      caFile: '/work/app/certs/ca.pem'
    });
  });

  // libpq reads require as verify-ca once an authority is named
  test('checks the signer for sslmode=require when sslrootcert names an authority', () => {
    expect(fromAddress('require', '/etc/ssl/ca.pem')).toEqual({
      mode: 'verify-ca',
      chosen: false,
      caFile: '/etc/ssl/ca.pem'
    });
  });

  test('checks fully against the authorities Bun trusts for sslrootcert=system', () => {
    expect(fromAddress(undefined, 'system')).toEqual({ mode: 'verify-full', chosen: false });
  });

  test('refuses sslrootcert=system with a mode that checks less than verify-full', () => {
    expect(fromAddress('require', 'system')).toEqual({
      problem: say`${URL_VARIABLE} gives sslrootcert=system, which needs sslmode=verify-full, or none.`
    });
  });
});

describe('sslOptions', () => {
  test('turns TLS off for disable', () => {
    expect(sslOptions({ mode: 'disable', chosen: false }, undefined)).toBe(false);
  });

  test('encrypts without checking the certificate for require', () => {
    expect(sslOptions({ mode: 'require', chosen: false }, undefined)).toEqual({
      rejectUnauthorized: false
    });
  });

  test('checks the certificate against the authority given for verify-full', () => {
    expect(sslOptions({ mode: 'verify-full', chosen: false }, 'THE CERTIFICATE')).toEqual({
      rejectUnauthorized: true,
      ca: 'THE CERTIFICATE'
    });
  });

  // pg names the host to TLS for every host name, over any servername, so the name given is
  // checked by the options' own check
  test('checks the certificate for the server name given, whatever the host', () => {
    expect(
      identity({ mode: 'verify-full', chosen: false, serverName: 'db.internal' }, 'db.example.com')
    ).toBe(undefined);
  });

  test('refuses a certificate for another name than the server name given', () => {
    expect(
      identity({ mode: 'verify-full', chosen: false, serverName: 'db.other' }, 'db.example.com')
    ).toBeInstanceOf(Error);
  });

  test('passes a certificate for any name for verify-ca, its signer checked by TLS itself', () => {
    const tls: TlsSettings = { mode: 'verify-ca', chosen: false };

    expect({ ssl: sslOptions(tls, undefined), identity: identity(tls, 'db.example.com') }).toEqual({
      ssl: { rejectUnauthorized: true, checkServerIdentity: expect.any(Function) },
      identity: undefined
    });
  });
});
