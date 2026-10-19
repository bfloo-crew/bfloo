// The stand-in server: what pg meets when it refuses TLS or shows the expired certificate, a first
// message that isn't a request for TLS, and its first answer held to the real server's

import { describe, expect, test } from 'bun:test';
import { connect } from 'node:net';
import { Client, type ClientConfig } from 'pg';

import { describePostgres, freshDatabase, serverTls } from './postgres.ts';
import { standInServer } from './stand-in.ts';

// A client's request for TLS, as pg sends it first: its length, 8, then PostgreSQL's code for it
const TLS_REQUEST = Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);

// Eight bytes that are no request for TLS: the length, then protocol 3.0, as a startup message
// begins
const NOT_A_REQUEST = Buffer.from([0, 0, 0, 8, 0, 3, 0, 0]);

// Sends a first message and gives what the server says until it closes the connection, or its
// first answer when it goes on listening, as the real server does, the connection then closed. A
// message split in pieces can't be made to arrive so without a pause, which a test never takes
function exchange(
  host: string,
  port: number,
  message: Buffer,
  until: 'answer' | 'close'
): Promise<string> {
  return new Promise((resolve, reject) => {
    // 1. The message, once connected
    let said = '';
    const socket = connect(port, host, () => socket.write(message));

    // 2. What the server says, until its first answer or until it closes
    socket.on('data', (data) => {
      said += data.toString('latin1');
      if (until === 'answer') {
        socket.destroy();
        resolve(said);
      }
    });
    socket.once('close', () => resolve(said));
    socket.once('error', reject);
  });
}

// What pg throws connecting with the settings given, closed after; undefined when it connects
async function refusal(settings: ClientConfig): Promise<unknown> {
  const client = new Client({ user: 'x', database: 'x', password: 'x', ...settings });
  client.on('error', () => {});
  const failure = await client.connect().then(
    () => undefined,
    (error: unknown) => error
  );
  await client.end();
  return failure;
}

describe('standInServer, without a certificate', () => {
  test('answers a request for TLS with N, which pg says is a server without it', async () => {
    const server = await standInServer();

    expect({
      first: await exchange(server.host, server.port, TLS_REQUEST, 'close'),
      refused: await refusal({ ...server, ssl: { rejectUnauthorized: true } })
    }).toEqual({
      first: 'N',
      refused: new Error('The server does not support SSL connections')
    });
  });

  test("ends a connection whose first message isn't a request for TLS, saying nothing", async () => {
    const server = await standInServer();

    expect(await exchange(server.host, server.port, NOT_A_REQUEST, 'close')).toBe('');
  });
});

// The expired certificate comes from the run's TLS, made where the run has openssl. Only the `S`
// answer is held to the real server: the run's server takes TLS, so none answers `N` to compare
// with, and `N` is held to pg's own reading of it above
describePostgres(
  'standInServer, with the expired certificate',
  () => {
    test('answers a request for TLS with S, as the real server does', async () => {
      const { connection } = await freshDatabase();
      const server = await standInServer(serverTls(connection).expired);

      expect({
        standIn: await exchange(server.host, server.port, TLS_REQUEST, 'answer'),
        real: await exchange(connection.host, connection.port, TLS_REQUEST, 'answer')
      }).toEqual({ standIn: 'S', real: 'S' });
    });

    // The same settings reach the real server, so the expiry alone is what pg refuses
    test('shows it in the handshake, which pg refuses as expired where the real server passes', async () => {
      const { connection } = await freshDatabase();
      const { authority, expired } = serverTls(connection);
      const server = await standInServer(expired);
      const ssl = { ca: authority, rejectUnauthorized: true };

      expect({
        standIn: await refusal({ ...server, ssl }),
        real: await refusal({ ...connection, ssl })
      }).toEqual({
        standIn: expect.objectContaining({ code: 'CERT_HAS_EXPIRED' }),
        real: undefined
      });
    });
  },
  { tls: true }
);
