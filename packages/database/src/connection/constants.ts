// The settings of a connection to a database: the name it gives itself, the code bfloo's own
// refusal carries, the code PostgreSQL refuses a password with, the hosts whose TLS doesn't
// matter, as nothing between can listen in, the neutral words messages fall back on for a
// setting's parts when a program gives no names, the length from which a secret is hidden
// wherever it appears, the settings that end an idle transaction, how long a held lock's check
// waits, how long its release waits, the largest time limit PostgreSQL takes, how long a watched
// read's client waits beyond the server's limit, how long its watcher's own queries may take, and
// how long closing its session waits for a connection to end, how often the server checks that
// the client of a watched read is still there, and the search path every read of a server runs under

import type { Names } from './settings.ts';

/** The name a connection gives itself to the server, as `application_name`. */
export const APPLICATION_NAME = 'bfloo';

/**
 * How long a connection that asked for keep-alive is idle before the first probe is sent, 30
 * seconds (as of 2026-11-23): short enough for a NAT or load balancer with a minute's idle limit.
 */
export const KEEP_ALIVE_DELAY_MILLIS = 30_000;

/** The code of the error a connection gives when the server wants a password it doesn't have. */
export const NO_PASSWORD = 'BFLOO_NO_PASSWORD';

/**
 * The code PostgreSQL gives when it refuses a password (`28P01`, `invalid_password`), which is
 * also what it gives for a role it doesn't have: the `code` of the failure `explain` says so with.
 */
export const WRONG_PASSWORD = '28P01';

/**
 * This machine, by the names it is reached by, whose connections bfloo leaves unencrypted when no
 * TLS mode is written, and may reach with unverified TLS without the connection's permission
 * (`unverified`). No certificate a server on it could present would match a public authority,
 * and its traffic never leaves it.
 */
export const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * The words messages use for the settings' parts when `Settings.names` is left out: plain, as they
 * name no program's own keys.
 */
export const NEUTRAL_NAMES: Names = {
  tlsMode: ['the TLS mode'],
  caFile: ["the certificate authority's file"],
  serverName: ['the server name'],
  allowUnverified: ['the setting that allows unverified TLS'],
  password: ['a password']
};

/**
 * The length from which a secret is hidden wherever it appears in a text (`hideSecrets`): a
 * shorter one would also cut ordinary words (`p` out of `permission`), so it is hidden only where
 * it stands alone.
 */
export const LONG_SECRET = 4;

/**
 * The settings that end a session when a transaction is left open and idle, which the lock's
 * transaction turns off for itself (`takeLock`), as of 2026-11-28 and PostgreSQL 15 to 18:
 * `idle_in_transaction_session_timeout` (every major) ends the session of a transaction idle for
 * that long, and `transaction_timeout` (PostgreSQL 17 and later) ends one whose transaction lasts
 * that long, idle or not. The rest of PostgreSQL's time limits don't touch an idle transaction:
 * `statement_timeout` and `lock_timeout` are for a statement running or waiting, and
 * `idle_session_timeout` is for a session idle outside a transaction.
 */
export const IDLE_TRANSACTION_SETTINGS: readonly string[] = [
  'idle_in_transaction_session_timeout',
  'transaction_timeout'
];

/**
 * How long a held lock's check (`HeldLock.holds`) waits for the server's answer, 10 seconds (as of
 * 2026-11-28): a connection the network dropped without a word never answers, and TCP keep-alive
 * may take minutes to hear it, so a check that gets no answer in this time says the lock is not
 * held.
 */
export const HOLD_CHECK_LIMIT_MILLIS = 10_000;

/**
 * How long a lock's release (`HeldLock.release`) waits for the server to end its transaction, 5
 * seconds (as of 2026-11-28): a connection the network dropped without a word never answers, and
 * a run that is ending must not wait on it.
 */
export const RELEASE_LIMIT_MILLIS = 5000;

/**
 * The largest time limit PostgreSQL takes, in milliseconds: the largest `statement_timeout`, the
 * largest 32-bit whole number (2^31 - 1), about 24.8 days.
 */
export const MAX_STATEMENT_TIMEOUT = 2_147_483_647;

/**
 * How long a watched read's client waits for the server's answer beyond the statement's own limit
 * (`statement_timeout`), 2 seconds (as of 2026-12-10): the server's own cancellation, and its error
 * crossing the network, must arrive first, so a statement the server cancelled is told as that and
 * leaves a connection that is still usable; only a server that says nothing at all (a network that
 * dropped the connection without a word) is waited for by `pg`'s own time limit, and its
 * connection is then given up, never reused.
 */
export const WATCHED_READ_MARGIN_MILLIS = 2000;

/**
 * How long a watched read's watcher may take over each of its own queries, 5 seconds (as of
 * 2026-12-10): the check is one cheap catalog query, so one that takes this long is a connection
 * that no longer answers, which makes the read unwatched, and a read is never left unwatched: it
 * is given up.
 */
export const WATCH_CHECK_LIMIT_MILLIS = 5000;

/**
 * How long closing a watched session waits for a connection to answer its end, 5 seconds (as of
 * 2026-12-10): a connection the network dropped without a word never answers, and a program that
 * is ending must not wait on it; its socket is destroyed instead.
 */
export const CLOSE_LIMIT_MILLIS = 5000;

/**
 * How often the server checks, while a watched read's statement runs, that its client is still
 * connected (`client_connection_check_interval`), 1 second (as of 2026-12-10). A server never
 * notices that the client of a running statement has gone, and runs it on, up to its
 * `statement_timeout`: a program that is killed, or exits at once on a signal, leaves its read
 * holding the shared lock a schema change queues behind. With the check on, the server ends the
 * statement of a client whose socket was closed (`FATAL`, `connection to client lost`, `08006`)
 * within about one interval. Each check is one non-blocking look at the socket, so a second costs
 * nothing a statement notices, and a statement of a program that is gone ends within seconds. The
 * setting is made for each read's transaction alone (`SET LOCAL`), and only where the server
 * accepts it: PostgreSQL 14 and later, on a platform that can tell that a socket was closed
 * (Linux, the BSDs, macOS; not Windows), which a watched session asks once when it opens.
 */
export const CLIENT_CHECK_INTERVAL_MILLIS = 1000;

/**
 * The search path every read of a server runs under (as of 2026-12-23): PostgreSQL's own catalog,
 * then the session's temporary schema, last. A name in a read then means what PostgreSQL's own
 * catalog says, whatever path the role, the database or the server sets, and a function, an
 * operator or a type another role made in a schema it can write to is never found in place of a
 * built-in one. `readOnly` sets it for each read's transaction alone (`SET LOCAL`); a program that
 * writes the same path into a text a person copies uses this value, never a copy of it.
 */
export const PINNED_SEARCH_PATH = 'pg_catalog, pg_temp';
