// The run's TLS: the certificates openssl makes and what they are for, the server taking TLS with
// them and refusing a `tls_only_` role without, and an openssl that fails or isn't there

import { describe, expect, onTestFinished, test } from 'bun:test';
import { createPrivateKey, randomUUID, X509Certificate } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client, type ClientConfig } from 'pg';

import {
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  serverTls
} from '../postgres.ts';
import { runProcess } from '../process.ts';
import { tempFolder } from '../temp-folder.ts';
import { makeCertificates } from './tls.ts';

// The module under test, for a process of its own to import
const TLS_MODULE = join(import.meta.dirname, 'tls.ts');

// A day, in milliseconds
const DAY = 24 * 60 * 60 * 1000;

// A folder for a PATH, holding an openssl that runs the given shell script, or none
function bin(openssl?: string): string {
  const folder = tempFolder();
  if (openssl !== undefined) {
    writeFileSync(join(folder, 'openssl'), `#!/bin/sh\n${openssl}`, { mode: 0o755 });
  }
  return folder;
}

// An openssl that answers `version` and fails every other command, saying so, as a broken one
const BROKEN = '[ "$1" = version ] && exit 0\necho "unable to load the key" >&2\nexit 1\n';

// Runs JavaScript that has the module under test as `tls` in a process of its own, with the PATH
// given, as this process's own PATH, through which openssl is found, can't change. The code reads anything else
// it needs from the environment given, never from text pasted into it
function withPath(path: string, code: string, env: Record<string, string> = {}) {
  return runProcess(
    [
      process.execPath,
      '--no-env-file',
      '-e',
      `const tls = await import(process.env.TLS_MODULE);\n${code}`
    ],
    { cwd: tempFolder(), env: { ...env, PATH: path, TLS_MODULE }, timeout: 10_000 }
  );
}

// Whether a connection to the test's database, made with the settings given, is encrypted. The
// connection is closed before this returns
async function encrypted(connection: DatabaseConnection, settings: ClientConfig) {
  // Connected with the settings, the server asked about its own session, then closed
  const client = new Client({ ...connection, ...settings });
  try {
    await client.connect();
    const { rows } = await client.query<{ ssl: boolean }>(
      'SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()'
    );
    return rows[0]?.ssl;
  } finally {
    await client.end();
  }
}

// What the server answers a connection to the test's database, made with the settings given,
// that it refuses; undefined when it takes it, which is then closed
async function refusal(connection: DatabaseConnection, settings: ClientConfig) {
  const client = new Client({ ...connection, ...settings });
  client.on('error', () => {});
  const failure = await client.connect().then(
    () => undefined,
    (error: unknown) => error
  );
  await client.end();
  return failure;
}

// A login role of the test's own that the server takes over TLS only, by its name. It is
// dropped when the test ends, after the test's database, the last thing it could connect to
async function tlsOnlyRole(connection: DatabaseConnection, sql: Client) {
  // The role, under a name no other test holds, with a password made for it
  const user = `tls_only_${randomUUID().replaceAll('-', '')}`;
  const password = randomUUID();
  await sql.query(`CREATE ROLE "${user}" LOGIN PASSWORD '${password}'`);

  // Dropped when the test ends, from the server's own database, as roles outlive a database
  onTestFinished(async () => {
    const client = new Client({ ...connection, database: 'postgres' });
    client.on('error', () => {});
    try {
      await client.connect();
      await client.query(`DROP ROLE "${user}"`);
    } finally {
      await client.end();
    }
  });
  return { user, password };
}

// openssl and the server's TLS, skipped where the run has no openssl
describePostgres(
  'TLS',
  () => {
    describe('makeCertificates', () => {
      test('makes a certificate for localhost and 127.0.0.1, signed by the authority', () => {
        const made = makeCertificates(tempFolder());
        const authority = new X509Certificate(made.authority);
        const server = new X509Certificate(made.serverCertificate);

        expect({
          names: server.subjectAltName,
          serverIsAuthority: server.ca,
          authorityIsAuthority: authority.ca,
          issued: server.checkIssued(authority),
          signed: server.verify(authority.publicKey),
          keyFits: server.checkPrivateKey(createPrivateKey(made.serverKey)),
          days: (Date.parse(server.validTo) - Date.parse(server.validFrom)) / DAY
        }).toEqual({
          names: 'DNS:localhost, IP Address:127.0.0.1',
          serverIsAuthority: false,
          authorityIsAuthority: true,
          issued: true,
          signed: true,
          keyFits: true,
          days: 2
        });
      });

      test("makes another authority, which didn't sign the server's certificate", () => {
        const made = makeCertificates(tempFolder());
        const other = new X509Certificate(made.otherAuthority);
        const server = new X509Certificate(made.serverCertificate);

        expect({
          otherIsAuthority: other.ca,
          issued: server.checkIssued(other),
          signed: server.verify(other.publicKey)
        }).toEqual({ otherIsAuthority: true, issued: false, signed: false });
      });

      test('makes a certificate for the same names, signed by the authority, valid only on 1 January 2020', () => {
        const made = makeCertificates(tempFolder());
        const authority = new X509Certificate(made.authority);
        const expired = new X509Certificate(made.expiredCertificate);

        expect({
          names: expired.subjectAltName,
          isAuthority: expired.ca,
          issued: expired.checkIssued(authority),
          signed: expired.verify(authority.publicKey),
          keyFits: expired.checkPrivateKey(createPrivateKey(made.expiredKey)),
          ownKey: made.expiredKey !== made.serverKey,
          from: new Date(expired.validFrom).toISOString(),
          until: new Date(expired.validTo).toISOString()
        }).toEqual({
          names: 'DNS:localhost, IP Address:127.0.0.1',
          isAuthority: false,
          issued: true,
          signed: true,
          keyFits: true,
          ownKey: true,
          from: '2020-01-01T00:00:00.000Z',
          until: '2020-01-02T00:00:00.000Z'
        });
      });

      // LibreSSL, macOS's /usr/bin/openssl, fails every command on a broken config, where
      // OpenSSL 3 passes it over (as of 2026-10-18): one a developer set must never reach it
      test("makes the certificates whatever config a developer's OPENSSL_CONF names", async () => {
        const broken = join(tempFolder(), 'broken.cnf');
        writeFileSync(broken, '[broken\n');

        const run = await withPath(
          '/usr/bin:/bin',
          "tls.makeCertificates(process.env.PARENT); console.log('made');",
          { PARENT: tempFolder(), OPENSSL_CONF: broken }
        );

        expect(run.stdout).toBe('made\n');
      });

      test('leaves no file behind, the key included', () => {
        const parent = tempFolder();

        makeCertificates(parent);

        expect(readdirSync(parent)).toEqual([]);
      });
    });

    describe('the server', () => {
      // The server is on 127.0.0.1 alone, so the name localhost is asked of TLS by `servername`
      // rather than reached through DNS, which may give ::1 first: pg names no server to TLS
      // for an address, and its own for a host name
      test.each([
        { name: '127.0.0.1', ssl: {} },
        { name: 'localhost', ssl: { servername: 'localhost' } }
      ])(
        'encrypts a connection checked against its authority, for the name $name',
        async ({ ssl }) => {
          const { connection } = await freshDatabase();
          const { authority } = serverTls(connection);

          expect(await encrypted(connection, { ssl: { ...ssl, ca: authority } })).toBe(true);
        }
      );

      test('refuses a connection checked against another authority', async () => {
        const { connection } = await freshDatabase();
        const { otherAuthority } = serverTls(connection);

        expect(await refusal(connection, { ssl: { ca: otherAuthority } })).toMatchObject({
          code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
        });
      });

      test('takes the superuser without TLS, as the harness connects', async () => {
        const { connection } = await freshDatabase();

        expect(await encrypted(connection, { ssl: false })).toBe(false);
      });

      test('refuses a tls_only_ role without TLS', async () => {
        const { connection, sql } = await freshDatabase();
        const role = await tlsOnlyRole(connection, sql);

        expect(await refusal(connection, { ...role, ssl: false })).toMatchObject({
          code: '28000'
        });
      });

      test('takes a tls_only_ role over TLS', async () => {
        const { connection, sql } = await freshDatabase();
        const role = await tlsOnlyRole(connection, sql);
        const { authority } = serverTls(connection);

        expect(await encrypted(connection, { ...role, ssl: { ca: authority } })).toBe(true);
      });
    });

    describe('serverTls', () => {
      // The expired certificate's key is the one a spec may see, as a stand-in shows it: every key
      // found is that one, so the server's own never reaches a spec
      test("gives the authorities, the names and the expired certificate, and never the server's key", async () => {
        const { connection } = await freshDatabase();
        const { expired } = serverTls(connection);
        // Every private key in a text, JSON's escaped line breaks read as line breaks
        const keysIn = (text: string) =>
          text
            .replaceAll('\\n', '\n')
            .match(/-----BEGIN [A-Z ]*PRIVATE KEY-----[^-]+-----END [A-Z ]*PRIVATE KEY-----/g) ??
          [];

        expect({
          fields: Object.keys(serverTls(connection)).sort(),
          names: serverTls(connection).names,
          keysInConnection: keysIn(JSON.stringify(connection)),
          keysInEnvironment: Object.values(process.env).flatMap((value) => keysIn(value ?? ''))
        }).toEqual({
          fields: ['authority', 'expired', 'names', 'otherAuthority'],
          names: ['localhost', '127.0.0.1'],
          keysInConnection: [expired.key.trim()],
          keysInEnvironment: [expired.key.trim()]
        });
      });

      test('throws for a connection without TLS, saying how to ask for it', async () => {
        const { connection } = await freshDatabase();
        const { tls: _, ...plain } = connection;

        expect(() => serverTls(plain)).toThrow(
          new Error(
            "The test's server has no TLS: declare its suite with describePostgres(…, { tls: true }), which is skipped where the run has no openssl."
          )
        );
      });
    });
  },
  { tls: true }
);

describe('makeCertificates, with an openssl that fails', () => {
  test('throws what openssl said, and leaves no file behind', async () => {
    const parent = tempFolder();

    const run = await withPath(
      bin(BROKEN),
      'try { tls.makeCertificates(process.env.PARENT); } catch (error) { console.log(String(error)); }',
      { PARENT: parent }
    );

    expect({ said: run.stdout, left: readdirSync(parent) }).toEqual({
      said: 'Error: openssl ecparam failed: unable to load the key\n',
      left: []
    });
  });

  test('says how it ended when it said nothing', async () => {
    const run = await withPath(
      bin('[ "$1" = version ] && exit 0\nexit 3\n'),
      'try { tls.makeCertificates(process.env.PARENT); } catch (error) { console.log(String(error)); }',
      { PARENT: tempFolder() }
    );

    expect(run.stdout).toBe('Error: openssl ecparam failed: it exited with code 3\n');
  });
});

describe('opensslProblem', () => {
  test.each([
    { situation: 'no openssl on the PATH', problem: "openssl isn't installed", openssl: undefined },
    { situation: 'an openssl that fails', problem: "openssl doesn't run", openssl: 'exit 1\n' }
  ])('says "$problem" for $situation', async ({ problem, openssl }) => {
    const run = await withPath(bin(openssl), 'console.log(tls.opensslProblem());');

    expect(run.stdout).toBe(`${problem}\n`);
  });

  test('finds nothing wrong with an openssl that answers', async () => {
    const run = await withPath(bin(BROKEN), 'console.log(tls.opensslProblem());');

    expect(run.stdout).toBe('undefined\n');
  });
});
