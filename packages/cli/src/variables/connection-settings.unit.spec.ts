// `connectionSettings`: a URL and parts made into the same settings, their TLS decided, and every
// problem naming its variable, never a value; and `unsetVariables`, what keeps a connection from
// being set up

import { describe, expect, test } from 'bun:test';

import { NO_PASSWORD } from '@bfloo/database/connection/constants';
import { explain } from '@bfloo/database/connection/explain';
import { openConnection } from '@bfloo/database/connection/open';
import type { Names, Settings } from '@bfloo/database/connection/settings';
import { asKey, asName, asPath, asVariable, say } from '@bfloo/words';

import {
  type ConnectionProject,
  connectionSettings,
  passwordVariable,
  unsetVariables
} from './connection-settings.ts';
import type { Found } from './resolve.ts';

// The project: its folder, which a relative file is found from, and its one `.env` file, which git
// tracks
const PROJECT: ConnectionProject = {
  root: '/work/app',
  files: ['.env'],
  originOf: () => 'project'
};

// A connection written as a `url`, read from DATABASE_URL
const URL_CONNECTION = { url: { env: 'DATABASE_URL' } };

// The variable the address is read from, as a problem marks it
const URL_VARIABLE = asVariable('DATABASE_URL');

// The time limits every connection of the CLI gets: ten seconds to connect, ten for each query
const LIMITS = { connect: 10_000, query: 10_000 };

// The words of the config's keys that every connection of the CLI carries for its messages
const NAMES: Names = {
  tlsMode: [asKey('tls.mode')],
  caFile: [asKey('tls.ca_file')],
  serverName: [asKey('tls.server_name')],
  allowUnverified: [asKey('allow_unverified_tls'), ': true'],
  password: ['password: { env: … }']
};

// The values of `DATABASE_URL`, `DB_PORT` and the rest, none empty, each found in the shell
function values(entries: Record<string, string>): ReadonlyMap<string, Found> {
  return new Map(
    Object.entries(entries).map(([name, value]) => [name, { value, source: { from: 'shell' } }])
  );
}

// The settings of a connection by the address given, from DATABASE_URL
function fromUrl(address: string) {
  return connectionSettings(URL_CONNECTION, values({ DATABASE_URL: address }), PROJECT);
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
      ignored: [],
      limits: LIMITS,
      names: NAMES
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
        PROJECT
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
          ignored: [],
          limits: LIMITS,
          names: NAMES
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
        PROJECT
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
          ignored: [],
          limits: LIMITS,
          names: NAMES
        }
      });
    });

    test('takes a port written in the file as it is', () => {
      const result = connectionSettings(
        { host: 'db.example.com', port: 6543, name: 'app', user: 'app' },
        values({}),
        PROJECT
      );

      expect(result).toEqual({
        settings: {
          host: 'db.example.com',
          port: 6543,
          database: 'app',
          user: 'app',
          tls: { mode: 'verify-full', chosen: true },
          channelBinding: 'prefer',
          ignored: [],
          limits: LIMITS,
          names: NAMES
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
        case: 'another host with verify-ca written, and its authority',
        connection: {
          host: 'db',
          name: 'app',
          user: 'app',
          tls: { mode: 'verify-ca', ca_file: '/etc/ca.pem' }
        },
        tls: { mode: 'verify-ca', chosen: false, caFile: '/etc/ca.pem' }
      },
      {
        case: 'this machine with verify-ca written, and no authority',
        connection: { host: 'localhost', name: 'app', user: 'app', tls: { mode: 'verify-ca' } },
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
      const result = connectionSettings(connection, values({}), PROJECT);

      expect(result).toEqual({
        settings: {
          host: connection.host,
          port: 5432,
          database: 'app',
          user: 'app',
          tls,
          channelBinding: 'prefer',
          ignored: [],
          limits: LIMITS,
          names: NAMES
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
        PROJECT
      );

      expect(result).toEqual({
        settings: {
          host: 'db',
          port: 5432,
          database: 'app',
          user: 'app',
          tls: { mode: 'verify-full', chosen: false, caFile: '/etc/ssl/db.pem' },
          channelBinding: 'prefer',
          ignored: [],
          limits: LIMITS,
          names: NAMES
        }
      });
    });

    test.each([{ port: '0' }, { port: '65536' }, { port: 'five' }, { port: '54.32' }])(
      'refuses a variable holding the port $port',
      ({ port }) => {
        const result = connectionSettings(
          { host: 'db', port: { env: 'DB_PORT' }, name: 'app', user: 'app' },
          values({ DB_PORT: port }),
          PROJECT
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
        PROJECT
      );

      expect(result).toEqual({
        problem: say`The host ${asName('/run/postgresql')} is a Unix socket: bfloo connects over TCP.`
      });
    });
  });

  test('says which variable is not set, of the connection it was asked to make', () => {
    const result = connectionSettings(
      { host: { env: 'DB_HOST' }, name: 'app', user: { env: 'DB_USER' } },
      values({ DB_HOST: 'db' }),
      PROJECT
    );

    expect(result).toEqual({ problem: say`${asVariable('DB_USER')} isn't set.` });
  });

  // The mix of places a value and its host may come from is `strayValues`' own spec's
  describe("a value of the person's own", () => {
    test('is refused to a host the config writes, with where both come from', () => {
      const result = connectionSettings(
        { host: 'db.example.com', name: 'app', user: 'app', password: { env: 'DB_PASSWORD' } },
        values({ DB_PASSWORD: 'the-password' }),
        PROJECT
      );

      expect(result).toMatchObject({
        problem: say`${asVariable('DB_PASSWORD')} would go to a host that only the project's files name`,
        fields: [{ label: 'host' }, { label: 'password' }]
      });
      expect(JSON.stringify(result)).not.toContain('the-password');
    });

    test('is refused before the TLS of the connection is judged', () => {
      const result = connectionSettings(
        {
          host: 'db.example.com',
          name: 'app',
          user: { env: 'DB_USER' },
          tls: { mode: 'disable' }
        },
        values({ DB_USER: 'app' }),
        PROJECT
      );

      expect(result).not.toHaveProperty('unverified');
      expect(result).toHaveProperty('fields');
    });

    test.each([{ host: 'localhost' }, { host: 'LOCALHOST.' }, { host: '127.0.0.1' }])(
      'goes to $host, this machine, whoever names it',
      ({ host }) => {
        const result = connectionSettings(
          { host, name: 'app', user: 'app', password: { env: 'DB_PASSWORD' } },
          values({ DB_PASSWORD: 'the-password' }),
          PROJECT
        );

        expect('settings' in result && result.settings.password).toBe('the-password');
      }
    );
  });

  // Nothing would check such a connection reaches the server it names; the config can allow it
  describe('unverified TLS to another machine', () => {
    test.each([
      {
        case: 'parts with require',
        connection: { host: 'db.example.com', name: 'app', user: 'app', tls: { mode: 'require' } },
        address: '',
        problem: say`${asKey('tls.mode')} is require: the connection is encrypted, but nothing checks it reaches your server. Set ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file`
      },
      {
        case: 'parts with disable, to a docker-compose name',
        connection: { host: 'db', name: 'app', user: 'app', tls: { mode: 'disable' } },
        address: '',
        problem: say`${asKey('tls.mode')} is disable: the connection isn't encrypted, and nothing checks it reaches your server. Set ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file`
      },
      {
        case: 'an address with sslmode=require',
        connection: URL_CONNECTION,
        address: 'postgres://app@db.example.com/app?sslmode=require',
        problem: say`${URL_VARIABLE} asks for sslmode=require: the connection is encrypted, but nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file`
      },
      {
        case: 'an address with sslmode=disable',
        connection: URL_CONNECTION,
        address: 'postgres://app@db.example.com/app?sslmode=disable',
        problem: say`${URL_VARIABLE} asks for sslmode=disable: the connection isn't encrypted, and nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file`
      },
      {
        case: 'parts with verify-ca and no authority',
        connection: {
          host: 'db.example.com',
          name: 'app',
          user: 'app',
          tls: { mode: 'verify-ca' }
        },
        address: '',
        problem: say`${asKey('tls.mode')} is verify-ca: without the authority's file, any certificate a public authority signed is taken, so nothing checks it reaches your server. Set ${asKey('tls.ca_file')} to the authority's file, or ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file`
      },
      {
        case: 'an address with sslmode=verify-ca and no sslrootcert',
        connection: URL_CONNECTION,
        address: 'postgres://app@db.example.com/app?sslmode=verify-ca',
        problem: say`${URL_VARIABLE} asks for sslmode=verify-ca: without the authority's file, any certificate a public authority signed is taken, so nothing checks it reaches your server. Give sslrootcert the authority's file, or use sslmode=verify-full, or allow it for this connection in the configuration file`
      }
    ] as const)(
      'refuses $case, with the key that allows it',
      ({ connection, address, problem }) => {
        const result = connectionSettings(connection, values({ DATABASE_URL: address }), PROJECT);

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
        PROJECT
      );

      expect(result).toEqual({
        problem: say`${asKey('tls.mode')} is require: the connection is encrypted, but nothing checks it reaches your server. Set ${asKey('tls.mode')} to verify-full, or allow it for this connection in the configuration file`,
        fix: ['allow_unverified_tls: true'],
        unverified: true
      });
    });

    test.each([
      { address: 'postgres://app@db.example.com/app?sslmode=disable', mode: 'disable' },
      { address: 'postgres://app@db.example.com/app?sslmode=require', mode: 'require' },
      { address: 'postgres://app@db.example.com/app?sslmode=verify-ca', mode: 'verify-ca' }
    ] as const)('takes sslmode=$mode that the connection allows', ({ address, mode }) => {
      const result = connectionSettings(
        { ...URL_CONNECTION, allow_unverified_tls: true },
        values({ DATABASE_URL: address }),
        PROJECT
      );

      expect(result).toEqual(urlSettings('db.example.com', { mode, chosen: false }));
    });

    test.each([
      { host: 'localhost', address: 'postgres://app@localhost/app?sslmode=require' },
      { host: '::1', address: 'postgres://app@[::1]/app?sslmode=disable' }
    ])('takes unverified TLS to $host, this machine, unasked', ({ host, address }) => {
      const result = connectionSettings(URL_CONNECTION, values({ DATABASE_URL: address }), PROJECT);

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
        PROJECT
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
        PROJECT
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

// What `@bfloo/database` says of the settings `connectionSettings` made, end to end: each
// message names the config's key as the CLI always has
describe('the messages of the settings it makes', () => {
  // A connection in parts to db.example.com, with the extra keys given, read with these values
  const settingsOf = (extra: Record<string, unknown>, given: Record<string, string> = {}) => {
    const result = connectionSettings(
      { host: 'db.example.com', name: 'app', user: 'app', ...extra },
      values(given),
      PROJECT
    );
    if (!('settings' in result)) {
      throw new Error('The connection was refused.');
    }
    return result.settings;
  };

  // An error as Node, TLS or pg throws it: a message, and a code
  const failure = (code: string, message = 'what the library said') =>
    Object.assign(new Error(message), { code });

  test('name tls.ca_file, tls.server_name, tls.mode, allow_unverified_tls and the password', async () => {
    const unverifiedOff = settingsOf({ tls: { mode: 'disable' }, allow_unverified_tls: true });

    const messages = {
      password: explain(failure(NO_PASSWORD), settingsOf({})),
      caFile: explain(failure('SELF_SIGNED_CERT_IN_CHAIN'), settingsOf({})),
      serverName: explain(failure('ERR_TLS_CERT_ALTNAME_INVALID'), settingsOf({})),
      noTls: explain(new Error('The server does not support SSL connections'), unverifiedOff),
      onlyTls: explain(failure('28000', 'no encryption'), unverifiedOff),
      missingAuthority: await openConnection(settingsOf({ tls: { ca_file: 'certs/none.pem' } }))
    };

    // What to do, the words after a failure's phrase; the phrases are `explain`'s own spec's
    expect({
      password: messages.password.next,
      caFile: messages.caFile.next,
      serverName: messages.serverName.next,
      noTls: messages.noTls.next,
      onlyTls: messages.onlyTls.next,
      missingAuthority: messages.missingAuthority
    }).toEqual({
      password: ['add password: { env: … }'],
      caFile: say`set ${asKey('tls.ca_file')} to the certificate of the authority that signed it`,
      serverName: say`set ${asKey('tls.server_name')} to the name it is for`,
      noTls: say`turn TLS on at the server, or, if the network between is yours, set ${asKey('tls.mode')} to disable and allow it with ${asKey('allow_unverified_tls')}: true`,
      onlyTls: say`set ${asKey('tls.mode')} to verify-full`,
      missingAuthority: {
        problem: {
          what: say`${asKey('tls.ca_file')} names ${asPath('/work/app/certs/none.pem')}, which doesn't exist`
        }
      }
    });
  });
});

describe('passwordVariable', () => {
  test.each([
    {
      connection: 'an address',
      written: { url: { env: 'PROD_URL' } },
      variable: 'PROD_URL'
    },
    {
      connection: 'parts with a password read from a variable',
      written: { host: 'h', name: 'n', user: 'u', password: { env: 'DB_PASSWORD' } },
      variable: 'DB_PASSWORD'
    },
    {
      connection: 'parts with no password',
      written: { host: 'h', name: 'n', user: 'u' },
      variable: undefined
    }
  ])('names the variable of $connection', ({ written, variable }) => {
    expect(passwordVariable(written)).toBe(variable);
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
