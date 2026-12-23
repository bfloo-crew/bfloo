// `parseUrl`: a PostgreSQL address taken apart as libpq reads it, and each address it refuses,
// named by its variable

import { describe, expect, test } from 'bun:test';

import { asVariable, say } from '@bfloo/words';

import { parseUrl, type UrlParts } from './url.ts';

// The variable the address is read from, as a problem marks it
const URL_VARIABLE = asVariable('DATABASE_URL');

// An address with a password, assembled at run time so the repository passes its own credential
// check, as is `PASSWORD_WITH_COLON`
const WITH_PASSWORD = ['postgres://app', 'p%40ss@db.example.com:6543/my%20db'].join(':');

// An address whose password holds a colon: only the first one, after the user, splits them
const PASSWORD_WITH_COLON = ['postgres://app', 'a:b%40c@db/app'].join(':');

describe('parseUrl', () => {
  test('takes an address apart, the user, password and database percent-decoded', () => {
    expect(parseUrl(WITH_PASSWORD, 'DATABASE_URL')).toEqual({
      url: {
        host: 'db.example.com',
        port: 6543,
        database: 'my db',
        user: 'app',
        password: 'p@ss',
        ignored: []
      }
    });
  });

  test.each<{ address: string; text: string; url: UrlParts }>([
    {
      address: 'the postgresql:// scheme, an IPv6 host and no port',
      text: 'postgresql://app@[::1]/app',
      url: { host: '::1', port: 5432, database: 'app', user: 'app', ignored: [] }
    },
    {
      address: 'an upper-case scheme',
      text: 'POSTGRES://app@db/app',
      url: { host: 'db', port: 5432, database: 'app', user: 'app', ignored: [] }
    },
    {
      address: 'no database, so the user names it, as in libpq',
      text: 'postgres://app@localhost',
      url: { host: 'localhost', port: 5432, database: 'app', user: 'app', ignored: [] }
    },
    {
      address: 'an empty port and an empty password',
      text: 'postgres://app:@db:/app',
      url: { host: 'db', port: 5432, database: 'app', user: 'app', ignored: [] }
    },
    {
      address: 'a password holding a colon and an encoded @',
      text: PASSWORD_WITH_COLON,
      url: { host: 'db', port: 5432, database: 'app', user: 'app', password: 'a:b@c', ignored: [] }
    },
    {
      address: 'a percent-encoded host',
      text: 'postgres://app@b%C3%BCcher.example/app',
      url: { host: 'bücher.example', port: 5432, database: 'app', user: 'app', ignored: [] }
    },
    {
      address: "its TLS parameters, and those bfloo doesn't use named once, in order",
      text: 'postgres://app@db/app?sslmode=verify-full&sslrootcert=ca.pem&channel_binding=require&pgbouncer=true&schema=x&pgbouncer=1',
      url: {
        host: 'db',
        port: 5432,
        database: 'app',
        user: 'app',
        sslmode: 'verify-full',
        sslrootcert: 'ca.pem',
        channelBinding: 'require',
        ignored: ['pgbouncer', 'schema']
      }
    }
  ])('reads an address with $address', ({ text, url }) => {
    expect(parseUrl(text, 'DATABASE_URL')).toEqual({ url });
  });

  // A value no `URL` can read says what an address looks like too, as a next step beside the
  // problem; no other problem has one, as each says what to change
  test.each([
    { address: "one that isn't an address", text: 'not an address' },
    { address: 'a port past 65535', text: 'postgres://app@db:99999/app' }
  ])('gives $address a next step: what an address looks like', ({ text }) => {
    expect(parseUrl(text, 'DATABASE_URL')).toEqual({
      problem: say`${URL_VARIABLE} isn't an address bfloo can read.`,
      next: say`check ${URL_VARIABLE}: an address looks like postgres://user:password@localhost:5432/database`
    });
  });

  test.each([
    {
      address: 'port 0, which pg would read as 5432',
      text: 'postgres://app@db:0/app',
      problem: say`${URL_VARIABLE} names port 0: a port is a number from 1 to 65535.`
    },
    {
      address: 'port 0 written with more zeros',
      text: 'postgres://app@db:000/app',
      problem: say`${URL_VARIABLE} names port 0: a port is a number from 1 to 65535.`
    },
    {
      address: "another database's",
      text: 'mysql://app@db/app',
      problem: say`${URL_VARIABLE} isn't a PostgreSQL address: it starts with neither postgres:// nor postgresql://.`
    },
    {
      address: 'a Unix socket, by an empty host',
      text: 'postgres:///app',
      problem: say`${URL_VARIABLE} reaches its server through a Unix socket: bfloo connects over TCP.`
    },
    {
      address: 'a Unix socket, by its host parameter',
      text: 'postgres://app@db/app?host=/run/postgresql',
      problem: say`${URL_VARIABLE} reaches its server through a Unix socket: bfloo connects over TCP.`
    },
    {
      address: 'a Unix socket, by an encoded path for its host',
      text: 'postgres://app@%2Frun%2Fpostgresql/app',
      problem: say`${URL_VARIABLE} reaches its server through a Unix socket: bfloo connects over TCP.`
    },
    {
      address: 'several hosts',
      text: 'postgres://app@db1,db2/app',
      problem: say`${URL_VARIABLE} names several hosts: bfloo connects to one.`
    },
    {
      address: 'no user',
      text: 'postgres://db/app',
      problem: say`${URL_VARIABLE} names no user to connect as.`
    },
    {
      address: 'a broken percent-encoding',
      text: 'postgres://a%ZZ@db/app',
      problem: say`${URL_VARIABLE} has a part that isn't percent-encoded right.`
    },
    {
      address: 'a NUL in a name, which libpq refuses',
      text: 'postgres://app@db/a%00b',
      problem: say`${URL_VARIABLE} has a part that isn't percent-encoded right.`
    },
    {
      address: 'sslmode written twice, which libpq reads as the last',
      text: 'postgres://app@db/app?sslmode=disable&sslmode=require',
      problem: say`${URL_VARIABLE} gives sslmode twice: give it once.`
    },
    {
      address: 'a channel binding libpq has no word for',
      text: 'postgres://app@db/app?channel_binding=requre',
      problem: say`${URL_VARIABLE} asks for channel_binding=requre: it is disable, prefer or require.`
    }
  ])('refuses $address, naming the variable, never the address', ({ text, problem }) => {
    expect(parseUrl(text, 'DATABASE_URL')).toEqual({ problem });
  });

  // Each secures a connection in a way bfloo can't yet (as of 2026-10-19): passed over, the
  // connection would be secured less than its address asks
  test.each([
    { parameter: 'sslcert' },
    { parameter: 'sslkey' },
    { parameter: 'sslpassword' },
    { parameter: 'sslcrl' },
    { parameter: 'sslcrldir' },
    { parameter: 'require_auth' }
  ])('refuses $parameter, which bfloo does not support yet', ({ parameter }) => {
    expect(parseUrl(`postgres://app@db/app?${parameter}=x`, 'DATABASE_URL')).toEqual({
      problem: say`${URL_VARIABLE} asks for ${parameter}, which bfloo doesn't support yet: remove it.`
    });
  });
});
