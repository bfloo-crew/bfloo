// A PostgreSQL address taken apart, `postgres://user:password@host:5432/name?sslmode=require`, so
// a URL and a connection written in parts reach a database the same way. Its text never appears
// in a message: it usually holds the password

import { asVariable, say, type Words } from '@bfloo/words';

import {
  CHANNEL_BINDINGS,
  type ChannelBinding,
  DEFAULT_PORT,
  URL_SCHEMES
} from '../lib/postgres.ts';

/** The parts of a PostgreSQL address. */
export interface UrlParts {
  /** The server's host name or address, percent-decoded, an IPv6 one without its brackets. */
  host: string;
  /** The server's port: {@link DEFAULT_PORT} when the address names none. */
  port: number;
  /** The database's name: the user's, when the address names none, as libpq does. */
  database: string;
  /** The role to connect as. */
  user: string;
  /** The role's password; left out when the address has none. */
  password?: string;
  /** The address's `sslmode`, as written; left out when it has none. */
  sslmode?: string;
  /**
   * The address's `sslrootcert`: a certificate authority's file, or `system`; left out for none.
   */
  sslrootcert?: string;
  /** The address's `channel_binding`: `disable`, `prefer` or `require`; left out for none. */
  channelBinding?: ChannelBinding;
  // TODO(cli): have the program that uses this name the parameters it ignores, such as
  // `connect_timeout`, which are ignored without a word (as of 2026-10-20)
  /** The names of the parameters bfloo doesn't use, such as `pgbouncer`, in order. */
  ignored: string[];
}

// The parameters bfloo reads: each once, as libpq would take the last of two
const READ = new Set(['sslmode', 'sslrootcert', 'channel_binding']);

// The parameters that change how a connection is secured, which bfloo can't do yet (as of
// 2026-10-19): ignoring one
// would quietly secure a connection less than its address asks
const UNSUPPORTED = new Set([
  'sslcert',
  'sslkey',
  'sslpassword',
  'sslcrl',
  'sslcrldir',
  'require_auth'
]);

/**
 * Takes a PostgreSQL address apart, as libpq reads it: `postgres://` or `postgresql://`, the user,
 * password, host and database percent-decoded, an IPv6 host in brackets.
 *
 * **Problems**, each naming the variable, never the address:
 *
 * - not an address, or not a PostgreSQL one; a value that is no address at all has a `next` too,
 *   what an address looks like, which no other problem has (as of 2026-12-23);
 * - a Unix socket (`postgres:///name`, `?host=/run/postgresql`): bfloo connects over TCP;
 * - several hosts (`h1,h2`), no user, port 0, a malformed percent-encoding, a NUL character;
 * - `sslmode`, `sslrootcert` or `channel_binding` written twice, or a `channel_binding` libpq has
 *   no word for;
 * - a client certificate (`sslcert`, `sslkey`), a revocation list or `require_auth`, which bfloo
 *   doesn't support yet (as of 2026-10-19).
 *
 * @param text - The address, from the variable that holds it.
 * @param variable - The variable's name, which every problem names instead of the address.
 * @returns The address's parts, or what is wrong with it (and, for a value that is no address at
 * all, `next`: what to check, as a lowercase phrase with no full stop).
 */
export function parseUrl(
  text: string,
  variable: string
): { url: UrlParts } | { problem: Words; next?: Words } {
  // 1. An address at all, and a PostgreSQL one. A value that is no address says what one looks
  // like, as its problem says nothing of what to change (as of 2026-12-23)
  const named = asVariable(variable);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return {
      problem: say`${named} isn't an address bfloo can read.`,
      next: say`check ${named}: an address looks like postgres://user:password@localhost:5432/database`
    };
  }
  if (!URL_SCHEMES.has(url.protocol)) {
    return {
      problem: say`${named} isn't a PostgreSQL address: it starts with neither postgres:// nor postgresql://.`
    };
  }

  // 2. Its parts, percent-decoded
  const decoded = decode(url);
  if (decoded === undefined) {
    return { problem: say`${named} has a part that isn't percent-encoded right.` };
  }

  // 3. One server, reached over TCP: no Unix socket, no list of hosts
  if (decoded.host === '' || decoded.host.startsWith('/') || url.searchParams.has('host')) {
    return {
      problem: say`${named} reaches its server through a Unix socket: bfloo connects over TCP.`
    };
  }
  if (decoded.host.includes(',')) {
    return { problem: say`${named} names several hosts: bfloo connects to one.` };
  }

  // 4. A role to connect as, and a port that is one
  if (decoded.user === '') {
    return { problem: say`${named} names no user to connect as.` };
  }
  if (url.port === '0') {
    return { problem: say`${named} names port 0: a port is a number from 1 to 65535.` };
  }

  // 5. Each parameter bfloo reads, given once
  const names = [...url.searchParams.keys()];
  const twice = names.find((name, index) => READ.has(name) && names.indexOf(name) !== index);
  if (twice !== undefined) {
    return { problem: say`${named} gives ${twice} twice: give it once.` };
  }

  // 6. None that would have the connection secured another way than bfloo can
  const unsupported = names.find((name) => UNSUPPORTED.has(name));
  if (unsupported !== undefined) {
    return {
      problem: say`${named} asks for ${unsupported}, which bfloo doesn't support yet: remove it.`
    };
  }

  // 7. A channel binding libpq has a word for
  const binding = url.searchParams.get('channel_binding');
  const channelBinding = CHANNEL_BINDINGS.find((known) => known === binding);
  if (binding !== null && channelBinding === undefined) {
    return {
      problem: say`${named} asks for channel_binding=${binding}: it is disable, prefer or require.`
    };
  }

  // 8. The parts, with what libpq fills in for those not written: the default port, and the
  // user's name for the database's; the TLS parameters as written, for the TLS rules to read
  const sslmode = url.searchParams.get('sslmode');
  const sslrootcert = url.searchParams.get('sslrootcert');
  return {
    url: {
      host: decoded.host.replace(/^\[(.*)\]$/, '$1'),
      port: url.port === '' ? DEFAULT_PORT : Number(url.port),
      database: decoded.database === '' ? decoded.user : decoded.database,
      user: decoded.user,
      ...(decoded.password === '' ? {} : { password: decoded.password }),
      ...(sslmode === null ? {} : { sslmode }),
      ...(sslrootcert === null ? {} : { sslrootcert }),
      ...(channelBinding === undefined ? {} : { channelBinding }),
      ignored: [...new Set(names.filter((name) => !READ.has(name)))]
    }
  };
}

// The address's host, user, password and database, percent-decoded; undefined when one is
// malformed or holds a NUL, which libpq refuses
function decode(
  url: URL
): { host: string; user: string; password: string; database: string } | undefined {
  // Each part decoded, and all refused for a NUL in any
  try {
    const decoded = {
      host: decodeURIComponent(url.hostname),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.replace(/^\//, ''))
    };
    return Object.values(decoded).some((part) => part.includes('\0')) ? undefined : decoded;
  } catch {
    // A `%` not followed by two hex digits, or bytes that aren't UTF-8
    return undefined;
  }
}
