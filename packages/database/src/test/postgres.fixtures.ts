// Test only: the settings of a test's database and a closed port, for the specs and test-only
// files that reach the run's PostgreSQL (connection/session.integration.spec.ts, and other
// packages' specs and fixtures, which import it as `@bfloo/database/test/postgres.fixtures`)

import { createServer } from 'node:net';

import type { DatabaseConnection } from '@bfloo/test-harness';

import type { Limits, Settings } from '../connection/settings.ts';
import type { TlsSettings } from '../connection/tls.ts';

// The time limits of a test's connection, in milliseconds: generous for a database on this
// machine, so no test reaches them; a spec that tests a limit gives its own
const TEST_LIMITS: Limits = { connect: 10_000, query: 10_000 };

/**
 * The settings of a test's database, as the superuser unless a login is given.
 *
 * @param connection - The test's database, from `freshDatabase`.
 * @param tls - The TLS to use; none unless asked.
 * @param login - A user and password in place of the superuser's.
 * @returns The settings, with the channel binding at `prefer`, nothing ignored, ten seconds for
 * connecting and for each query.
 */
export function settingsOf(
  connection: DatabaseConnection,
  tls: TlsSettings = { mode: 'disable', chosen: false },
  login: { user?: string; password?: string } = {}
): Settings {
  return {
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: login.user ?? connection.user,
    password: login.password ?? connection.password,
    tls,
    channelBinding: 'prefer',
    ignored: [],
    limits: TEST_LIMITS
  };
}

/**
 * A port the system gave a listener, closed before it is given back, so nothing listens there.
 *
 * @returns The port, on 127.0.0.1.
 * @throws {Error} When the listener has no TCP address.
 */
export async function closedPort(): Promise<number> {
  // 1. A listener on a port the system picks
  const listener = createServer();
  await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
  const address = listener.address();

  // 2. The listener closed, so its port is free
  await new Promise<void>((done) => listener.close(() => done()));

  // 3. The port, or why there was none
  if (typeof address !== 'object' || address === null) {
    throw new Error('The listener had no TCP address.');
  }
  return address.port;
}
