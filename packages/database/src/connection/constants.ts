// The settings of a connection to a database: the name it gives itself, the code bfloo's own
// refusal carries, the code PostgreSQL refuses a password with, the hosts whose TLS doesn't
// matter, as nothing between can listen in, the neutral words messages fall back on for a
// setting's parts when a program gives no names, the length from which a secret is hidden
// wherever it appears, the settings that end an idle transaction, how long a held lock's check
// waits, how long its release waits, and the largest time limit PostgreSQL takes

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
