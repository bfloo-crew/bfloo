// `closedPort`, the port nothing listens on: a connection to it is refused, and stays refused while
// the test runs. It cannot show that another process is never given the port, which depends on the
// system; it holds what the helper does here. It opens sockets, so it is an integration spec

import { describe, expect, test } from 'bun:test';
import { createConnection } from 'node:net';

import { closedPort } from './postgres.fixtures.ts';

// How many connections a test makes to the port one after the other, which takes the time a
// reuse of the port would need to show
const ATTEMPTS = 20;

// The code of the error a connection to a local port ends with, or `connected` when none did
async function outcomeOf(port: number): Promise<string> {
  return new Promise((done) => {
    const client = createConnection({ host: '127.0.0.1', port });
    client.once('connect', () => {
      client.destroy();
      done('connected');
    });
    client.once('error', (error) => {
      done('code' in error && typeof error.code === 'string' ? error.code : error.message);
    });
  });
}

// The outcomes of `ATTEMPTS` connections to a port, one after the other
async function outcomesOf(port: number): Promise<string[]> {
  const outcomes: string[] = [];
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    outcomes.push(await outcomeOf(port));
  }
  return outcomes;
}

describe('closedPort', () => {
  test('gives a port a connection to which is refused', async () => {
    const port = await closedPort();

    expect(port).toBeGreaterThan(0);
    expect(await outcomeOf(port)).toBe('ECONNREFUSED');
  });

  test('keeps refusing connections to the port while the test runs', async () => {
    const port = await closedPort();

    const outcomes = await outcomesOf(port);

    expect(outcomes).toEqual(Array.from({ length: ATTEMPTS }, () => 'ECONNREFUSED'));
  });

  test('gives a different port to each call in a test', async () => {
    const ports = [await closedPort(), await closedPort()];

    expect(ports[0]).not.toBe(ports[1]);
  });
});
