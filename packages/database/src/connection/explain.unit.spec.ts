// `explain`: every failure as a short phrase and what to do, said in the words of the way the
// connection is written, and never the password; and `failureSentence`, which makes one a sentence

import { describe, expect, test } from 'bun:test';

import { asKey, asName, asVariable, plain, say, type Words } from '@bfloo/words';

import { NO_PASSWORD } from './constants.ts';
import { explain, failureSentence } from './explain.ts';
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
  // Each failure by its code, the connection written in parts: a phrase, what to do, and the code
  test.each([
    {
      code: 'ECONNREFUSED',
      what: ['db.example.com:5432 refused the connection'],
      next: ['start PostgreSQL there, or check the host and port']
    },
    {
      code: 'ENOTFOUND',
      what: say`${asName('db.example.com')} can't be found`,
      next: ["check the host's name, or the network"]
    },
    {
      code: 'EAI_AGAIN',
      what: say`${asName('db.example.com')} can't be found right now`,
      next: ['check that the network is up, then try again']
    },
    {
      code: 'ETIMEDOUT',
      what: ["db.example.com:5432 didn't answer in time"],
      next: ['check the host and port, or the network'],
      timedOut: true
    },
    {
      code: 'EHOSTUNREACH',
      what: ["db.example.com:5432 can't be reached from this machine"],
      next: ["check the host's name, or the network"]
    },
    {
      code: 'ENETUNREACH',
      what: ["db.example.com:5432 can't be reached, as this machine has no route to it"],
      next: ['check the network']
    },
    {
      code: 'ECONNRESET',
      what: ['db.example.com:5432 closed the connection before it was made'],
      next: ['try again']
    },
    {
      code: 'EPIPE',
      what: ['db.example.com:5432 closed the connection before it was made'],
      next: ['try again']
    },
    {
      code: '28P01',
      what: say`the server refused the password for ${asName('app')}, or has no role by that name`
    },
    {
      code: '3D000',
      what: say`db.example.com:5432 has no database ${asName('app')}`,
      next: ["create it, or check the database's name"]
    },
    {
      code: '53300',
      what: ['db.example.com:5432 has too many connections open'],
      next: ['try again, or raise its max_connections']
    },
    {
      code: '57P03',
      what: ['db.example.com:5432 is starting up or shutting down'],
      next: ['try again in a moment']
    },
    // The server's own time limit on a statement, `statement_timeout`: nothing to do but try again
    { code: '57014', what: ["db.example.com:5432 didn't answer in time"], timedOut: true },
    {
      code: '57P01',
      what: ['db.example.com:5432 ended the session, as an administrator or a shutdown stopped it'],
      next: ['try again']
    },
    {
      code: 'CERT_HAS_EXPIRED',
      what: ["the server's certificate has expired"],
      next: ['the server needs a new one']
    },
    {
      code: 'CERT_NOT_YET_VALID',
      what: ["the server's certificate isn't valid yet"],
      next: ["check this machine's clock"]
    },
    {
      code: 'CERT_REVOKED',
      what: ["the server's certificate has been revoked"],
      next: ['the server needs a new one']
    },
    {
      code: 'ERR_SSL_WRONG_VERSION_NUMBER',
      what: ["db.example.com:5432 doesn't speak TLS as PostgreSQL does"],
      next: ['check that it is a PostgreSQL server']
    }
  ])('says what $code means', ({ code, what, next, timedOut }) => {
    const said = explain(failure(code), PARTS);

    // `toEqual` takes a `next` or a `timedOut` left out and an undefined one for the same
    expect(said).toEqual({ what, next, code, timedOut });
    // A phrase, not a sentence: no full stop
    expect(plain(said.what)).not.toMatch(/\.$/);
  });

  // The server's own limits that end a session, each said as its setting: the message holds
  // "timeout", and the code still wins over it
  test.each([
    { code: '25P04', setting: 'transaction_timeout' },
    { code: '25P03', setting: 'idle_in_transaction_session_timeout' },
    { code: '57P05', setting: 'idle_session_timeout' }
  ])('says $code as the setting $setting, not as a timeout', ({ code, setting }) => {
    const said = explain(failure(code, `terminating connection due to ${setting} timeout`), PARTS);

    expect(said).toEqual({
      what: say`db.example.com:5432 ended the session when its ${asName(setting)} ran out`,
      next: say`raise ${asName(setting)} for the role the Bfloo CLI connects as, or turn it off`,
      code
    });
  });

  // Node gives a host with several addresses, as localhost often is, every refusal at once
  test('reads the code of a refusal from every address of a host', () => {
    const error = Object.assign(new AggregateError([failure('ECONNREFUSED')], ''), {
      code: 'ECONNREFUSED'
    });

    expect(explain(error, PARTS)).toMatchObject({
      what: ['db.example.com:5432 refused the connection'],
      code: 'ECONNREFUSED'
    });
  });

  // What to change is said in the words the connection is written in
  describe('in the words of parts, or of an address', () => {
    test.each([
      { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' },
      { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' },
      { code: 'SELF_SIGNED_CERT_IN_CHAIN' },
      { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }
    ])('says where the authority of an untrusted certificate goes, for $code', ({ code }) => {
      const what = ["the server's certificate isn't signed by an authority trusted here"];

      expect({
        parts: explain(failure(code), PARTS),
        url: explain(failure(code), FROM_URL)
      }).toEqual({
        parts: {
          what,
          next: say`set ${asKey('ca-key')} to the certificate of the authority that signed it`,
          code
        },
        url: {
          what,
          next: say`add sslrootcert= with the certificate of the authority that signed it to ${URL_VARIABLE}`,
          code
        }
      });
    });

    test('says how to reach a server by the name its certificate is for', () => {
      const error = failure('ERR_TLS_CERT_ALTNAME_INVALID');
      const code = 'ERR_TLS_CERT_ALTNAME_INVALID';
      const what = say`the server's certificate isn't for ${asName('db.example.com')}`;

      expect({ parts: explain(error, PARTS), url: explain(error, FROM_URL) }).toEqual({
        parts: { what, next: say`set ${asKey('name-key')} to the name it is for`, code },
        url: {
          what,
          next: say`connect by the name it is for, in ${URL_VARIABLE}`,
          code
        }
      });
    });

    test('names the server name the certificate was checked for, where one is given', () => {
      const settings = { ...PARTS, tls: { ...PARTS.tls, serverName: 'db.internal' } };

      expect(explain(failure('ERR_TLS_CERT_ALTNAME_INVALID'), settings).what).toEqual(
        say`the server's certificate isn't for ${asName('db.internal')}`
      );
    });

    test('says where to give the password a server asks for', () => {
      const error = failure(NO_PASSWORD);

      expect({ parts: explain(error, PARTS), url: explain(error, FROM_URL) }).toEqual({
        parts: {
          what: ['the server asks for a password, and the connection gives none'],
          next: ['add password-key'],
          code: NO_PASSWORD
        },
        // An address that gives none has nothing more to add: it is its variable's to give
        url: {
          what: say`the server asks for a password, and ${URL_VARIABLE} gives none`,
          code: NO_PASSWORD
        }
      });
    });

    // A program that gives no names gets plain words, which name no key
    test('says each part in neutral words where the settings give no names', () => {
      const { names: _, ...bare } = PARTS;
      const noTls = new Error('The server does not support SSL connections');
      const settings = { ...bare, tls: { mode: 'disable', chosen: false } } satisfies Settings;

      expect({
        password: explain(failure(NO_PASSWORD), bare).next,
        caFile: explain(failure('SELF_SIGNED_CERT_IN_CHAIN'), bare).next,
        serverName: explain(failure('ERR_TLS_CERT_ALTNAME_INVALID'), bare).next,
        noTls: explain(noTls, settings).next,
        onlyTls: explain(failure('28000', 'no encryption'), bare).next
      }).toEqual({
        password: ['add a password'],
        caFile: [
          "set the certificate authority's file to the certificate of the authority that signed it"
        ],
        serverName: ['set the server name to the name it is for'],
        noTls: [
          'turn TLS on at the server, or, if the network between is yours, set the TLS mode to disable and allow it with the setting that allows unverified TLS'
        ],
        onlyTls: ['set the TLS mode to verify-full']
      });
    });

    test("says a server that doesn't encrypt can't be reached with the TLS bfloo chose", () => {
      const error = new Error('The server does not support SSL connections');

      expect(explain(error, PARTS)).toEqual({
        what: [
          "db.example.com:5432 doesn't encrypt connections, and bfloo asks for TLS by default"
        ],
        next: say`turn TLS on at the server, or, if the network between is yours, set ${asKey('mode-key')} to disable and allow it with ${asKey('allow-key')} = yes`
      });
    });

    test("says a server on this machine that doesn't encrypt needs no permission to go without", () => {
      const error = new Error('The server does not support SSL connections');
      const settings = {
        ...PARTS,
        host: 'localhost',
        tls: { mode: 'require', chosen: false }
      } satisfies Settings;

      expect(explain(error, settings)).toEqual({
        what: ["localhost:5432 doesn't encrypt connections, and the connection asks for TLS"],
        next: say`turn TLS on at the server, or, if the network between is yours, set ${asKey('mode-key')} to disable`
      });
    });

    test("says a server that doesn't encrypt can't be reached with the TLS an address asks for", () => {
      const error = new Error('The server does not support SSL connections');
      const settings = { ...FROM_URL, tls: { mode: 'require', chosen: false } } satisfies Settings;

      expect(explain(error, settings)).toEqual({
        what: ["db.example.com:5432 doesn't encrypt connections, and the connection asks for TLS"],
        next: say`turn TLS on at the server, or, if the network between is yours, add sslmode=disable to ${URL_VARIABLE} and allow it with ${asKey('allow-key')} = yes`
      });
    });

    test('says a server that only takes encrypted connections needs TLS', () => {
      const error = failure(
        '28000',
        'no pg_hba.conf entry for host "10.0.0.5", user "app", database "app", no encryption'
      );
      const what = ['db.example.com:5432 only takes encrypted connections'];

      expect({ parts: explain(error, PARTS), url: explain(error, FROM_URL) }).toEqual({
        parts: { what, next: say`set ${asKey('mode-key')} to verify-full` },
        url: { what, next: say`add sslmode=verify-full to ${URL_VARIABLE}` }
      });
    });
  });

  // pg's own words for a connection, and for a query, that took too long
  test.each([{ message: 'timeout expired' }, { message: 'Query read timeout' }])(
    "says a server that gave '$message' didn't answer in time",
    ({ message }) => {
      expect(explain(new Error(message), PARTS)).toEqual({
        what: ["db.example.com:5432 didn't answer in time"],
        next: ['check the host and port, or the network'],
        timedOut: true
      });
    }
  );

  // PgBouncer's own wait error, measured on 2026-11-28: a FATAL with code 08P01 and the message
  // `query_wait_timeout`, sent when a pool has no server connection free for its wait limit
  test("says a pooler's wait error, code 08P01, didn't answer in time", () => {
    expect(explain(failure('08P01', 'query_wait_timeout'), PARTS)).toEqual({
      what: ["db.example.com:5432 didn't answer in time"],
      next: ['check the host and port, or the network'],
      timedOut: true
    });
  });

  test('leaves timedOut out of a failure that is not a time limit', () => {
    expect(explain(failure('ECONNREFUSED'), PARTS)).not.toHaveProperty('timedOut');
    expect(explain(failure('XX000', 'something unforeseen'), PARTS)).not.toHaveProperty('timedOut');
  });

  test("passes on anything else in the error's own words, as what the server answered", () => {
    expect(explain(failure('XX000', 'something unforeseen'), PARTS)).toEqual({
      what: ['db.example.com:5432 answered with an error: something unforeseen']
    });
  });

  // Whatever a server or a library writes, the password never reaches a person: it stands as
  // written, and percent-encoded as an address holds it
  test.each([
    {
      form: 'as written',
      message: 'login failed with p@ss word',
      said: 'db.example.com:5432 answered with an error: login failed with ***'
    },
    // Assembled at run time, so the repository passes its own credential check
    {
      form: 'percent-encoded',
      message: ['bad address postgres://app', 'p%40ss%20word@db'].join(':'),
      said: 'db.example.com:5432 answered with an error: bad address postgres://app:***@db'
    }
  ])('takes the password out of a message, $form', ({ message, said }) => {
    expect(explain(failure('XX000', message), PARTS).what).toEqual([said]);
  });

  // A password of one letter is hidden where it stands alone, and ordinary words stay whole
  test('takes a one-letter password out of a message only where it stands alone', () => {
    const settings = { ...PARTS, password: 'p' };

    expect(
      explain(failure('XX000', 'permission denied for postgres://u:p@host'), settings).what
    ).toEqual([
      'db.example.com:5432 answered with an error: permission denied for postgres://u:***@host'
    ]);
  });

  // An empty password would match between every two letters, so it hides nothing either
  test.each([
    { connection: 'without a password', settings: WITHOUT_PASSWORD },
    { connection: 'with an empty password', settings: { ...PARTS, password: '' } }
  ])('passes on a message as it is for a connection $connection', ({ settings }) => {
    expect(explain(failure('XX000', 'login failed for app'), settings).what).toEqual([
      'db.example.com:5432 answered with an error: login failed for app'
    ]);
  });

  test("leaves a known failure's own message unsaid, and with it any password", () => {
    expect(explain(failure('28P01', 'password p@ss word refused'), PARTS)).toEqual({
      what: say`the server refused the password for ${asName('app')}, or has no role by that name`,
      code: '28P01'
    });
  });

  test("passes on what isn't an Error, as text", () => {
    expect(explain('a string thrown', PARTS).what).toEqual([
      'db.example.com:5432 answered with an error: a string thrown'
    ]);
  });

  test('writes an IPv6 host in brackets, so its port reads apart', () => {
    expect(explain(failure('ECONNREFUSED'), { ...PARTS, host: '::1' }).what).toEqual([
      '[::1]:5432 refused the connection'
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
      expect(explain(error, PARTS, 'reading')).toEqual({
        what: ['db.example.com:5432 closed the connection partway'],
        next: ['try again']
      });
    });

    test('says a session the server ended, and to try again', () => {
      expect(explain(failure('57P01'), PARTS, 'reading')).toMatchObject({
        what: [
          'db.example.com:5432 ended the session, as an administrator or a shutdown stopped it'
        ],
        next: ['try again']
      });
    });

    test('says a session its own limit ended as the limit, not as a connection closed partway', () => {
      const error = failure('25P04', 'Connection terminated unexpectedly: timeout');

      expect(explain(error, PARTS, 'reading')).toMatchObject({
        what: say`db.example.com:5432 ended the session when its ${asName('transaction_timeout')} ran out`,
        code: '25P04'
      });
    });

    // A read that ran past its limit, once the connection is open: the server answered at the
    // connection, so the host is not blamed; another session's lock, a busy server or the network
    // may be the cause, and it is said as that, of a table of the user's or not (as of 2026-12-23).
    // `timedOut` stays, as callers read it
    describe('a read that did not finish in time', () => {
      // What a person reads for each: the phrase, and what to check, with the views named
      const READ_TIMED_OUT = {
        what: ['db.example.com:5432 answered, but a read did not finish in time'],
        next: say`look in ${asName('pg_stat_activity')} and ${asName('pg_locks')} for another session's lock or a busy server, or check the network, then run it again`,
        timedOut: true as const
      };

      test('says the server’s own limit on a statement (57014) with the code kept', () => {
        expect(explain(failure('57014'), PARTS, 'reading')).toEqual({
          ...READ_TIMED_OUT,
          code: '57014'
        });
      });

      // pg's own limit on a query, in words with no code, and a connection's wait in words
      test.each([{ message: 'Query read timeout' }, { message: 'timeout expired' }])(
        "says a read that got '$message' did not finish in time, with no code",
        ({ message }) => {
          const said = explain(new Error(message), PARTS, 'reading');

          expect(said).toEqual(READ_TIMED_OUT);
          expect(said).not.toHaveProperty('code');
        }
      );

      // A slow network ends the same way, and `bfloo ping` reads no table of the user's, so the
      // words name no table and no one cause
      test('names no table and no one cause', () => {
        const said = explain(new Error('Query read timeout'), PARTS, 'reading');

        expect(plain(failureSentence(said))).toBe(
          "db.example.com:5432 answered, but a read did not finish in time: look in pg_stat_activity and pg_locks for another session's lock or a busy server, or check the network, then run it again."
        );
        expect(plain(said.next ?? [])).not.toContain('table');
      });

      // The pooler's own wait error is not a lock on a table: it keeps its words
      test('keeps a pooler’s wait error (08P01) as no answer in time', () => {
        expect(explain(failure('08P01', 'query_wait_timeout'), PARTS, 'reading')).toEqual({
          what: ["db.example.com:5432 didn't answer in time"],
          next: ['check the host and port, or the network'],
          timedOut: true
        });
      });

      // The system's own timeout is the network's, however the connection was made
      test('keeps ETIMEDOUT as no answer in time', () => {
        expect(explain(failure('ETIMEDOUT'), PARTS, 'reading')).toEqual({
          what: ["db.example.com:5432 didn't answer in time"],
          next: ['check the host and port, or the network'],
          code: 'ETIMEDOUT',
          timedOut: true
        });
      });
    });

    test('says anything else is what the server answered', () => {
      expect(
        explain(failure('XX000', 'relation pg_stat_ssl does not exist'), PARTS, 'reading')
      ).toEqual({
        what: ['db.example.com:5432 answered with an error: relation pg_stat_ssl does not exist']
      });
    });
  });
});

describe('failureSentence', () => {
  test.each([
    {
      case: 'a phrase that opens with a word gets a capital, a full stop, and its next after a colon',
      failure: {
        what: ['the server asks for a password, and the connection gives none'],
        next: ['add password-key']
      },
      said: 'The server asks for a password, and the connection gives none: add password-key.'
    },
    {
      case: 'a phrase with no next is the phrase and a full stop',
      failure: { what: say`the server refused the password for ${asName('app')}, or has no role` },
      said: 'The server refused the password for app, or has no role.'
    },
    {
      case: 'an address that opens it stays as written, even a host a capital would change',
      failure: {
        what: ['localhost:5432 refused the connection'],
        next: ['start PostgreSQL there, or check the host and port']
      },
      said: 'localhost:5432 refused the connection: start PostgreSQL there, or check the host and port.'
    },
    {
      case: 'a marked name that opens it stays as written',
      failure: {
        what: say`${asName('nosuchhost.invalid')} can't be found`,
        next: ['check the network']
      },
      said: "nosuchhost.invalid can't be found: check the network."
    },
    {
      case: 'a message that ends with a full stop already gets no second',
      failure: { what: ['db:5432 answered with an error: bad thing.'] },
      said: 'db:5432 answered with an error: bad thing.'
    },
    {
      case: 'a next that ends in a marked word gets the full stop after it',
      failure: {
        what: ['the connection gives none'],
        next: say`set ${asVariable('DATABASE_URL')}`
      },
      said: 'The connection gives none: set DATABASE_URL.'
    }
  ] satisfies { case: string; failure: { what: Words; next?: Words }; said: string }[])(
    'says $case',
    ({ failure: given, said }) => {
      expect(plain(failureSentence(given))).toBe(said);
    }
  );

  // The marks stay, so a terminal can paint them
  test('keeps the marked words as they were', () => {
    expect(
      failureSentence({
        what: say`the server asks for a password, and ${URL_VARIABLE} gives none`
      })
    ).toEqual(say`The server asks for a password, and ${URL_VARIABLE} gives none.`);
  });
});
