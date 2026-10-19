// `connectionSettings`: a URL and parts made into the same settings, their TLS decided, and every
// problem naming its variable, never a value

import { describe, expect, test } from 'bun:test';

import { connectionSettings, type Settings } from './settings.ts';

// The project's folder, which a relative file is found from
const ROOT = '/work/app';

// A connection written as a `url`, read from DATABASE_URL
const URL_CONNECTION = { url: { env: 'DATABASE_URL' } };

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
        problem:
          'DATABASE_URL asks for sslmode=prefer, which may connect without encryption and never ' +
          'checks the server: use sslmode=require, or verify-full to check it too.'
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
          problem:
            "DATABASE_URL isn't a PostgreSQL address: it starts with neither postgres:// nor postgresql://."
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
        case: 'another host with disable written',
        connection: { host: 'db', name: 'app', user: 'app', tls: { mode: 'disable' } },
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
          problem: 'DB_PORT holds no port: a port is a number from 1 to 65535.'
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
        problem: "The host '/run/postgresql' is a Unix socket: bfloo connects over TCP."
      });
    });
  });

  test('says which variable is not set, of the connection it was asked to make', () => {
    const result = connectionSettings(
      { host: { env: 'DB_HOST' }, name: 'app', user: { env: 'DB_USER' } },
      values({ DB_HOST: 'db' }),
      ROOT
    );

    expect(result).toEqual({ problem: "DB_USER isn't set." });
  });
});
