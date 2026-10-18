// The settings of one database (`connectionSettings`) as `pg`'s client options: what the TLS mode
// asks of the server's certificate, a connection that never hangs, and nothing `pg` would find for
// itself

import { checkServerIdentity } from 'node:tls';
import type { ClientConfig } from 'pg';

import type { Settings } from './settings.ts';

/** How long connecting may take, and each query, in milliseconds (10 000: ten seconds). */
export const TIME_LIMIT = 10_000;

/** The code of the error a connection gives when the server wants a password it doesn't have. */
export const NO_PASSWORD = 'BFLOO_NO_PASSWORD';

/**
 * Makes the `pg` client options a database is reached with:
 *
 * - **never hangs:** connecting and each query stop after {@link TIME_LIMIT};
 * - names itself `bfloo` to the server, as `application_name`;
 * - **finds nothing for itself:** with no password in the settings, a server that asks for one
 *   gets an error coded {@link NO_PASSWORD} instead of `~/.pgpass`'s (the `PG*` variables are kept
 *   from `pg` by main.ts);
 * - binds SCRAM to the TLS connection when the server offers it, unless the settings say `disable`.
 *
 * TLS, by mode:
 *
 * | Mode          | TLS | The certificate                                         |
 * | ------------- | --- | ------------------------------------------------------- |
 * | `disable`     | Off |                                                         |
 * | `require`     | On  | Not checked                                             |
 * | `verify-ca`   | On  | Signed by the authorities trusted; its name not checked |
 * | `verify-full` | On  | Signed by the authorities trusted, and for the name     |
 *
 * The authorities are those Bun trusts, or the one in `ca`. The name is the host, or
 * `tls.serverName` when the settings give one. A session's reads are kept read-only by the
 * transaction each check runs in, not here: a setting at connect time can be switched off within
 * the session, and poolers like PgBouncer refuse it.
 *
 * @param settings - How to reach the database.
 * @param ca - The certificate authority's certificate, read from `settings.tls.caFile`; left out
 * for the authorities Bun trusts.
 * @returns The client options.
 */
export function clientConfig(settings: Settings, ca?: string): ClientConfig {
  const { host, port, database, user, password, tls, channelBinding } = settings;
  return {
    host,
    port,
    database,
    user,
    password: password ?? noPassword,
    application_name: 'bfloo',
    connectionTimeoutMillis: TIME_LIMIT,
    query_timeout: TIME_LIMIT,
    enableChannelBinding: channelBinding !== 'disable',
    ssl: ssl(tls, ca)
  };
}

// Asked only when the server wants a password: the settings have none, so it is said, where pg
// would look in ~/.pgpass
async function noPassword(): Promise<string> {
  throw Object.assign(new Error('The server asks for a password, and the connection has none.'), {
    code: NO_PASSWORD
  });
}

function ssl(tls: Settings['tls'], ca: string | undefined): ClientConfig['ssl'] {
  const checked = { rejectUnauthorized: true, ...(ca === undefined ? {} : { ca }) };
  switch (tls.mode) {
    case 'disable':
      return false;
    case 'require':
      return { rejectUnauthorized: false };
    case 'verify-ca':
      // The signature is checked; the name the certificate holds is not
      return { ...checked, checkServerIdentity: () => undefined };
    case 'verify-full': {
      const { serverName } = tls;
      // pg sends the host as the TLS server name for every host name, over a servername given,
      // so the name is checked here
      return serverName === undefined
        ? checked
        : {
            ...checked,
            checkServerIdentity: (_, certificate) => checkServerIdentity(serverName, certificate)
          };
    }
  }
}
