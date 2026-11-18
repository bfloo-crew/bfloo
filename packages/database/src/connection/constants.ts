// The settings of a connection to a database: the name it gives itself, the code bfloo's own
// refusal carries, the hosts whose TLS doesn't matter, as nothing between can listen in, the
// neutral words messages fall back on for a setting's parts when a program gives no names, and the
// largest time limit PostgreSQL takes

import type { Names } from './settings.ts';

/** The name a connection gives itself to the server, as `application_name`. */
export const APPLICATION_NAME = 'bfloo';

/** The code of the error a connection gives when the server wants a password it doesn't have. */
export const NO_PASSWORD = 'BFLOO_NO_PASSWORD';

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
 * The largest time limit PostgreSQL takes, in milliseconds: the largest `statement_timeout`, the
 * largest 32-bit whole number (2^31 - 1), about 24.8 days.
 */
export const MAX_STATEMENT_TIMEOUT = 2_147_483_647;
