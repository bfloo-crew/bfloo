// How every connection is closed: asked to end, and waited for only as long as the close limit

import { CLOSE_LIMIT_MILLIS } from './constants.ts';

/** What a connection is closed through: `pg`'s `Client` has both. */
export interface Closable {
  /** Asks the server to end the connection; settles when its socket has closed. */
  end: () => Promise<void>;
  /** The connection's own parts. */
  connection: {
    /** The socket, which `destroy` drops at once. */
    stream: {
      /** Drops the socket at once, whatever the peer has not yet said. */
      destroy: () => unknown;
    };
  };
}

/**
 * Closes a connection and says nothing, whatever its state. `pg` settles `end` only when the peer
 * has closed its side, so one that does not answer within the limit (a network that dropped it
 * without a word, a server that never closes its socket) is not waited for: its socket is
 * destroyed and the run goes on as after a clean close.
 *
 * @param client - The connection.
 * @param limitMillis - How long to wait for the close; {@link CLOSE_LIMIT_MILLIS} by default, `0`
 * for a connection known to answer nothing.
 */
export async function closeConnection(
  client: Closable,
  limitMillis: number = CLOSE_LIMIT_MILLIS
): Promise<void> {
  // 1. The limit, which drops the socket and settles when it runs out
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unanswered = new Promise<void>((settle) => {
    timer = setTimeout(() => {
      client.connection.stream.destroy();
      settle();
    }, limitMillis);
  });

  // 2. Whichever comes first: the end, a failure of it said to no one, or the limit
  try {
    await Promise.race([client.end().catch(() => {}), unanswered]);
  } finally {
    clearTimeout(timer);
  }
}
