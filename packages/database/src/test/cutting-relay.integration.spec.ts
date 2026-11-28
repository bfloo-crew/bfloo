// `cuttingRelay`, the relay that ends a connection when a client sends a given text, or when its
// `cut` is called: it passes what is said until then, and then the client finds the connection
// gone with no word from the server. It opens sockets and a database, so it is an integration spec

import { expect, test } from 'bun:test';
import { Client } from 'pg';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { cuttingRelay } from './postgres.fixtures.ts';

// A client connected through the relay to the test's database, and the relay's `cut`; ended after
// the test
async function connectedThroughRelay(
  cutOn: string | undefined
): Promise<{ client: Client; cut: () => void }> {
  const { connection } = await freshDatabase();
  const relay = await cuttingRelay(connection, cutOn);
  const client = new Client({
    host: relay.host,
    port: relay.port,
    user: connection.user,
    password: connection.password,
    database: connection.database
  });
  client.on('error', () => {});
  await client.connect();
  return { client, cut: relay.cut };
}

// A client connected through the relay to the test's database; ended after the test
async function throughRelay(cutOn: string): Promise<Client> {
  return (await connectedThroughRelay(cutOn)).client;
}

describePostgres('cuttingRelay', () => {
  test('passes what is said and what is answered, until the text comes', async () => {
    const client = await throughRelay('never-sent');

    const { rows } = await client.query<{ n: number }>('SELECT 1 AS n');
    await client.end();

    expect(rows).toEqual([{ n: 1 }]);
  });

  test('ends the connection when the text is said, with no word from the server', async () => {
    const client = await throughRelay('cut-here');

    const thrown = await client.query('SELECT 1 AS "cut-here"').then(
      () => undefined,
      (error: unknown) => error
    );

    expect(thrown).toMatchObject({ message: expect.stringMatching(/connection terminated/i) });
  });

  test('ends every connection when cut is called, though the client says nothing more', async () => {
    const { client, cut } = await connectedThroughRelay(undefined);
    const ended = new Promise<void>((done) => client.once('end', () => done()));

    cut();

    await expect(ended).resolves.toBeUndefined();
  });
});
