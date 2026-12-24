// Closing a connection with a time limit: a connection that ends is not waited for longer than it
// takes, and one that never answers has its socket dropped, so the run goes on

import { describe, expect, test } from 'bun:test';

import { closeConnection } from './close.ts';

// A connection whose end is the promise given, and the number of times its socket was destroyed
function connection(end: () => Promise<void>) {
  const destroyed = { count: 0 };
  return {
    destroyed,
    client: {
      end,
      connection: {
        stream: {
          destroy: () => {
            destroyed.count += 1;
          }
        }
      }
    }
  };
}

describe('closeConnection', () => {
  test('waits for a connection that ends, and leaves its socket alone', async () => {
    const { client, destroyed } = connection(() => Promise.resolve());

    await closeConnection(client, 1000);

    expect(destroyed.count).toBe(0);
  });

  test('says nothing of a connection whose end fails, and leaves its socket alone', async () => {
    const { client, destroyed } = connection(() => Promise.reject(new Error('already closed')));

    await closeConnection(client, 1000);

    expect(destroyed.count).toBe(0);
  });

  test('drops the socket of a connection that never answers its end, and goes on', async () => {
    const { client, destroyed } = connection(() => new Promise<void>(() => {}));

    const started = Date.now();
    await closeConnection(client, 30);

    expect(destroyed.count).toBe(1);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
