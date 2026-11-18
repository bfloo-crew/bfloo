// How to reach one database: the settings every connection is opened with, a URL and parts alike,
// where their server is in a message, and whether two sets name one database; the program that
// uses the area makes them, from whatever it is configured by

import type { ChannelBinding } from '../lib/postgres.ts';
import type { Words } from '../lib/utils/words.ts';
import { NEUTRAL_NAMES } from './constants.ts';
import type { TlsSettings } from './tls.ts';

/**
 * How long a connection may take, each a whole number of milliseconds from 0 to 2147483647. 0
 * means no limit, as for `pg` and for PostgreSQL's `statement_timeout`. A limit that is not such a
 * number is a bug of the program that made the settings: `readOnly` throws on a query limit that
 * isn't one, before it sends anything.
 */
export interface Limits {
  /** How long connecting may take before `pg` gives up. */
  connect: number;
  /** How long each query may take, held by `pg` and, in a read-only session, by the server. */
  query: number;
}

/**
 * The words a message uses for what the program that made the settings calls its parts, so a
 * message says where to put each right in that program's own terms.
 */
export interface Names {
  /** What sets how the connection is encrypted. */
  tlsMode: Words;
  /** What names the certificate authority's file. */
  caFile: Words;
  /** What sets the name the server's certificate is checked for. */
  serverName: Words;
  /** What allows unverified TLS, and its value, as a whole. */
  allowUnverified: Words;
  /** What gives the password, as a whole. */
  password: Words;
}

/**
 * How to reach one database, whichever way it is written. It holds the password: for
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
  /** How long connecting and each query may take ({@link Limits}). */
  limits: Limits;
  /**
   * The words messages use for the settings' parts ({@link Names}); left out for the neutral
   * words of `NEUTRAL_NAMES` (`namesOf`).
   */
  names?: Names;
}

/**
 * Gives the words messages use for the settings' parts: the program's own (`Settings.names`), or
 * the neutral ones when it gives none (`NEUTRAL_NAMES`).
 *
 * @param settings - How the database is reached.
 * @returns The words.
 */
export function namesOf({ names }: Pick<Settings, 'names'>): Names {
  return names ?? NEUTRAL_NAMES;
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
