// `explain`: every failure in a person's words, said in the words of the way the connection is
// written, and never the password

import { describe, expect, test } from 'bun:test';

import { asKey, asVariable, say } from '../lib/utils/words.ts';
import { NO_PASSWORD } from './constants.ts';
import { explain } from './explain.ts';
import type { Names, Settings } from './settings.ts';

// The words a program gives for its settings' parts, made up: no real program's keys
const NAMES: Names = {
  tlsMode: [asKey('mode-key')],
  caFile: [asKey('ca-key')],
  serverName: [asKey('name-key')],
  allowUnverified: [asKey('allow-key'), ' = yes'],
  password: ['password-key']
};

// A connection written in parts
const PARTS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  password: 'p@ss word',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 10_000, query: 10_000 },
  names: NAMES
};

// The same connection, with no password
const WITHOUT_PASSWORD: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'app',
  user: 'app',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 10_000, query: 10_000 },
  names: NAMES
};

// The same connection, from the address DATABASE_URL holds
const FROM_URL: Settings = { ...PARTS, url: 'DATABASE_URL' };

// The variable an address is read from, as a message marks it
const URL_VARIABLE = asVariable('DATABASE_URL');

// An error as Node, TLS or pg throws it: a message, and a code
function failure(code: string, message = 'what the library said'): Error {
  return Object.assign(new Error(message), { code });
}

describe('explain', () => {
  test.each([
    {
      code: 'ECONNREFUSED',
      said: 'db.example.com:5432 refused the connection: is PostgreSQL running there?'
    },
    { code: 'ENOTFOUND', said: "The host 'db.example.com' can't be found." },
    {
      code: 'EAI_AGAIN',
      said: "The host 'db.example.com' can't be found right now: is the network up?"
    },
    { code: 'ETIMEDOUT', said: "db.example.com:5432 didn't answer in time." },
    { code: 'EHOSTUNREACH', said: "db.example.com:5432 can't be reached from this machine." },
    {
      code: 'ENETUNREACH',
      said: "db.example.com:5432 can't be reached: this machine has no route to it."
    },
    { code: 'ECONNRESET', said: 'db.example.com:5432 closed the connection before it was made.' },
    { code: 'EPIPE', said: 'db.example.com:5432 closed the connection before it was made.' },
    {
      code: '28P01',
      said: "The server refused the password for 'app', or has no role by that name."
    },
    { code: '3D000', said: "db.example.com:5432 has no database 'app'." },
    {
      code: '53300',
      said: 'db.example.com:5432 has too many connections open: try again, or raise its max_connections.'
    },
    {
      code: '57P03',
      said: 'db.example.com:5432 is starting up or shutting down: try again in a moment.'
    },
    // The server's own time limit on a statement, `statement_timeout`
    { code: '57014', said: "db.example.com:5432 didn't answer in time." },
    {
      code: 'CERT_HAS_EXPIRED',
      said: "The server's certificate has expired: the server needs a new one."
    },
    {
      code: 'CERT_NOT_YET_VALID',
      said: "The server's certificate isn't valid yet: is this machine's clock right?"
    },
    { code: 'CERT_REVOKED', said: "The server's certificate has been revoked." },
    {
      code: 'ERR_SSL_WRONG_VERSION_NUMBER',
      said: "db.example.com:5432 doesn't speak TLS as PostgreSQL does: is it a PostgreSQL server?"
    }
  ])('says what $code means', ({ code, said }) => {
    expect(explain(failure(code), PARTS)).toEqual([said]);
  });

  // Node gives a host with several addresses, as localhost often is, every refusal at once
  test('reads the code of a refusal from every address of a host', () => {
    const error = Object.assign(new AggregateError([failure('ECONNREFUSED')], ''), {
      code: 'ECONNREFUSED'
    });

    expect(explain(error, PARTS)).toEqual([
      'db.example.com:5432 refused the connection: is PostgreSQL running there?'
    ]);
  });

  // What to change is said in the words the connection is written in
  describe('in the words of parts, or of an address', () => {
    test.each([
      { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' },
      { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' },
      { code: 'SELF_SIGNED_CERT_IN_CHAIN' },
      { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }
    ])('says where the authority of an untrusted certificate goes, for $code', ({ code }) => {
      expect({
        parts: explain(failure(code), PARTS),
        url: explain(failure(code), FROM_URL)
      }).toEqual({
        parts: say`The server's certificate isn't signed by an authority trusted here: set ${asKey('ca-key')} to the certificate of the authority that signed it.`,
        url: say`The server's certificate isn't signed by an authority trusted here: add sslrootcert= with the certificate of the authority that signed it to ${URL_VARIABLE}.`
      });
    });

    test('says how to reach a server by the name its certificate is for', () => {
      const error = failure('ERR_TLS_CERT_ALTNAME_INVALID');

      expect({ parts: explain(error, PARTS), url: explain(error, FROM_URL) }).toEqual({
        parts: say`The server's certificate isn't for 'db.example.com': set ${asKey('name-key')} to the name it is for.`,
        url: say`The server's certificate isn't for 'db.example.com': connect by the name it is for, in ${URL_VARIABLE}.`
      });
    });

    test('names the server name the certificate was checked for, where one is given', () => {
      const settings = { ...PARTS, tls: { ...PARTS.tls, serverName: 'db.internal' } };

      expect(explain(failure('ERR_TLS_CERT_ALTNAME_INVALID'), settings)).toEqual(
        say`The server's certificate isn't for 'db.internal': set ${asKey('name-key')} to the name it is for.`
      );
    });

    test('says where to give the password a server asks for', () => {
      const error = failure(NO_PASSWORD);

      expect({ parts: explain(error, PARTS), url: explain(error, FROM_URL) }).toEqual({
        parts: ['The server asks for a password, and the connection gives none: add password-key.'],
        url: say`The server asks for a password, and ${URL_VARIABLE} gives none.`
      });
    });

    // A program that gives no names gets plain words, which name no key
    test('says each part in neutral words where the settings give no names', () => {
      const { names: _, ...bare } = PARTS;
      const noTls = new Error('The server does not support SSL connections');
      const settings = { ...bare, tls: { mode: 'disable', chosen: false } } satisfies Settings;

      expect({
        password: explain(failure(NO_PASSWORD), bare),
        caFile: explain(failure('SELF_SIGNED_CERT_IN_CHAIN'), bare),
        serverName: explain(failure('ERR_TLS_CERT_ALTNAME_INVALID'), bare),
        noTls: explain(noTls, settings),
        onlyTls: explain(failure('28000', 'no encryption'), bare)
      }).toEqual({
        password: [
          'The server asks for a password, and the connection gives none: add a password.'
        ],
        caFile: [
          "The server's certificate isn't signed by an authority trusted here: set the certificate authority's file to the certificate of the authority that signed it."
        ],
        serverName: [
          "The server's certificate isn't for 'db.example.com': set the server name to the name it is for."
        ],
        noTls: [
          "db.example.com:5432 doesn't encrypt connections, and the connection asks for TLS: turn TLS on at the server, or, if the network between is yours, set the TLS mode to 'disable' and allow it with the setting that allows unverified TLS."
        ],
        onlyTls: [
          "db.example.com:5432 only takes encrypted connections: set the TLS mode to 'verify-full'."
        ]
      });
    });

    test("says a server that doesn't encrypt can't be reached with the TLS bfloo chose", () => {
      const error = new Error('The server does not support SSL connections');

      expect(explain(error, PARTS)).toEqual(
        say`db.example.com:5432 doesn't encrypt connections, and bfloo asks for TLS by default: turn TLS on at the server, or, if the network between is yours, set ${asKey('mode-key')} to 'disable' and allow it with ${asKey('allow-key')} = yes.`
      );
    });

    test("says a server on this machine that doesn't encrypt needs no permission to go without", () => {
      const error = new Error('The server does not support SSL connections');
      const settings = {
        ...PARTS,
        host: 'localhost',
        tls: { mode: 'require', chosen: false }
      } satisfies Settings;

      expect(explain(error, settings)).toEqual(
        say`localhost:5432 doesn't encrypt connections, and the connection asks for TLS: turn TLS on at the server, or, if the network between is yours, set ${asKey('mode-key')} to 'disable'.`
      );
    });

    test("says a server that doesn't encrypt can't be reached with the TLS an address asks for", () => {
      const error = new Error('The server does not support SSL connections');
      const settings = { ...FROM_URL, tls: { mode: 'require', chosen: false } } satisfies Settings;

      expect(explain(error, settings)).toEqual(
        say`db.example.com:5432 doesn't encrypt connections, and the connection asks for TLS: turn TLS on at the server, or, if the network between is yours, add sslmode=disable to ${URL_VARIABLE} and allow it with ${asKey('allow-key')} = yes.`
      );
    });

    test('says a server that only takes encrypted connections needs TLS', () => {
      const error = failure(
        '28000',
        'no pg_hba.conf entry for host "10.0.0.5", user "app", database "app", no encryption'
      );

      expect({ parts: explain(error, PARTS), url: explain(error, FROM_URL) }).toEqual({
        parts: say`db.example.com:5432 only takes encrypted connections: set ${asKey('mode-key')} to 'verify-full'.`,
        url: say`db.example.com:5432 only takes encrypted connections: add sslmode=verify-full to ${URL_VARIABLE}.`
      });
    });
  });

  // pg's own words for a connection, and for a query, that took too long
  test.each([{ message: 'timeout expired' }, { message: 'Query read timeout' }])(
    "says a server that gave '$message' didn't answer in time",
    ({ message }) => {
      expect(explain(new Error(message), PARTS)).toEqual([
        "db.example.com:5432 didn't answer in time."
      ]);
    }
  );

  test("passes on anything else in the error's own words", () => {
    expect(explain(failure('XX000', 'something unforeseen'), PARTS)).toEqual([
      "Couldn't connect to db.example.com:5432: something unforeseen"
    ]);
  });

  // Whatever a server or a library writes, the password never reaches a person: it stands as
  // written, and percent-encoded as an address holds it
  test.each([
    {
      form: 'as written',
      message: 'login failed with p@ss word',
      said: "Couldn't connect to db.example.com:5432: login failed with ***"
    },
    // Assembled at run time, so the repository passes its own credential check
    {
      form: 'percent-encoded',
      message: ['bad address postgres://app', 'p%40ss%20word@db'].join(':'),
      said: "Couldn't connect to db.example.com:5432: bad address postgres://app:***@db"
    }
  ])('takes the password out of a message, $form', ({ message, said }) => {
    expect(explain(failure('XX000', message), PARTS)).toEqual([said]);
  });

  // An empty password would match between every two letters, so it hides nothing either
  test.each([
    { connection: 'without a password', settings: WITHOUT_PASSWORD },
    { connection: 'with an empty password', settings: { ...PARTS, password: '' } }
  ])('passes on a message as it is for a connection $connection', ({ settings }) => {
    expect(explain(failure('XX000', 'login failed for app'), settings)).toEqual([
      "Couldn't connect to db.example.com:5432: login failed for app"
    ]);
  });

  test("leaves a known failure's own message unsaid, and with it any password", () => {
    expect(explain(failure('28P01', 'password p@ss word refused'), PARTS)).toEqual([
      "The server refused the password for 'app', or has no role by that name."
    ]);
  });

  test("passes on what isn't an Error, as text", () => {
    expect(explain('a string thrown', PARTS)).toEqual([
      "Couldn't connect to db.example.com:5432: a string thrown"
    ]);
  });

  test('writes an IPv6 host in brackets, so its port reads apart', () => {
    expect(explain(failure('ECONNREFUSED'), { ...PARTS, host: '::1' })).toEqual([
      '[::1]:5432 refused the connection: is PostgreSQL running there?'
    ]);
  });

  describe('once connected', () => {
    test.each([
      { closed: 'with ECONNRESET', error: failure('ECONNRESET') },
      { closed: 'with EPIPE', error: failure('EPIPE') },
      { closed: 'as pg says in words', error: new Error('Connection terminated unexpectedly') },
      {
        closed: 'as pg says of a client already broken',
        error: new Error('Client has encountered a connection error and is not queryable')
      }
    ])('says a connection closed $closed closed partway', ({ error }) => {
      expect(explain(error, PARTS, 'reading')).toEqual([
        'db.example.com:5432 closed the connection partway: try again.'
      ]);
    });

    test('says a session the server ended, and to try again', () => {
      expect(explain(failure('57P01'), PARTS, 'reading')).toEqual([
        'db.example.com:5432 ended the session: an administrator or a shutdown stopped it. Try again.'
      ]);
    });

    test("says anything else is what the server answered, not a connection that couldn't be made", () => {
      expect(
        explain(failure('XX000', 'relation pg_stat_ssl does not exist'), PARTS, 'reading')
      ).toEqual([
        'db.example.com:5432 answered with an error: relation pg_stat_ssl does not exist'
      ]);
    });
  });
});
