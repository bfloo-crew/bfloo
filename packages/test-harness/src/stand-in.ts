// Test only: a stand-in for a PostgreSQL server, as far as its first step, for the specs of a
// server that won't encrypt, or shows an expired certificate, which the run's one real server
// can't play (docs/testing/integration.md, "TLS")

import { onTestFinished } from 'bun:test';
import { createServer, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';

import { requireTest } from './test-state.ts';

// What a client sends first to ask for TLS: eight bytes, its length, then PostgreSQL's code for
// the request, 80877103 (PostgreSQL's docs, "Message Formats", SSLRequest)
const TLS_REQUEST = { length: 8, code: 80_877_103 };

// Answers one client's first message: `N` to refuse TLS, or `S`, then the TLS handshake showing
// the certificate given; anything but a request for TLS ends the connection
function answer(socket: Socket, shows: { certificate: string; key: string } | undefined) {
  // 1. The first eight bytes, which may come in pieces. No spec splits them: over TCP a split
  // can't be made to arrive so without a pause, which a test never takes
  let received = Buffer.alloc(0);
  const read = (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    if (received.length < TLS_REQUEST.length) {
      return;
    }
    socket.off('data', read);

    // 2. Anything but a request for TLS: the connection ended, as nothing past this step is played
    if (
      received.readInt32BE(0) !== TLS_REQUEST.length ||
      received.readInt32BE(4) !== TLS_REQUEST.code
    ) {
      socket.destroy();
      return;
    }

    // 3. TLS refused, or offered with the certificate given; the client's own refusal of it is
    // heard, so it never ends the test's process
    if (shows === undefined) {
      socket.end('N');
      return;
    }
    socket.write('S');
    const tls = new TLSSocket(socket, { isServer: true, cert: shows.certificate, key: shows.key });
    tls.on('error', () => socket.destroy());
  };
  socket.on('data', read);
  socket.on('error', () => {});
}

/**
 * Starts a stand-in for a PostgreSQL server on `127.0.0.1`, for the test that is running, closed
 * when the test ends. It plays only the first step of a connection, a client's request for TLS:
 *
 * - **without a certificate**, it refuses TLS, as a server with `ssl = off` does: `pg`, asked for
 *   TLS, then says "The server does not support SSL connections" and ends the connection. A real
 *   server would go on to read the startup message; the stand-in plays nothing past its answer,
 *   and ends the connection too;
 * - **with one**, such as `serverTls(connection).expired`, it takes TLS and shows that certificate
 *   in the handshake, which a client that checks it refuses.
 *
 * Anything else a client sends first ends the connection. It is checked against the real server
 * once, in its own spec, so it answers as PostgreSQL does.
 *
 * @param shows - The certificate to show, and its key, as PEM text; left out to refuse TLS.
 * @returns Where it listens: `127.0.0.1`, and a port the system picked.
 * @throws {Error} When no test is running, as in a `beforeAll`.
 */
export async function standInServer(shows?: {
  certificate: string;
  key: string;
}): Promise<{ host: string; port: number }> {
  // 1. Only inside a test, which owns it
  requireTest('standInServer', 'a server');

  // 2. The server, each client answered, and every connection it holds kept so the close can end
  // them
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    answer(socket, shows);
  });

  // 3. Closed when the test ends, its connections ended first, as a server closes only once none
  // is left
  onTestFinished(async () => {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((done) => server.close(() => done()));
  });

  // 4. Listening on a port the system picks
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('The stand-in server has no TCP address.');
  }
  return { host: '127.0.0.1', port: address.port };
}
