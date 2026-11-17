// How to reach one database: the settings every connection is opened with, a URL and parts alike,
// where their server is in a message, and whether two sets name one database; a config's
// connection is made into them by `connectionSettings`, in the `variables` area

import type { ChannelBinding } from '../lib/postgres.ts';
import type { TlsSettings } from './tls.ts';

/**
 * How to reach one database, whichever way the config writes it. It holds the password: for
 * connecting, never for printing.
 */
export interface Settings {
  /**
   * The variable that holds the address, for a connection written as a `url`; left out for parts.
   */
  url?: string;
  /** The server's host name or address. */
  host: string;
  /** The server's port. */
  port: number;
  /** The database's name. */
  database: string;
  /** The role to connect as. */
  user: string;
  /** The role's password; left out for none. */
  password?: string;
  /** How the connection is encrypted ({@link TlsSettings}). */
  tls: TlsSettings;
  /**
   * SCRAM channel binding, as an address's `channel_binding` asks: `prefer` when it asks nothing,
   * as libpq does. `pg` binds whenever the server offers it and can't refuse one that doesn't, so
   * `require` holds only as far as the server offers (as of 2026-10-18).
   */
  channelBinding: ChannelBinding;
  /** The parameters of the address bfloo doesn't use, by name, such as `pgbouncer`. */
  ignored: string[];
}

/**
 * Writes where a server is, as a message names it: `host:port`, an IPv6 address in brackets
 * (`[::1]:5432`), so its port can't be read as part of it.
 *
 * @param server - The server's host and port.
 * @returns The place.
 */
export function placeOf({ host, port }: { host: string; port: number }): string {
  return `${host.includes(':') ? `[${host}]` : host}:${port}`;
}

/**
 * Tells whether two sets of settings name the same database: the same host (a name compared
 * without regard to case), port and database name. Only a best effort: two spellings of one server
 * (`localhost` and `127.0.0.1`, or a DNS alias) look different here.
 *
 * @param first - One database's settings.
 * @param second - The other's.
 * @returns Whether host, port and database are all equal.
 */
export function sameDatabase(
  first: Pick<Settings, 'host' | 'port' | 'database'>,
  second: Pick<Settings, 'host' | 'port' | 'database'>
): boolean {
  return (
    first.host.toLowerCase() === second.host.toLowerCase() &&
    first.port === second.port &&
    first.database === second.database
  );
}
