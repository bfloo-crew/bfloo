// Test only: the settings of a test's database and a closed port, for the specs and test-only
// files that reach the run's PostgreSQL (connection/session.integration.spec.ts, and other
// packages' specs and fixtures, which import it as `@bfloo/database/test/postgres.fixtures`)

import { onTestFinished } from 'bun:test';
import { createConnection, createServer, type Socket } from 'node:net';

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
 * A port nothing listens on, kept for the test that is running: the local port of a connection the
 * test holds open to a listener of its own, so that, as far as the system keeps it, no other
 * process of the run is given it for a listener (spec files run in several worker processes at
 * once, as of 2026-11-21) and no connection to it is accepted. Everything is closed when the test
 * ends. It is best effort, not a guarantee: a process that binds exactly this port by number as a
 * listener would get it, which no spec does, and on Linux a local port held by an established
 * socket can still be handed out for a connection to a different remote address. The risk is a
 * spec that finds something listening on the port.
 *
 * @returns The port, on 127.0.0.1.
 * @throws {Error} When the listener has no TCP address, or the connection no local port.
 */
export async function closedPort(): Promise<number> {
  // 1. A listener on a port the system picks, hearing and dropping what its connections say
  const sockets = new Set<Socket>();
  const listener = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
  });
  await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
  const address = listener.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('The listener had no TCP address.');
  }

  // 2. A connection to it, whose local port the system picks and keeps while the connection lasts
  const client = createConnection({ host: '127.0.0.1', port: address.port });
  client.on('error', () => {});
  await new Promise<void>((done) => client.once('connect', () => done()));

  // 3. Everything closed when the test ends; the clean-up is the test's, as the port is
  onTestFinished(async () => {
    client.destroy();
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((done) => listener.close(() => done()));
  });

  // 4. The connection's own port: no listener has it, so connecting to it is refused
  if (client.localPort === undefined) {
    throw new Error('The connection had no local port.');
  }
  return client.localPort;
}
