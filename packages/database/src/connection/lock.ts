// A session-level advisory lock on one database, held on a connection of its own for as long as a
// program needs it: the way two runs of one program keep off a database neither owns (as of
// 2026-11-23)

import { explain, type Failure } from './explain.ts';
import { openConnection } from './open.ts';
import { placeOf, type Settings } from './settings.ts';

/** A lock {@link takeLock} took: held until it is released or its session ends. */
export interface HeldLock {
  /**
   * Gives the lock back and ends its session; says nothing and never fails, whatever state the
   * session is in. The server drops the lock when the session ends either way, so a program that
   * is killed leaves none behind (behind a pooler, see {@link takeLock}).
   */
  release: () => Promise<void>;
}

/**
 * Tries to take an advisory lock on the database, for the session of a connection it opens and
 * keeps open (`pg_try_advisory_lock`, which never waits). The session is a plain one that may take
 * locks, not a read-only transaction: the lock must outlive any one statement, and a transaction
 * ending would not release it, as a session-level lock is not a transaction's. The lock is per
 * database and is told apart by its key, so it never meets a lock another program takes with
 * another key, and it stops no query: it only tells a second taker that the first is there.
 *
 * The session sits idle while the program works, so its connection asks for TCP keep-alive probes;
 * even so, a session the network drops loses the lock, as the server frees it when the session
 * ends.
 *
 * Behind a transaction pooler (PgBouncer in transaction mode, Supabase's pooler on its transaction
 * port, Neon's pooled hosts) a session is not a server session: the pooler lends a server
 * connection for one transaction, so the lock is taken on whichever server connection the query
 * got, and the next statement, or another client, may be given a different one. Then the lock
 * keeps nobody out, or stays held on a server connection the pooler keeps after {@link
 * HeldLock.release} (which asks for the unlock, on whichever connection answers), and a later run
 * is told the database is in use. A program that wants this lock needs a direct address.
 *
 * @param settings - How the database is reached ({@link Settings}).
 * @param key - The lock's key: a whole number PostgreSQL's `bigint` holds, chosen once by the
 * program, the same for every run that must keep off another.
 * @returns The lock, to release; `taken` when another session holds it; or why the lock could not
 * be tried, in a person's words (`explain`: a {@link Failure}): the connection could not be made
 * or the statement failed.
 * @throws {Error} When the key is no safe whole number: a bug of the caller, thrown before
 * anything is sent.
 */
export async function takeLock(
  settings: Settings,
  key: number
): Promise<{ lock: HeldLock } | { taken: true } | { problem: Failure }> {
  // 1. The key, checked before it goes to the server: a wrong one is a bug of the caller
  if (!Number.isSafeInteger(key)) {
    throw new Error(`An advisory lock's key is a whole number, not ${key}.`);
  }

  // 2. The session the lock is held on, or why it couldn't be opened
  const opened = await openConnection(settings, { keepAlive: true });
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  // 3. The lock tried for: a failure said in words, the session ended; and one held by another
  // session is told, the session ended too
  let locked: boolean | undefined;
  try {
    const answer = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1::bigint) AS locked',
      [String(key)]
    );
    locked = answer.rows[0]?.locked;
  } catch (error) {
    await client.end().catch(() => {});
    return { problem: explain(error, settings, 'reading') };
  }
  if (locked !== true) {
    await client.end().catch(() => {});
    return locked === false
      ? { taken: true }
      : {
          problem: {
            what: [`${placeOf(settings)} gave no answer to whether the lock is free`],
            next: ['check that it is a PostgreSQL server']
          }
        };
  }

  // 4. The lock held, given back on the same session, which is then ended
  return {
    lock: {
      release: async () => {
        await client.query('SELECT pg_advisory_unlock($1::bigint)', [String(key)]).catch(() => {});
        await client.end().catch(() => {});
      }
    }
  };
}
