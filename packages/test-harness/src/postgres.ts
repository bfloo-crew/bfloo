// Test only: PostgreSQL for the integration specs: the suites that need it, and a database of its
// own for each test (docs/testing/integration.md)

import { describe, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';
import { Client } from 'pg';

import { eventually } from './eventually.ts';
import {
  harnessProblem,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  type PostgresServer,
  requireHarness,
  type ServerTls,
  SKIP_LOG_VARIABLE,
  TEST_ROLE_PREFIX,
  TLS_SKIPPED_VARIABLE
} from './harness-env.ts';
import { requireTest } from './test-state.ts';

/** How to reach a test's database: the server the test script started, and the database. */
export interface DatabaseConnection extends PostgresServer {
  /** The database's name, made for the test. */
  database: string;
}

/** A database made for one test by {@link freshDatabase}. */
export interface TestDatabase {
  /** How to reach it, as the code under test is given it. */
  connection: DatabaseConnection;
  /**
   * The harness's own connection to it, as the superuser, open: the test arranges the database and
   * reads effects back through it. The harness closes it when the test ends.
   */
  sql: Client;
}

// The server the test script started, or why there is none to use
function postgres(helper: string): PostgresServer | { problem: string } | { skipped: string } {
  // 1. Only under the test script
  const problem = harnessProblem(helper);
  if (problem !== undefined) {
    return { problem };
  }

  // 2. None, with why, where the script started none locally
  const skipped = process.env[POSTGRES_SKIPPED_VARIABLE];
  if (skipped !== undefined) {
    return { skipped };
  }

  // 3. The server the script described, which a package whose specs need it always has
  const server = process.env[POSTGRES_VARIABLE];
  if (server === undefined) {
    return {
      problem: `${helper}() found no PostgreSQL: the test script starts it for a package whose specs, *.fixtures.ts files or src/test/ files call describePostgres(…).`
    };
  }

  // 4. Its description read as JSON, every field and its TLS checked, as it comes from outside
  let parsed: unknown;
  try {
    parsed = JSON.parse(server);
  } catch {
    parsed = undefined;
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('host' in parsed && typeof parsed.host === 'string') ||
    !('port' in parsed && typeof parsed.port === 'number') ||
    !('user' in parsed && typeof parsed.user === 'string') ||
    !('password' in parsed && typeof parsed.password === 'string')
  ) {
    return { problem: `${POSTGRES_VARIABLE} doesn't describe a server: ${server}` };
  }
  const tls = 'tls' in parsed ? parsed.tls : undefined;
  if (tls !== undefined && !isServerTls(tls)) {
    return { problem: `${POSTGRES_VARIABLE} doesn't describe a server's TLS: ${server}` };
  }
  return {
    host: parsed.host,
    port: parsed.port,
    user: parsed.user,
    password: parsed.password,
    ...(tls === undefined ? {} : { tls })
  };
}

// Whether a value is a server's TLS, as the test script describes it
function isServerTls(value: unknown): value is ServerTls {
  return (
    typeof value === 'object' &&
    value !== null &&
    'authority' in value &&
    typeof value.authority === 'string' &&
    'otherAuthority' in value &&
    typeof value.otherAuthority === 'string' &&
    'names' in value &&
    Array.isArray(value.names) &&
    value.names.every((name) => typeof name === 'string') &&
    'expired' in value &&
    typeof value.expired === 'object' &&
    value.expired !== null &&
    'certificate' in value.expired &&
    typeof value.expired.certificate === 'string' &&
    'key' in value.expired &&
    typeof value.expired.key === 'string'
  );
}

// The server a suite runs against, or why it can't. A suite that needs TLS is skipped where the
// run had no openssl to make its certificates; given a server without TLS for any other reason,
// it fails, so a run set up wrong can't pass as one that skipped it
function serverFor(
  helper: string,
  tls: boolean
): PostgresServer | { problem: string } | { skipped: string } {
  // A suite without TLS, no server to use, or a server with TLS: what was found stands
  const found = postgres(helper);
  if (!tls || 'problem' in found || 'skipped' in found || found.tls !== undefined) {
    return found;
  }

  // A TLS suite against a server without it: skipped where the script said why, failed otherwise
  const skipped = process.env[TLS_SKIPPED_VARIABLE];
  return skipped === undefined
    ? {
        problem: `${helper}(…, { tls: true }) found a PostgreSQL without TLS: the test script starts it with TLS whenever openssl runs.`
      }
    : { skipped };
}

/** How a suite of {@link describePostgres} uses the server. */
export interface PostgresSuiteOptions {
  /**
   * Whether its tests need the server's TLS: then, where the run had no openssl to make the
   * certificates, the suite is skipped and listed. Left out: `false`.
   */
  tls?: boolean;
}

/**
 * Declares the suite of a spec that needs PostgreSQL, in place of `describe`. Run by the test
 * script, its tests run against the server the script started for the package. When Docker isn't
 * there locally, they are skipped, and the test script lists the suite after the run; so is a
 * suite that asks for TLS when openssl isn't there. Run by a bare `bun test`, the suite holds one
 * failing test that says to run the test script instead, so a run that never started PostgreSQL
 * can't pass as one that skipped it.
 *
 * @param name - The suite's name, as `describe` takes it.
 * @param body - The suite's tests, as `describe` takes them.
 * @param options - Whether the suite needs TLS.
 */
export function describePostgres(
  name: string,
  body: () => void,
  options: PostgresSuiteOptions = {}
): void {
  // 1. A server that can't be used: the suite is one failing test saying why
  const found = serverFor('describePostgres', options.tls === true);
  if ('problem' in found) {
    describe(name, () => {
      test('needs PostgreSQL from the test script', () => {
        throw new Error(found.problem);
      });
    });
    return;
  }

  // 2. No server here: the suite skipped, and logged for the script to list after the run
  if ('skipped' in found) {
    const log = process.env[SKIP_LOG_VARIABLE];
    if (log !== undefined) {
      appendFileSync(log, `${relative(process.cwd(), Bun.main)} > ${name}\n`);
    }
    describe.skip(name, body);
    return;
  }

  // 3. A server to run against: the suite as written
  describe(name, body);
}

/**
 * Gives what a test checks its server's TLS against, in a suite declared with
 * `describePostgres(…, { tls: true })`.
 *
 * @param connection - How the test reaches its database, from {@link freshDatabase}.
 * @returns The server's certificate authority, another authority, the names it is for, and the
 * expired certificate with its own key (`ExpiredCertificate`), for a stand-in to show.
 * @throws {Error} When the server has no TLS, as in a suite that doesn't ask for it.
 */
export function serverTls(connection: DatabaseConnection): ServerTls {
  if (connection.tls === undefined) {
    throw new Error(
      "The test's server has no TLS: declare its suite with describePostgres(…, { tls: true }), which is skipped where the run has no openssl."
    );
  }
  return connection.tls;
}

// Runs `work` with a connection as the superuser to the server's own `postgres` database
async function asSuperuser(server: PostgresServer, work: (client: Client) => Promise<unknown>) {
  // Connected, worked with, and closed whatever the work did; its `error` events heard, for the
  // reason freshDatabase gives
  const client = new Client({ ...server, database: 'postgres' });
  client.on('error', () => {});
  try {
    await client.connect();
    await work(client);
  } finally {
    await client.end();
  }
}

// How long a closed session may take to leave the server before it counts as left open, in
// milliseconds (as of 2026-11-21): ten seconds, not one, as the server's backend of a closed
// connection exits late when a dozen workers keep the machine busy. It is polled, so a quick exit
// costs no more than before; only a connection really left open waits it all
const SESSION_WAIT = 10_000;

// What a test is told when a connection to its database was left open
const LEFT_OPEN =
  "A connection to the test's database was still open when the test ended: the code under test, or the test, left one behind.";

// Throws while a session other than the asker's is on the database
async function refuseOtherSessions(client: Client, database: string): Promise<void> {
  const { rows } = await client.query<{ sessions: number }>(
    // Client sessions only: one of the server's own workers, such as autovacuum, may visit it
    "SELECT count(*)::int AS sessions FROM pg_stat_activity WHERE datname = $1 AND backend_type = 'client backend' AND pid <> pg_backend_pid()",
    [database]
  );

  // Any such session is one left open
  if (rows[0]?.sessions !== 0) {
    throw new Error(LEFT_OPEN);
  }
}

// What a role's kind may be: it is written into the SQL that creates and drops the role, so only
// lowercase letters and `_`
const ROLE_KIND = /^[a-z_]+$/;

/**
 * Makes a login role for the test that is running, not a superuser and with no right to create a
 * database or a role, named {@link TEST_ROLE_PREFIX}, the kind and a random part, and drops it when
 * the test ends, after the test's database (roles outlive a database). Called in a test, after
 * {@link freshDatabase}.
 *
 * A role named `bfloo_test_tls_only_…` is refused without TLS by the run's server.
 *
 * @param connection - How the test reaches its database, from {@link freshDatabase}.
 * @param sql - The harness's connection to it, from {@link freshDatabase}.
 * @param kind - What the role is for, such as `app` or `reader`: a word of lowercase letters and
 * `_`, which the name carries after the prefix.
 * @returns The role's name and the password made for it.
 * @throws {Error} When no test is running, when the kind is anything but lowercase letters and
 * `_`, or what `pg` throws when the server refuses to create the role.
 */
export async function testRole(
  connection: DatabaseConnection,
  sql: Client,
  kind: string
): Promise<{ user: string; password: string }> {
  // 1. Only inside a test, which owns it, and only a kind that is safe in the statement's name
  requireTest('testRole', 'a role');
  if (!ROLE_KIND.test(kind)) {
    throw new Error(
      `testRole's kind must be lowercase letters and _, such as app: it was ${JSON.stringify(kind)}.`
    );
  }

  // 2. The role, under a name no other test holds, with a password made for it
  const user = `${TEST_ROLE_PREFIX}${kind}_${randomUUID().replaceAll('-', '')}`;
  const password = randomUUID();
  await sql.query(
    `CREATE ROLE "${user}" LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE`
  );

  // 3. Dropped when the test ends, from the server's own database, once its database is gone
  onTestFinished(async () => {
    await asSuperuser(connection, (client) => client.query(`DROP ROLE "${user}"`));
  });
  return { user, password };
}

/**
 * Makes an empty database for the test that is running, on the server the test script started,
 * and drops it when the test ends, passed or failed, after the test's own `afterEach`. Called in a
 * test inside {@link describePostgres}, or in its `beforeEach`.
 *
 * The drop fails the test while any other connection to the database is still open, so a session
 * the code under test leaves behind is caught. The test arranges and reads back through `sql`,
 * which the harness closes first; a connection the test opens itself, it closes in the test (an
 * `onTestFinished` callback registered after this call runs after the drop). When Bun skips the
 * test's `onTestFinished` callbacks, as it does after an `afterEach` that throws, the database
 * stays until the run's container goes.
 *
 * @returns The database: how to reach it, and the harness's own connection to it.
 * @throws {Error} When no test is running, as in a `beforeAll`; when the run bypassed the test
 * script; when it started no PostgreSQL; or what `pg` throws when the server refuses to create the
 * database or to connect.
 */
export async function freshDatabase(): Promise<TestDatabase> {
  // 1. Only under the test script, inside a test, with a server to make it on
  requireHarness('freshDatabase');
  requireTest('freshDatabase', 'a database');
  const found = postgres('freshDatabase');
  if ('problem' in found || 'skipped' in found) {
    throw new Error(
      'problem' in found
        ? found.problem
        : `freshDatabase() has no PostgreSQL, skipped because ${found.skipped}: call it inside describePostgres(…).`
    );
  }

  // 2. A name no other test of the run can hold; the test itself never needs to know it
  const database = `test_${randomUUID().replaceAll('-', '')}`;

  // 3. The harness's own connection to it. An `error` event with no listener ends the process: a
  // test that ends its own session would take the whole run with it. Its queries fail all the same
  const sql = new Client({ ...found, database });
  sql.on('error', () => {});

  // 4. The drop, registered first so it runs whatever the test does: the harness's connection
  // closed, then the database dropped once no other session is on it
  onTestFinished(async () => {
    await sql.end();
    await asSuperuser(found, async (client) => {
      // A session just closed takes a moment to leave; one still there after SESSION_WAIT was left
      // open. DROP DATABASE would wait five seconds for it, past the time a test's clean-up has,
      // and the database stays until the run's container goes
      await eventually(() => refuseOtherSessions(client, database), {
        timeout: SESSION_WAIT,
        interval: 20
      });
      // IF EXISTS: when CREATE DATABASE failed, its error is the test's, and the only one
      await client.query(`DROP DATABASE IF EXISTS "${database}"`);
    });
  });

  // 5. The database made, and the harness's connection opened to it
  await asSuperuser(found, (client) => client.query(`CREATE DATABASE "${database}"`));
  await sql.connect();
  return { connection: { ...found, database }, sql };
}
