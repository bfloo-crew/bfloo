// An advisory lock on one database, held by a transaction kept open on a connection of its own for
// as long as a program needs it: the way two runs of one program keep off a database neither owns,
// through a direct address and through a transaction pooler (run through PgBouncer in transaction
// mode, as of 2026-11-28)

import { IDLE_TRANSACTION_SETTINGS } from './constants.ts';
import { explain, type Failure } from './explain.ts';
import { openConnection } from './open.ts';
import { placeOf, type Settings } from './settings.ts';

/** A lock {@link takeLock} took: held until it is released or its connection ends. */
export interface HeldLock {
  /**
   * Settles, with nothing, when the lock is lost: its connection ended, failed or was cut, with no
   * {@link HeldLock.release} (the server ended it, the network dropped it, a pooler closed it).
   * It is told as it happens, with no query to ask: a holder that must stop when the lock goes
   * waits on it beside its work (`Promise.race`). It never rejects, and never settles for a lock
   * released by {@link HeldLock.release}: that is no loss. No caller reads it yet (as of
   * 2026-11-28).
   */
  lost: Promise<void>;

  /**
   * Gives the lock back by ending its transaction, then ends the connection; says nothing and
   * never fails, whatever state the connection is in. The server drops the lock when the
   * transaction ends either way, so a program that is killed leaves none behind.
   */
  release: () => Promise<void>;
}

// What the lock statement answered, from what `pg` gives for a query of several statements (one
// result for each, the lock's last): whether the lock was taken, or undefined for an answer that is
// none
function lockedOf(answer: unknown): boolean | undefined {
  // 1. The last result of the several
  if (!Array.isArray(answer)) {
    return undefined;
  }
  const last: unknown = answer.at(-1);

  // 2. Its first row's `locked`, when it is a truth value
  if (typeof last !== 'object' || last === null || !('rows' in last) || !Array.isArray(last.rows)) {
    return undefined;
  }
  const row: unknown = last.rows[0];
  if (typeof row !== 'object' || row === null || !('locked' in row)) {
    return undefined;
  }
  return typeof row.locked === 'boolean' ? row.locked : undefined;
}

/**
 * Tries to take an advisory lock on the database, held by a transaction on a connection it opens
 * and keeps open (`pg_try_advisory_xact_lock`, which never waits). The transaction stays open
 * until {@link HeldLock.release}, and the lock with it: the lock is the transaction's, not a
 * session's, so a transaction pooler (PgBouncer in transaction mode, Supabase's pooler on its
 * transaction port, Neon's pooled hosts), which lends a server connection for the length of a
 * transaction, keeps this one on the same server connection for as long as the transaction lasts.
 * The CLI package's specs run it through PgBouncer in transaction mode (as of 2026-11-28, on
 * PostgreSQL 16, in `pipeline/pooler-lock.docker.spec.ts`): the lock holds, a killed or cut holder
 * leaves none, and a `CREATE INDEX CONCURRENTLY` goes by it. PgBouncer in statement mode forbids a
 * transaction of several statements, so there the try ends as a problem, never as a lock; and a
 * pool of one server connection, which the lock's transaction holds, leaves the next connection
 * waiting for the pooler's own limit. Supabase's pooler and Neon's are not run live. The lock is
 * per database and is told apart by its key, so it never meets a lock another program takes with
 * another key, and it stops no query: it only tells a second taker that the first is there.
 *
 * The transaction does nothing else, and is `READ COMMITTED` whatever the server's, the
 * database's or the role's `default_transaction_isolation` says, so each statement takes a
 * snapshot for its own length and none is held while the program works: a transaction that holds
 * a snapshot would keep `CREATE INDEX CONCURRENTLY` in the same database waiting (measured on
 * PostgreSQL 15 to 18, 2026-11-28), and the team's own migrations run there. Its statements take
 * no parameters, as a statement that does leaves its snapshot held until the next one. Besides the
 * advisory lock it holds only an `AccessShareLock` on the `pg_settings` view and its own virtual
 * transaction id, which no migration waits on (measured on PostgreSQL 15 to 18, 2026-11-28).
 *
 * A transaction left open and idle is what a server may end, so the transaction turns off, for
 * itself alone (`set_config` local to it), the settings that would, in the same query that begins
 * it, so no round trip goes by with a limit armed:
 * `idle_in_transaction_session_timeout` and, from PostgreSQL 17, `transaction_timeout`
 * (`IDLE_TRANSACTION_SETTINGS`; the second does not exist before 17, so only the settings the
 * server has are set). `idle_session_timeout`, `statement_timeout` and `lock_timeout` don't touch
 * an idle transaction. A setting the server refuses ends the try as a refusal with its reason,
 * never as a lock taken; they are settings any role may change, and the one way found to refuse
 * them is a role that may not call `set_config` (2026-11-28). A pooler's own limit (PgBouncer's
 * `idle_transaction_timeout`) is the pooler's, not a setting to turn off here, and ends the lock:
 * {@link HeldLock.lost} says so.
 *
 * The connection sits idle while the program works, so it asks for TCP keep-alive probes; even so,
 * a connection the network drops loses the lock, as the server frees it when the connection
 * ends, and the loss is heard through {@link HeldLock.lost}.
 *
 * @param settings - How the database is reached ({@link Settings}).
 * @param key - The lock's key: a whole number PostgreSQL's `bigint` holds, chosen once by the
 * program, the same for every run that must keep off another.
 * @returns The lock, to release; `taken` when another holds it; or why the lock could not be
 * tried, in a person's words (`explain`: a {@link Failure}): the connection could not be made, or
 * a statement failed, a refused setting included.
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

  // 2. The connection the lock is held on, or why it couldn't be opened
  const opened = await openConnection(settings, { keepAlive: true });
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  // 3. The loss promise, and the flag a release sets first so that the connection ending after it
  // is no loss
  let released = false;
  let markLost = () => {};
  const lost = new Promise<void>((settle) => {
    // The promise's own settle, kept to call when the connection ends
    markLost = settle;
  });

  // 4. The loss heard: the connection ending or failing with no release settles `lost`
  const hearLoss = () => {
    if (!released) {
      markLost();
    }
  };
  client.on('end', hearLoss);
  client.on('error', hearLoss);

  // 5. The transaction, its idle limits turned off, and the lock tried for in it, sent as one
  // simple query so the transaction is never idle, with a limit still armed, while a round trip
  // goes by (measured on 2026-11-28: a limit of 20 ms ended every take over a link of 30 ms each
  // way); a failure ends the connection, which ends the transaction, and is said in words. No
  // statement takes a parameter: one that does runs in the extended protocol, whose portal keeps
  // its snapshot until the next statement (measured on 2026-11-28), and the last statement's would
  // be held for the whole run. The key is a safe whole number and the names are constants, so
  // nothing a person typed is in the text
  const names = IDLE_TRANSACTION_SETTINGS.map((name) => `'${name}'`).join(', ');
  let locked: boolean | undefined;
  try {
    // The transaction (read committed whatever the server defaults to), the idle limits the
    // server has (off for this transaction alone) and the lock (tried for, never waited for)
    const answer: unknown = await client.query(
      `BEGIN ISOLATION LEVEL READ COMMITTED;
       SELECT set_config(name, '0', true) FROM pg_settings WHERE name IN (${names});
       SELECT pg_try_advisory_xact_lock((${key})::bigint) AS locked`
    );
    locked = lockedOf(answer);
  } catch (error) {
    released = true;
    await client.end().catch(() => {});
    return { problem: explain(error, settings, 'reading') };
  }

  // 6. A lock held by another is told, the connection ended; so is an answer that is no answer
  if (locked !== true) {
    released = true;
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

  // 7. The lock held; given back by ending the transaction on the same connection, which is then
  // ended
  return {
    lock: {
      lost,
      release: async () => {
        released = true;
        await client.query('ROLLBACK').catch(() => {});
        await client.end().catch(() => {});
      }
    }
  };
}
