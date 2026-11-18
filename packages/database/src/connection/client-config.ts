// The settings of one database as `pg`'s client options: a connection that holds the time limits
// it is given, names itself, finds nothing for itself, and is encrypted as `sslOptions` says

import type { ClientConfig } from 'pg';

import { APPLICATION_NAME, NO_PASSWORD } from './constants.ts';
import type { Settings } from './settings.ts';
import { sslOptions } from './tls.ts';

/**
 * Makes the `pg` client options a database is reached with:
 *
 * - **never hangs:** connecting and each query stop after the settings' `limits`, unless a limit
 *   is 0, which is none;
 * - names itself to the server as {@link APPLICATION_NAME}, its `application_name`;
 * - **finds nothing for itself:** with no password in the settings, a server that asks for one
 *   gets an error coded {@link NO_PASSWORD} instead of `~/.pgpass`'s (the program that uses this
 *   keeps the `PG*` variables from `pg`);
 * - binds SCRAM to the TLS connection when the server offers it, unless the settings say `disable`;
 * - encrypts as the TLS mode asks (`sslOptions`).
 *
 * A session's reads are kept read-only by the transaction each check runs in, not here: a setting
 * at connect time can be switched off within the session, and poolers like PgBouncer refuse it.
 *
 * @param settings - How to reach the database.
 * @param ca - The certificate authority's certificate, read from `settings.tls.caFile`; left out
 * for the authorities Bun trusts.
 * @returns The client options.
 */
export function clientConfig(settings: Settings, ca?: string): ClientConfig {
  const { host, port, database, user, password, tls, channelBinding, limits } = settings;
  return {
    host,
    port,
    database,
    user,
    password: password ?? noPassword,
    application_name: APPLICATION_NAME,
    connectionTimeoutMillis: limits.connect,
    query_timeout: limits.query,
    enableChannelBinding: channelBinding !== 'disable',
    ssl: sslOptions(tls, ca)
  };
}

// Asked only when the server wants a password: the settings have none, so it is said, where pg
// would look in ~/.pgpass
async function noPassword(): Promise<string> {
  throw Object.assign(new Error('The server asks for a password, and the connection has none.'), {
    code: NO_PASSWORD
  });
}
