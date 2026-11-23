// The settings of a connection to a database: the name it gives itself, the code bfloo's own
// refusal carries, the code PostgreSQL refuses a password with, the hosts whose TLS doesn't
// matter, as nothing between can listen in, the neutral words messages fall back on for a
// setting's parts when a program gives no names, the length from which a secret is hidden
// wherever it appears, and the largest time limit PostgreSQL takes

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
 * The largest time limit PostgreSQL takes, in milliseconds: the largest `statement_timeout`, the
 * largest 32-bit whole number (2^31 - 1), about 24.8 days.
 */
export const MAX_STATEMENT_TIMEOUT = 2_147_483_647;
