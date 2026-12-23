// `readServer` and `readOnly` against the run's PostgreSQL and the stand-in: what a server says
// of itself with and without TLS, as a superuser or not, a session that can write nothing, and
// each failure in words: a certificate authority's file, a closed port, a session ended halfway

import { describe, expect, onTestFinished, spyOn, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

import {
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  serverTls,
  standInServer,
  tempFolder,
  testRole
} from '@bfloo/test-harness';
import { asKey, asName, asPath, plain, say } from '@bfloo/words';

import { closedPort, cuttingRelay, settingsOf } from '../test/postgres.fixtures.ts';
import { explain, failureSentence } from './explain.ts';
import { openConnection } from './open.ts';
import { readOnly, readServer } from './session.ts';
import type { Names, Settings } from './settings.ts';
import type { TlsSettings } from './tls.ts';

// The time limit on each statement of a read-only session, in milliseconds: generous, no test
// here reaches it
const LIMIT = 10_000;

// Made-up words for the settings' parts, which `explain` says a fix in
const NAMES: Names = {
  tlsMode: [asKey('mode-key')],
  caFile: [asKey('ca-key')],
  serverName: [asKey('name-key')],
  allowUnverified: [asKey('allow-key'), ' = yes'],
  password: ['password-key']
};

// The settings given, with the made-up names
function named(settings: Settings): Settings {
  return { ...settings, names: NAMES };
}

// The server's authority written to a file of the test's own, as a project's `ca_file` would be
function authorityFile(connection: DatabaseConnection): string {
  const file = join(tempFolder(), 'ca.pem');
  writeFileSync(file, serverTls(connection).authority);
  return file;
}

// Runs work with a connection opened to the test's database, ended before this returns, as the
// database's drop refuses while a session is on it
async function withConnection<Result>(
  connection: DatabaseConnection,
  work: (client: Client) => Promise<Result>
): Promise<Result> {
  // Opened as the code under test opens it, or the test failed with why
  const opened = await openConnection(settingsOf(connection));
  if ('problem' in opened) {
    throw new Error(plain(failureSentence(opened.problem)));
  }
  try {
    return await work(opened.client);
  } finally {
    await opened.client.end();
  }
}

describePostgres(
  "the run's server",
  () => {
    describe('readOnly', () => {
      // A transaction left open after a failure would refuse the next statement (25P02)
      test('refuses a write in its transaction, and rolls it back, the connection still usable', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE kept (n int)');

        const tried = await withConnection(connection, async (client) => ({
          refused: await readOnly(
            client,
            (session) => session.query('INSERT INTO public.kept VALUES (1)'),
            LIMIT
          ).then(
            () => undefined,
            (error: unknown) => error
          ),
          after: (await client.query<{ n: number }>('SELECT 1 AS n')).rows
        }));

        expect({
          ...tried,
          rows: (await sql.query('SELECT count(*)::int AS n FROM kept')).rows
        }).toEqual({
          refused: expect.objectContaining({ code: '25006' }),
          after: [{ n: 1 }],
          rows: [{ n: 0 }]
        });
      });

      // Another session drops a table and adds a column between two reads of one transaction; read
      // committed would show the second read the new state, a structure that never existed
      test('gives every query one moment of the database', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE dropped (n int); CREATE TABLE widened (n int)');
        // The tables with their columns, as one text
        const structure = `SELECT string_agg(c.relname || '.' || a.attname, ',' ORDER BY c.relname, a.attnum) AS s
        FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`;

        const seen = await withConnection(connection, (client) =>
          readOnly(
            client,
            async (session) => {
              const before = await session.query<{ s: string }>(structure);
              await sql.query('DROP TABLE dropped; ALTER TABLE widened ADD COLUMN extra int');
              const after = await session.query<{ s: string }>(structure);
              return { before: before.rows[0]?.s, after: after.rows[0]?.s };
            },
            LIMIT
          )
        );

        expect({
          ...seen,
          now: (await sql.query<{ s: string }>(structure)).rows[0]?.s
        }).toEqual({
          before: 'dropped.n,widened.n',
          after: 'dropped.n,widened.n',
          now: 'widened.n,widened.extra'
        });
      });

      // The server's own limit on each statement is set for the transaction only: inside it the
      // limit is the one given, and after it the session has its own again
      test('holds each statement to the time limit inside the transaction only', async () => {
        const { connection } = await freshDatabase();

        const seen = await withConnection(connection, async (client) => {
          const limit = "SELECT current_setting('statement_timeout') AS t";
          const before = await client.query<{ t: string }>(limit);
          const inside = await readOnly(
            client,
            async (session) => {
              const shown = await session.query<{ t: string }>(limit);
              return shown.rows[0]?.t;
            },
            LIMIT
          );
          const after = await client.query<{ t: string }>(limit);
          return { before: before.rows[0]?.t, inside, after: after.rows[0]?.t };
        });

        expect(seen).toEqual({ before: '0', inside: '10s', after: '0' });
      });

      // Every read of a server starts with the catalog's own names and the string rules the
      // snapshot's prints were made under, for its transaction only
      test('pins the search path and the string rules inside the transaction only', async () => {
        const { connection } = await freshDatabase();

        const seen = await withConnection(connection, async (client) => {
          const settings = `SELECT current_setting('search_path') AS path,
            current_setting('standard_conforming_strings') AS strings`;
          const before = await client.query<{ path: string; strings: string }>(settings);
          const inside = await readOnly(
            client,
            async (session) =>
              (await session.query<{ path: string; strings: string }>(settings)).rows[0],
            LIMIT
          );
          const after = await client.query<{ path: string; strings: string }>(settings);
          return { before: before.rows[0], inside, after: after.rows[0] };
        });

        expect(seen).toEqual({
          before: { path: '"$user", public', strings: 'on' },
          inside: { path: 'pg_catalog, pg_temp', strings: 'on' },
          after: { path: '"$user", public', strings: 'on' }
        });
      });

      // A statement that outlasts the limit given is stopped by the server (57014)
      test('stops a statement that outlasts the limit given', async () => {
        const { connection } = await freshDatabase();

        const thrown = await withConnection(connection, (client) =>
          readOnly(client, (session) => session.query('SELECT pg_sleep(0.5)'), 100).then(
            () => undefined,
            (error: unknown) => error
          )
        );

        expect(thrown).toEqual(expect.objectContaining({ code: '57014' }));
      });

      // PostgreSQL reads 0 as "no timeout", so a limit of 0 sets none: it shows as 0, and a
      // statement that takes a while runs to its end
      test('sets no limit for 0, which PostgreSQL reads as none', async () => {
        const { connection } = await freshDatabase();
        const sleep = (session: Client) => session.query('SELECT pg_sleep(0.5)');

        const seen = await withConnection(connection, async (client) => ({
          shown: await readOnly(
            client,
            async (session) =>
              (
                await session.query<{ t: string }>(
                  "SELECT current_setting('statement_timeout') AS t"
                )
              ).rows[0]?.t,
            0
          ),
          unlimited: await readOnly(client, async (session) => (await sleep(session)).rowCount, 0)
        }));

        expect(seen).toEqual({ shown: '0', unlimited: 1 });
      });

      // The largest limit PostgreSQL takes goes through as it is, as does 0 above
      test('takes the largest limit PostgreSQL takes', async () => {
        const { connection } = await freshDatabase();

        const seen = await withConnection(connection, (client) =>
          readOnly(client, async () => 'ran', 2_147_483_647)
        );

        expect(seen).toBe('ran');
      });

      // The harness's own connection ends the session halfway, as an administrator would; the server
      // says so with 57P01, or pg finds the connection gone, as the timing falls
      test('gives what a session ended halfway threw, which explain says in words', async () => {
        const { connection, sql } = await freshDatabase();

        const thrown = await withConnection(connection, (client) =>
          readOnly(
            client,
            async (session) => {
              const { rows } = await session.query<{ pid: number }>(
                'SELECT pg_backend_pid() AS pid'
              );
              await sql.query('SELECT pg_terminate_backend($1)', [rows[0]?.pid]);
              return session.query('SELECT 1');
            },
            LIMIT
          ).then(
            () => undefined,
            (error: unknown) => error
          )
        );

        expect(plain(failureSentence(explain(thrown, settingsOf(connection), 'reading')))).toMatch(
          /^127\.0\.0\.1:\d+ (ended the session, as an administrator or a shutdown stopped it|closed the connection partway): try again\.$/
        );
      });

      test('gives what its work gave, and leaves the connection open', async () => {
        const { connection } = await freshDatabase();

        const read = await withConnection(connection, async (client) => ({
          only: await readOnly(
            client,
            async (session) => {
              const { rows } = await session.query<{ only: string }>(
                "SELECT current_setting('transaction_read_only') AS only"
              );
              return rows[0]?.only;
            },
            LIMIT
          ),
          after: (await client.query<{ n: number }>('SELECT 1 AS n')).rows
        }));

        expect(read).toEqual({ only: 'on', after: [{ n: 1 }] });
      });
    });

    describe('readServer', () => {
      // The server is told the settings' query limit, not their connect limit, which differs here
      test('holds the read to the settings query limit, not the connect limit', async () => {
        const { connection } = await freshDatabase();
        const spy = spyOn(Client.prototype, 'query');
        onTestFinished(() => spy.mockRestore());

        await readServer({ ...settingsOf(connection), limits: { connect: 20_000, query: 3_000 } });

        const statements = spy.mock.calls.map(([statement]) => statement);

        expect(statements).toContain(
          'SET LOCAL search_path = pg_catalog, pg_temp; SET LOCAL standard_conforming_strings = on; SET LOCAL statement_timeout = 3000'
        );
      });

      // A relay ends the connection as the facts are asked for (it cuts on the statement that
      // mentions `pg_stat_ssl`), with no word from the server, as a dropped network does; the
      // server's own `57P01` is the session spec's above
      test('says a connection closed partway through the read, and to try again', async () => {
        const { connection } = await freshDatabase();
        const relay = await cuttingRelay(connection, 'pg_stat_ssl');

        expect(await readServer({ ...settingsOf(connection), ...relay })).toEqual({
          problem: {
            what: [`127.0.0.1:${relay.port} closed the connection partway`],
            next: ['try again']
          }
        });
      });

      test('reads the version, the role, the database and no TLS from a server reached without it', async () => {
        const { connection } = await freshDatabase();

        expect(await readServer(settingsOf(connection))).toEqual({
          server: {
            versionNumber: expect.any(Number),
            version: expect.stringMatching(new RegExp(`^${connection.major}\\.\\d+$`)),
            role: 'postgres',
            database: connection.database,
            superuser: true,
            tls: null,
            encoding: 'UTF8'
          }
        });
      });

      test.each(['LATIN1', 'SQL_ASCII'])(
        'reads the encoding of the database it is on: %s',
        async (encoding) => {
          const { connection } = await freshDatabase({ encoding });

          expect(await readServer(settingsOf(connection))).toMatchObject({
            server: { encoding }
          });
        }
      );

      test("reads the version number of the server's major", async () => {
        const { connection } = await freshDatabase();
        const read = await readServer(settingsOf(connection));

        expect('server' in read && Math.floor(read.server.versionNumber / 10_000)).toBe(
          connection.major
        );
      });

      test('reads the TLS in use over a connection the server is verified for', async () => {
        const { connection } = await freshDatabase();
        const tls: TlsSettings = {
          mode: 'verify-full',
          chosen: false,
          caFile: authorityFile(connection)
        };

        expect(await readServer(settingsOf(connection, tls))).toMatchObject({
          server: { tls: expect.stringMatching(/^TLSv1\.[23]$/) }
        });
      });

      test('reads that a role of its own is no superuser', async () => {
        const { connection, sql } = await freshDatabase();
        const role = await testRole(connection, sql, 'app');

        expect(await readServer(settingsOf(connection, undefined, role))).toMatchObject({
          server: { role: role.user, superuser: false }
        });
      });

      test.each([
        {
          failure: 'a wrong password',
          settings: (connection: DatabaseConnection) =>
            settingsOf(connection, undefined, { password: 'wrong' }),
          said: () => ({
            what: say`the server refused the password for ${asName('postgres')}, or has no role by that name`,
            code: '28P01'
          })
        },
        {
          failure: 'a database the server lacks',
          settings: (connection: DatabaseConnection) => ({
            ...settingsOf(connection),
            database: 'nowhere'
          }),
          said: (connection: DatabaseConnection) => ({
            what: say`${connection.host}:${String(connection.port)} has no database ${asName('nowhere')}`,
            next: ["create it, or check the database's name"],
            code: '3D000'
          })
        }
      ])('says $failure in words', async ({ settings, said }) => {
        const { connection } = await freshDatabase();

        expect(await readServer(settings(connection))).toEqual({ problem: said(connection) });
      });
    });
  },
  { versions: 'every' }
);

describePostgres(
  'readServer, over TLS',
  () => {
    test('says a server signed by another authority is untrusted', async () => {
      const { connection } = await freshDatabase();
      const file = join(tempFolder(), 'other.pem');
      writeFileSync(file, serverTls(connection).otherAuthority);

      expect(
        await readServer(
          named(settingsOf(connection, { mode: 'verify-full', chosen: false, caFile: file }))
        )
      ).toEqual({
        problem: {
          what: ["the server's certificate isn't signed by an authority trusted here"],
          next: say`set ${asKey('ca-key')} to the certificate of the authority that signed it`,
          code: expect.stringMatching(/^(UNABLE_TO_|SELF_SIGNED|DEPTH_ZERO)/)
        }
      });
    });

    test('says a server that takes only encrypted connections, reached without, wants TLS', async () => {
      const { connection, sql } = await freshDatabase();
      const role = await testRole(connection, sql, 'tls_only');

      expect(await readServer(named(settingsOf(connection, undefined, role)))).toEqual({
        problem: {
          what: [`${connection.host}:${String(connection.port)} only takes encrypted connections`],
          next: say`set ${asKey('mode-key')} to verify-full`
        }
      });
    });

    test('says a server whose certificate has expired needs a new one', async () => {
      const { connection } = await freshDatabase();
      const server = await standInServer(serverTls(connection).expired);
      const tls: TlsSettings = {
        mode: 'verify-full',
        chosen: false,
        caFile: authorityFile(connection)
      };

      expect(await readServer({ ...settingsOf(connection, tls), ...server })).toEqual({
        problem: {
          what: ["the server's certificate has expired"],
          next: ['the server needs a new one'],
          code: 'CERT_HAS_EXPIRED'
        }
      });
    });

    test.each([
      { case: "doesn't exist", file: () => join(tempFolder(), 'none.pem'), said: "doesn't exist" },
      { case: 'is a folder', file: () => tempFolder(), said: "can't be read: it is a folder" },
      {
        // pg would fall back on the authorities Bun trusts, in place of the one named
        case: 'is empty',
        file: () => {
          const empty = join(tempFolder(), 'empty.pem');
          writeFileSync(empty, '');
          return empty;
        },
        said: 'holds no certificate'
      }
    ])(
      'says a certificate authority file that $case, without connecting',
      async ({ file, said }) => {
        const { connection } = await freshDatabase();
        const caFile = file();

        expect(
          await readServer(
            named(settingsOf(connection, { mode: 'verify-full', chosen: false, caFile }))
          )
        ).toEqual({
          problem: { what: say`${asKey('ca-key')} names ${asPath(caFile)}, which ${said}` }
        });
      }
    );

    // The neutral words start the phrase, in lowercase like any other
    test('says a certificate authority file that is missing in neutral words when no names are given', async () => {
      const { connection } = await freshDatabase();
      const caFile = join(tempFolder(), 'none.pem');

      expect(
        await readServer(settingsOf(connection, { mode: 'verify-full', chosen: false, caFile }))
      ).toEqual({
        problem: {
          what: say`the certificate authority's file names ${asPath(caFile)}, which doesn't exist`
        }
      });
    });
  },
  { tls: true, versions: 'every' }
);

// What needs no server of the run's: a stand-in, or a port nothing listens on
describe("readServer, without the run's server", () => {
  // The settings of a server at 127.0.0.1 and the port given, with the TLS mode given
  const at = (port: number, tls: TlsSettings): Settings => ({
    host: '127.0.0.1',
    port,
    database: 'app',
    user: 'app',
    password: 'secret',
    tls,
    channelBinding: 'prefer',
    ignored: [],
    limits: { connect: 10_000, query: 10_000 },
    names: NAMES
  });

  test('says a server without TLS, asked for it, to turn it on', async () => {
    const server = await standInServer();

    expect(await readServer(at(server.port, { mode: 'verify-full', chosen: true }))).toEqual({
      problem: {
        what: [
          `127.0.0.1:${server.port} doesn't encrypt connections, and bfloo asks for TLS by default`
        ],
        next: say`turn TLS on at the server, or, if the network between is yours, set ${asKey('mode-key')} to disable`
      }
    });
  });

  test('says a port nothing listens on refused the connection', async () => {
    const port = await closedPort();

    expect(await readServer(at(port, { mode: 'disable', chosen: true }))).toEqual({
      problem: {
        what: [`127.0.0.1:${port} refused the connection`],
        next: ['start PostgreSQL there, or check the host and port'],
        code: 'ECONNREFUSED'
      }
    });
  });
});
