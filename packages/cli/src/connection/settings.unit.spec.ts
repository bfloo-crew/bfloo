// `connectionSettings`: a URL and parts made into the same settings, their TLS decided, and every
// problem naming its variable, never a value; `unsetVariables`, what keeps a connection from being
// set up; `sameDatabase`, whether two settings name one database; and `placeOf`, where a server is
// in a message

import { describe, expect, test } from 'bun:test';

import { asKey, asVariable, say } from '../lib/utils/words.ts';
import {
  connectionSettings,
  placeOf,
  sameDatabase,
  type Settings,
  unsetVariables
} from './settings.ts';

// The project's folder, which a relative file is found from
const ROOT = '/work/app';

// A connection written as a `url`, read from DATABASE_URL
const URL_CONNECTION = { url: { env: 'DATABASE_URL' } };

// The variable the address is read from, as a problem marks it
const URL_VARIABLE = asVariable('DATABASE_URL');

// The values of `DATABASE_URL`, `DB_PORT` and the rest, none empty
function values(entries: Record<string, string>): ReadonlyMap<string, string> {
  return new Map(Object.entries(entries));
}

// The settings of a connection by the address given, from DATABASE_URL
function fromUrl(address: string) {
  return connectionSettings(URL_CONNECTION, values({ DATABASE_URL: address }), ROOT);
}

// The settings of a URL connection to `host` with TLS as given, the rest as the address says
function urlSettings(host: string, tls: Settings['tls']): { settings: Settings } {
  return {
    settings: {
      url: 'DATABASE_URL',
      host,
      port: 5432,
      database: 'app',
      user: 'app',
      tls,
      channelBinding: 'prefer',
      ignored: []
    }
  };
}

describe('connectionSettings', () => {
  describe('from a url', () => {
    test('reaches the address the variable holds, with verify-full when it asks for no mode', () => {
      expect(fromUrl('postgres://app@db.example.com/app')).toEqual(
        urlSettings('db.example.com', { mode: 'verify-full', chosen: true })
      );
    });

    // The TLS rules have their own specs (`urlTls`, `defaultMode`); these show the settings take
    // them
    test('chooses no TLS for localhost, this machine', () => {
      expect(fromUrl('postgres://app@localhost/app')).toEqual(
        urlSettings('localhost', { mode: 'disable', chosen: true })
      );
    });

    test('checks against the authority sslrootcert names, found from the project', () => {
      expect(fromUrl('postgres://app@db/app?sslmode=verify-full&sslrootcert=certs/ca.pem')).toEqual(
        urlSettings('db', { mode: 'verify-full', chosen: false, caFile: '/work/app/certs/ca.pem' })
      );
    });

    test('passes on the TLS problem of the address', () => {
      expect(fromUrl('postgres://app@db/app?sslmode=prefer')).toEqual({
        problem: say`${URL_VARIABLE} asks for sslmode=prefer, which may connect without encryption and never checks the server: use sslmode=verify-full.`
      });
    });

    test.each([{ binding: 'disable' }, { binding: 'prefer' }, { binding: 'require' }] as const)(
      'keeps the channel binding $binding the address asks for',
      ({ binding }) => {
        expect(fromUrl(`postgres://app@db/app?channel_binding=${binding}`)).toEqual({
          settings: {
            ...urlSettings('db', { mode: 'verify-full', chosen: true }).settings,
            channelBinding: binding
          }
        });
      }
    );

    test("passes on the address's password, and its own problem", () => {
      const address = ['postgres://app', 'the-password@db/app'].join(':');

      expect({ good: fromUrl(address), bad: fromUrl('mysql://app@db/app') }).toEqual({
        good: {
          settings: {
            ...urlSettings('db', { mode: 'verify-full', chosen: true }).settings,
            password: 'the-password'
          }
        },
        bad: {
          problem: say`${URL_VARIABLE} isn't a PostgreSQL address: it starts with neither postgres:// nor postgresql://.`
        }
      });
    });
  });

  describe('from parts', () => {
    test('reaches the parts as written and as read, the port 5432 when left out', () => {
      const result = connectionSettings(
        {
          host: { env: 'DB_HOST' },
          name: 'app',
          user: { env: 'DB_USER' },
          password: { env: 'DB_PASSWORD' }
        },
        values({ DB_HOST: 'db.example.com', DB_USER: 'app', DB_PASSWORD: 'the-password' }),
        ROOT
      );

      expect(result).toEqual({
        settings: {
          host: 'db.example.com',
          port: 5432,
          database: 'app',
          user: 'app',
          password: 'the-password',
          tls: { mode: 'verify-full', chosen: true },
          channelBinding: 'prefer',
          ignored: []
        }
      });
    });

    test('reads the port and the TLS settings, the certificate authority from the project', () => {
      const result = connectionSettings(
        {
          host: 'localhost',
          port: { env: 'DB_PORT' },
          name: 'app',
          user: 'app',
          tls: {
            mode: 'verify-full',
            ca_file: 'certs/ca.pem',
            server_name: { env: 'DB_NAME_ON_CERT' }
          }
        },
        values({ DB_PORT: '6543', DB_NAME_ON_CERT: 'db.internal' }),
        ROOT
      );

      expect(result).toEqual({
        settings: {
          host: 'localhost',
          port: 6543,
          database: 'app',
          user: 'app',
          tls: {
            mode: 'verify-full',
            chosen: false,
            caFile: '/work/app/certs/ca.pem',
            serverName: 'db.internal'
          },
          channelBinding: 'prefer',
          ignored: []
        }
      });
    });

    test('takes a port written in the file as it is', () => {
      const result = connectionSettings(
        { host: 'db.example.com', port: 6543, name: 'app', user: 'app' },
        values({}),
        ROOT
      );

      expect(result).toEqual({
        settings: {
          host: 'db.example.com',
          port: 6543,
          database: 'app',
          user: 'app',
          tls: { mode: 'verify-full', chosen: true },
          channelBinding: 'prefer',
          ignored: []
        }
      });
    });

    test.each([
      {
        case: 'localhost with no mode',
        connection: { host: 'localhost', name: 'app', user: 'app' },
        tls: { mode: 'disable', chosen: true }
      },
      {
        case: 'another host with no mode',
        connection: { host: 'db', name: 'app', user: 'app' },
        tls: { mode: 'verify-full', chosen: true }
      },
      {
        case: 'localhost with require written',
        connection: { host: 'localhost', name: 'app', user: 'app', tls: { mode: 'require' } },
        tls: { mode: 'require', chosen: false }
      },
      {
        case: 'another host with verify-ca written',
        connection: { host: 'db', name: 'app', user: 'app', tls: { mode: 'verify-ca' } },
        tls: { mode: 'verify-ca', chosen: false }
      },
      {
        case: 'another host with disable written, and allowed',
        connection: {
          host: 'db',
          name: 'app',
          user: 'app',
          tls: { mode: 'disable' },
          allow_unverified_tls: true
        },
        tls: { mode: 'disable', chosen: false }
      }
    ] as const)('takes the TLS for $case', ({ connection, tls }) => {
      const result = connectionSettings(connection, values({}), ROOT);

      expect(result).toEqual({
        settings: {
          host: connection.host,
          port: 5432,
          database: 'app',
          user: 'app',
          tls,
          channelBinding: 'prefer',
          ignored: []
        }
      });
    });

    test('takes a certificate authority by its absolute path as it is', () => {
      const result = connectionSettings(
        {
          host: 'db',
          name: 'app',
          user: 'app',
          tls: { mode: 'verify-full', ca_file: '/etc/ssl/db.pem' }
        },
        values({}),
        ROOT
      );

      expect(result).toEqual({
        settings: {
          host: 'db',
          port: 5432,
          database: 'app',
          user: 'app',
          tls: { mode: 'verify-full', chosen: false, caFile: '/etc/ssl/db.pem' },
          channelBinding: 'prefer',
          ignored: []
        }
      });
    });

    test.each([{ port: '0' }, { port: '65536' }, { port: 'five' }, { port: '54.32' }])(
      'refuses a variable holding the port $port',
      ({ port }) => {
        const result = connectionSettings(
          { host: 'db', port: { env: 'DB_PORT' }, name: 'app', user: 'app' },
          values({ DB_PORT: port }),
          ROOT
        );

        expect(result).toEqual({
          problem: say`${asVariable('DB_PORT')} holds no port: a port is a number from 1 to 65535.`
        });
      }
    );

    test('refuses a host that is a Unix socket', () => {
      const result = connectionSettings(
        { host: '/run/postgresql', name: 'app', user: 'app' },
        values({}),
        ROOT
      );

      expect(result).toEqual({
        problem: ["The host '/run/postgresql' is a Unix socket: bfloo connects over TCP."]
      });
    });
  });

  test('says which variable is not set, of the connection it was asked to make', () => {
    const result = connectionSettings(
      { host: { env: 'DB_HOST' }, name: 'app', user: { env: 'DB_USER' } },
      values({ DB_HOST: 'db' }),
      ROOT
    );

    expect(result).toEqual({ problem: say`${asVariable('DB_USER')} isn't set.` });
  });

  // Nothing would check such a connection reaches the server it names; the config can allow it
  describe('unverified TLS to another machine', () => {
    test.each([
      {
        case: 'parts with require',
        connection: { host: 'db.example.com', name: 'app', user: 'app', tls: { mode: 'require' } },
        address: '',
        problem: say`${asKey('tls.mode')} is require: the connection is encrypted, but nothing checks it reaches your server. Set ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file with:`
      },
      {
        case: 'parts with disable, to a docker-compose name',
        connection: { host: 'db', name: 'app', user: 'app', tls: { mode: 'disable' } },
        address: '',
        problem: say`${asKey('tls.mode')} is disable: the connection isn't encrypted, and nothing checks it reaches your server. Set ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file with:`
      },
      {
        case: 'an address with sslmode=require',
        connection: URL_CONNECTION,
        address: 'postgres://app@db.example.com/app?sslmode=require',
        problem: say`${URL_VARIABLE} asks for sslmode=require: the connection is encrypted, but nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file with:`
      },
      {
        case: 'an address with sslmode=disable',
        connection: URL_CONNECTION,
        address: 'postgres://app@db.example.com/app?sslmode=disable',
        problem: say`${URL_VARIABLE} asks for sslmode=disable: the connection isn't encrypted, and nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file with:`
      }
    ] as const)(
      'refuses $case, with the key that allows it',
      ({ connection, address, problem }) => {
        const result = connectionSettings(connection, values({ DATABASE_URL: address }), ROOT);

        expect(result).toEqual({ problem, fix: ['allow_unverified_tls: true'], unverified: true });
      }
    );

    test('refuses parts with require and an authority, as parts write verify-ca to check one', () => {
      const result = connectionSettings(
        {
          host: 'db.example.com',
          name: 'app',
          user: 'app',
          tls: { mode: 'require', ca_file: 'ca.pem' }
        },
        values({}),
        ROOT
      );

      expect(result).toEqual({
        problem: say`${asKey('tls.mode')} is require: the connection is encrypted, but nothing checks it reaches your server. Set ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file with:`,
        fix: ['allow_unverified_tls: true'],
        unverified: true
      });
    });

    test.each([
      { address: 'postgres://app@db.example.com/app?sslmode=disable', mode: 'disable' },
      { address: 'postgres://app@db.example.com/app?sslmode=require', mode: 'require' }
    ] as const)('takes sslmode=$mode that the connection allows', ({ address, mode }) => {
      const result = connectionSettings(
        { ...URL_CONNECTION, allow_unverified_tls: true },
        values({ DATABASE_URL: address }),
        ROOT
      );

      expect(result).toEqual(urlSettings('db.example.com', { mode, chosen: false }));
    });

    test.each([
      { host: 'localhost', address: 'postgres://app@localhost/app?sslmode=require' },
      { host: '::1', address: 'postgres://app@[::1]/app?sslmode=disable' }
    ])('takes unverified TLS to $host, this machine, unasked', ({ host, address }) => {
      const result = connectionSettings(URL_CONNECTION, values({ DATABASE_URL: address }), ROOT);

      expect('settings' in result && result.settings.host).toBe(host);
    });

    test('takes parts with require that the connection allows', () => {
      const result = connectionSettings(
        {
          host: 'db.example.com',
          name: 'app',
          user: 'app',
          tls: { mode: 'require' },
          allow_unverified_tls: true
        },
        values({}),
        ROOT
      );

      expect('settings' in result && result.settings.tls).toEqual({
        mode: 'require',
        chosen: false
      });
    });

    test('takes sslmode=require with an authority, which checks the signer', () => {
      const result = connectionSettings(
        URL_CONNECTION,
        values({
          DATABASE_URL: 'postgres://app@db.example.com/app?sslmode=require&sslrootcert=ca.pem'
        }),
        ROOT
      );

      expect(result).toEqual(
        urlSettings('db.example.com', {
          mode: 'verify-ca',
          chosen: false,
          caFile: '/work/app/ca.pem'
        })
      );
    });
  });
});

describe('unsetVariables', () => {
  test('lists each variable with no value once, in the order first written', () => {
    const connection = {
      host: { env: 'DB_HOST' },
      name: { env: 'DB_HOST' },
      user: { env: 'DB_USER' },
      password: { env: 'DB_PASSWORD' }
    };

    expect(unsetVariables(connection, values({ DB_USER: 'app' }))).toEqual([
      'DB_HOST',
      'DB_PASSWORD'
    ]);
  });

  test('lists none when every variable has a value', () => {
    expect(
      unsetVariables({ url: { env: 'DATABASE_URL' } }, values({ DATABASE_URL: 'postgres://x/y' }))
    ).toEqual([]);
  });
});

describe('sameDatabase', () => {
  // A database on a host
  const here = { host: 'db.example.com', port: 5432, database: 'app' };

  test('is true for the same host, port and database, the host in any case', () => {
    expect(sameDatabase(here, { ...here, host: 'DB.example.com' })).toBe(true);
  });

  test.each([
    { name: 'host', other: { ...here, host: 'other.example.com' } },
    { name: 'port', other: { ...here, port: 5433 } },
    { name: 'database', other: { ...here, database: 'App' } }
  ])('is false when the $name differs', ({ other }) => {
    expect(sameDatabase(here, other)).toBe(false);
  });
});

describe('placeOf', () => {
  test.each([
    { host: 'db.example.com', place: 'db.example.com:5432' },
    { host: '127.0.0.1', place: '127.0.0.1:5432' },
    { host: '::1', place: '[::1]:5432' }
  ])('writes $host as $place', ({ host, place }) => {
    expect(placeOf({ host, port: 5432 })).toBe(place);
  });
});
