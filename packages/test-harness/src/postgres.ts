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
  makePassword,
  POSTGRES_MAJORS,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  type PostgresMajor,
  postgresMajorOf,
  type PostgresServer,
  PRIMARY_MAJOR,
  requireHarness,
  type ServerTls,
  SKIP_LOG_VARIABLE,
  TEST_ROLE_PREFIX,
  TLS_ONLY_GROUP,
  TLS_SKIPPED_VARIABLE,
  versionSuffixOf,
  WAITING_LOG_VARIABLE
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

  // 4. Its description read as JSON, every field (its major among them) and its TLS checked, as it
  // comes from outside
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
  // A number only: the text `'17'` names a major for a variable, not in the server's JSON
  const major =
    'major' in parsed && typeof parsed.major === 'number'
      ? postgresMajorOf(parsed.major)
      : undefined;
  if (major === undefined) {
    return { problem: `${POSTGRES_VARIABLE} doesn't describe a server's major: ${server}` };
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
    major,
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
  /**
   * Which servers it runs on. Left out: only the one of the primary major (`PRIMARY_MAJOR`), where
   * a run of several majors skips it on the others without a word (it is no missing-Docker
   * skip, and nothing lists it). `'every'`: every server the run starts, one for each major it
   * takes, and the suite's title ends with ` (PostgreSQL <major>)`, so a failure names its version.
   * Use it for a suite whose result can depend on the version, and no other: a suite that runs on
   * every major costs a pass for its file. A pass on another major than the primary runs only the
   * tests of the suites whose title carries its version (the test script gives it a name pattern),
   * so the file's other suites, plain `describe`s and `describePostgres` suites alike, run on the
   * primary only.
   */
  versions?: 'every';
  /**
   * Why a suite declared `versions: 'every'` can't run on every major yet: a `TODO(scope): …`
   * text. The suite then runs on the primary major only, and on every other it is skipped and
   * written to the log of waiting suites, which the test script lists once at the end of the run,
   * apart from the suites skipped for want of Docker. A suite that gives it without
   * `versions: 'every'`, or with a text that doesn't start with `TODO(`, fails.
   */
  waits?: string;
  /**
   * The first major a suite declared `versions: 'every'` runs on: one of {@link POSTGRES_MAJORS}.
   * On every older server the suite is skipped without a word (it is no missing-Docker skip, and
   * not a waiting suite: nothing lists it), under the same title as on the others, which ends with
   * its version. Use it for a suite that states what a feature does that only that major and later
   * ones have. A suite that gives it without `versions: 'every'`, with `waits`, or with a number
   * that is none of the harness's majors, fails.
   */
  from?: PostgresMajor;
}

// What a suite declared wrongly is told: the options it gave that can't go together
function optionsProblem(options: PostgresSuiteOptions): string | undefined {
  // 1. `waits` belongs to a suite for every major: on any other it would wait for nothing
  if (options.waits !== undefined && options.versions !== 'every') {
    return "describePostgres(…, { waits }) needs versions: 'every': only a suite for every major can wait to run on all of them.";
  }

  // 2. Its text is a TODO with a scope, as every deferred work is written here
  if (options.waits !== undefined && !options.waits.startsWith('TODO(')) {
    return `describePostgres(…, { waits }) must start with TODO(scope): it was ${JSON.stringify(options.waits)}.`;
  }

  // 3. `from` belongs to a suite for every major: on any other it would name a major for nothing
  if (options.from !== undefined && options.versions !== 'every') {
    return "describePostgres(…, { from }) needs versions: 'every': only a suite for every major can start from one.";
  }

  // 4. Its major is one the harness runs, checked at runtime too, as a caller in plain JavaScript
  // is not held by the type
  if (options.from !== undefined && postgresMajorOf(options.from) === undefined) {
    return `describePostgres(…, { from }) must be one of ${POSTGRES_MAJORS.join(', ')}: it was ${JSON.stringify(options.from)}.`;
  }

  // 5. `from` and `waits` never meet: a waiting suite runs on the primary major only, so one that
  // also starts from a later major would run nowhere
  if (options.from !== undefined && options.waits !== undefined) {
    return "describePostgres(…, { from }) can't go with { waits }: a suite that starts from a major states what that feature does, and a waiting one runs on the primary major only.";
  }
  return undefined;
}

// A suite that is one failing test, for a run set up or a suite declared wrong, so it can't pass
// as one that was skipped. A suite for every major carries every major's suffix, so no pass's name
// pattern drops it: the major of the server is unknown where it fails, and a pass that filtered it
// out would match no test and go green
function failingSuite(name: string, title: string, message: string, every: boolean): void {
  // The suite's title: the name, with every major's suffix for a suite for every major
  const suites = every ? `${name} ${POSTGRES_MAJORS.map(versionSuffixOf).join(' ')}` : name;
  describe(suites, () => {
    test(title, () => {
      throw new Error(message);
    });
  });
}

/**
 * Declares the suite of a spec that needs PostgreSQL, in place of `describe`. Run by the test
 * script, its tests run against the server the script started for the package. When Docker isn't
 * there locally, they are skipped, and the test script lists the suite after the run; so is a
 * suite that asks for TLS when openssl isn't there. Run by a bare `bun test`, the suite holds one
 * failing test that says to run the test script instead, so a run that never started PostgreSQL
 * can't pass as one that skipped it.
 *
 * A run may take several PostgreSQL majors, one server and one pass of the script each. A suite
 * runs on the server of the primary major only, unless it is declared `versions: 'every'`: then it
 * runs on every server, under a title that ends with its version (` (PostgreSQL 17)`). On any other
 * server a suite without it is skipped, and written nowhere. A suite that is `versions: 'every'`
 * and has `waits` runs on the primary major's server only, and on any other is skipped and logged
 * as waiting. A suite that is `versions: 'every'` and has `from` runs on the servers of that major
 * and later ones, and on an older one is skipped, written nowhere.
 *
 * @param name - The suite's name, as `describe` takes it.
 * @param body - The suite's tests, as `describe` takes them.
 * @param options - Whether the suite needs TLS, which servers it runs on, why it waits, and the
 *   first major it runs on.
 */
export function describePostgres(
  name: string,
  body: () => void,
  options: PostgresSuiteOptions = {}
): void {
  // 1. Options that can't go together: the suite is one failing test saying so
  const wrong = optionsProblem(options);
  if (wrong !== undefined) {
    failingSuite(name, 'is declared with options that fit', wrong, options.versions === 'every');
    return;
  }

  // 2. A server that can't be used: the suite is one failing test saying why
  const found = serverFor('describePostgres', options.tls === true);
  if ('problem' in found) {
    failingSuite(
      name,
      'needs PostgreSQL from the test script',
      found.problem,
      options.versions === 'every'
    );
    return;
  }

  // 3. No server here: the suite skipped, and logged for the script to list after the run
  const file = relative(process.cwd(), Bun.main);
  if ('skipped' in found) {
    const log = process.env[SKIP_LOG_VARIABLE];
    if (log !== undefined) {
      appendFileSync(log, `${file} > ${name}\n`);
    }
    describe.skip(name, body);
    return;
  }

  // 4. A suite for the primary major only, on another major's server: skipped without a word
  if (options.versions !== 'every') {
    if (found.major === PRIMARY_MAJOR) {
      describe(name, body);
    } else {
      describe.skip(name, body);
    }
    return;
  }

  // 5. A suite for every major, under a title that names its version. One that starts from a major
  // is skipped on an older server, logged nowhere
  const title = `${name} ${versionSuffixOf(found.major)}`;
  if (options.from !== undefined && found.major < options.from) {
    describe.skip(title, body);
    return;
  }

  // 6. One that waits runs on the primary major only, and is logged as waiting on any other
  if (options.waits === undefined || found.major === PRIMARY_MAJOR) {
    describe(title, body);
    return;
  }
  const waiting = process.env[WAITING_LOG_VARIABLE];
  if (waiting !== undefined) {
    appendFileSync(waiting, `${file} > ${name}: ${options.waits}\n`);
  }
  describe.skip(title, body);
}

/**
 * Picks the value a test expects of the server it runs on, for an expected text that differs by
 * PostgreSQL major. It names every major, so a major added later fails to type-check until each
 * use says what it expects there.
 *
 * @typeParam T - What the test expects.
 * @param connection - How the test reaches its database, from {@link freshDatabase}.
 * @param values - The expected value for each major.
 * @returns The value for the major the test's server runs.
 */
export function forMajor<T>(
  connection: Pick<PostgresServer, 'major'>,
  values: Record<PostgresMajor, T>
): T {
  return values[connection.major];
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
 * A role of the kind `tls_only` is made a member of the group {@link TLS_ONLY_GROUP}, which the
 * run's server refuses without TLS, on every major. The container makes the group once, when it
 * starts with TLS, so the role is a plain one where the run had no openssl (a suite that needs the
 * refusal asks for TLS, `describePostgres(…, { tls: true })`).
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

  // 2. The role, under a name no other test holds, with a password made for it, and a member of the
  // group the server refuses without TLS when it is that kind and the server has TLS (the group
  // exists only then). Dropping the role drops its membership with it
  const user = `${TEST_ROLE_PREFIX}${kind}_${randomUUID().replaceAll('-', '')}`;
  const password = makePassword();
  const group =
    kind === 'tls_only' && connection.tls !== undefined ? ` IN ROLE "${TLS_ONLY_GROUP}"` : '';
  await sql.query(
    `CREATE ROLE "${user}" LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE${group}`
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
 * @param options - What the database must be; left out: the server's own defaults.
 * @param options.encoding - The encoding it is in, such as `LATIN1` (as of 2026-12-11): made from
 * `template0` with the libc provider and the locale `C`, which the pinned images accept for an
 * encoding that is not UTF8 (`CREATE DATABASE` refuses `en_US.utf8` with `LATIN1`); left out: the
 * server's own, UTF8.
 * @returns The database: how to reach it, and the harness's own connection to it.
 * @throws {Error} When no test is running, as in a `beforeAll`; when the run bypassed the test
 * script; when it started no PostgreSQL; or what `pg` throws when the server refuses to create the
 * database or to connect.
 */
export async function freshDatabase(options: { encoding?: string } = {}): Promise<TestDatabase> {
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

  // 5. The database made, in the encoding asked for when one is (from `template0`, the only
  // template that may be made in another encoding than its own, with the libc provider, as a
  // template under ICU or the builtin provider refuses some encodings), and the harness's
  // connection opened to it
  await asSuperuser(found, (client) =>
    client.query(
      options.encoding === undefined
        ? `CREATE DATABASE "${database}"`
        : `CREATE DATABASE "${database}" TEMPLATE template0 LOCALE_PROVIDER libc ENCODING ${client.escapeLiteral(options.encoding)} LC_COLLATE 'C' LC_CTYPE 'C'`
    )
  );
  await sql.connect();
  return { connection: { ...found, database }, sql };
}
