// Test only: the settings of a test's database, a closed port and a relay that cuts a connection,
// for the specs and test-only files that reach the run's PostgreSQL
// (connection/session.integration.spec.ts, connection/lock.integration.spec.ts,
// cutting-relay.integration.spec.ts,
// snapshot/read.integration.spec.ts, and other packages' specs and fixtures, which import it
// as `@bfloo/database/test/postgres.fixtures`)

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

/**
 * A relay in front of a test's database that closes the connection, with no word from the server,
 * the moment a client sends the text given, for the test that is running, closed when the test
 * ends. The server never says it ended anything (no `57P01`): the client finds the connection
 * gone, as when a network drops it, which `pg_terminate_backend` can't play, as the server then
 * says it. `cutOn` must arrive whole inside one message of the client, and the connection must be
 * plaintext (with TLS the text is encrypted and never matches).
 *
 * @param connection - The test's database, from `freshDatabase`.
 * @param cutOn - The text whose arrival in a client's message ends the connection, unsent;
 * `undefined` for a relay that cuts only when `cut` is called, for a client that sends nothing
 * more once it is connected.
 * @param delayMillis - How long each message waits, in either direction, before it is passed on:
 * a slow link, for a test of what a round trip costs; none by default.
 * @returns Where the relay listens: `127.0.0.1`, and a port the system picked, to give the
 * settings; `cut`, which ends every connection through the relay at once, in the same way; and
 * `silence`, which keeps every connection open at that moment and passes nothing more on them
 * either way, as a network that drops packets without ending the connection does (no client hears
 * an end, not even the end of a client that closes its side); connections made after it pass as
 * before.
 * @throws {Error} When the relay has no TCP address.
 */
export async function cuttingRelay(
  connection: DatabaseConnection,
  cutOn: string | undefined,
  delayMillis = 0
): Promise<{ host: string; port: number; cut: () => void; silence: () => void }> {
  // 1. Each client's connection joined to one to the database, what the client says watched for
  // the text, and every socket kept so the close can end them
  const sockets = new Set<Socket>();
  const quieters = new Set<() => void>();
  const relay = createServer({ allowHalfOpen: true }, (client) => {
    const upstream = createConnection({ host: connection.host, port: connection.port });
    // Whether this connection passes nothing more, set by `silence` for the connections open then
    let silent = false;
    quieters.add(() => {
      silent = true;
    });
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.on('error', () => {});
    }
    // A message passed on after the delay, each way alike so the order of messages holds
    const pass = (to: Socket, chunk: string | Uint8Array) => {
      if (silent) {
        return;
      }
      if (delayMillis === 0) {
        to.write(chunk);
      } else {
        setTimeout(() => to.write(chunk), delayMillis);
      }
    };
    client.on('data', (chunk) => {
      if (cutOn !== undefined && chunk.includes(cutOn)) {
        client.destroy();
        upstream.destroy();
        return;
      }
      pass(upstream, chunk);
    });
    // A client that ends its side is answered with an end of the relay's, unless the link is
    // silent: a network that drops everything never answers an end, so the client's socket stays
    // open until the client destroys it
    client.on('end', () => {
      if (!silent) {
        client.end();
        upstream.end();
      }
    });
    upstream.on('data', (chunk) => pass(client, chunk));
    upstream.on('close', () => client.destroy());
    client.on('close', () => upstream.destroy());
  });

  // 2. Closed when the test ends, its connections ended first, as a server closes only once none
  // is left
  const cut = () => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };
  onTestFinished(async () => {
    cut();
    await new Promise<void>((done) => relay.close(() => done()));
  });

  // 3. Listening on a port the system picks
  await new Promise<void>((done) => relay.listen(0, '127.0.0.1', done));
  const address = relay.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('The relay had no TCP address.');
  }
  return {
    host: '127.0.0.1',
    port: address.port,
    cut,
    silence: () => {
      for (const quiet of quieters) {
        quiet();
      }
    }
  };
}
