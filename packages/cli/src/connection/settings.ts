// How to reach one database: a config's connection, its variables filled in, made into the settings
// every connection is opened with, a URL and parts alike. Its TLS is decided by `urlTls` and
// `defaultMode`

import type { z } from 'zod';

import { type Config_ConnectionSchema, variablesIn } from '../config/index.ts';
import { type ChannelBinding, DEFAULT_PORT } from '../lib/postgres.ts';
import { projectPath } from '../project/index.ts';
import { defaultMode, type TlsSettings, urlTls } from './tls.ts';
import { parseUrl } from './url.ts';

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
 * Makes the settings one database is reached with, from its connection in the config and the
 * values of the variables it reads.
 *
 * - **A `url`** is taken apart (`parseUrl`). Its `sslmode` and `sslrootcert` keep libpq's
 *   meanings (`urlTls`).
 * - **Parts** are taken as written or from their variables; the port is {@link DEFAULT_PORT} when
 *   left out.
 * - **TLS** is `verify-full` when nothing writes a mode, but `disable` for this machine
 *   (`defaultMode`). libpq's `allow` and `prefer` are refused: they may connect without
 *   encryption. A relative certificate authority's file is found from the project's folder.
 *
 * **Problems**, each naming the variable it came from, never a value: a variable not set; an
 * address `parseUrl` refuses; a weak, unknown or contradicting TLS mode; a port no port is; a host
 * that is a Unix socket.
 *
 * @param connection - The connection, as the config gives it.
 * @param values - The value of each variable it reads, by name, none empty (`resolveEnvironment`).
 * @param root - The project's folder, which a relative certificate authority's file is found from.
 * @returns The settings, or what is wrong with them.
 */
export function connectionSettings(
  connection: z.infer<typeof Config_ConnectionSchema>,
  values: ReadonlyMap<string, string>,
  root: string
): { settings: Settings } | { problem: string } {
  // 1. Every variable it reads, set. They are resolved before it is made; one still missing is
  // said all the same, as this function can be given any values
  const missing = variablesIn(connection).find((name) => !values.has(name));
  if (missing !== undefined) {
    return { problem: `${missing} isn't set.` };
  }

  // 2. A value as the config writes it or as its variable holds it, and a file the config names
  // as found from the project's folder
  const read = (value: string | { env: string }) =>
    typeof value === 'string' ? value : (values.get(value.env) ?? '');
  const file = (path: string) => projectPath(root, path);

  // 3. A `url` makes its settings on its own
  if ('url' in connection) {
    return fromUrl(read(connection.url), connection.url.env, file);
  }

  // 4. Parts: a host reached over TCP, and the port as written, as read, or the default
  const host = read(connection.host);
  if (host.startsWith('/')) {
    return { problem: `The host '${host}' is a Unix socket: bfloo connects over TCP.` };
  }
  const port = connection.port === undefined ? DEFAULT_PORT : portOf(connection.port, read);
  if (typeof port !== 'number') {
    return port;
  }

  // 5. The settings, their TLS as the connection writes it or the mode chosen for its host
  const { tls } = connection;
  return {
    settings: {
      host,
      port,
      database: read(connection.name),
      user: read(connection.user),
      ...(connection.password === undefined ? {} : { password: read(connection.password) }),
      tls: {
        mode: tls?.mode ?? defaultMode(host),
        chosen: tls?.mode === undefined,
        ...(tls?.ca_file === undefined ? {} : { caFile: file(read(tls.ca_file)) }),
        ...(tls?.server_name === undefined ? {} : { serverName: read(tls.server_name) })
      },
      channelBinding: 'prefer',
      ignored: []
    }
  };
}

// The settings of a connection written as a `url`: the address's parts, and its TLS from its
// parameters
function fromUrl(
  text: string,
  variable: string,
  file: (path: string) => string
): { settings: Settings } | { problem: string } {
  // 1. The address, taken apart
  const parsed = parseUrl(text, variable);
  if ('problem' in parsed) {
    return parsed;
  }

  // 2. Its TLS, as libpq would read its `sslmode` and `sslrootcert`
  const { url } = parsed;
  const tls = urlTls(url.sslmode, url.sslrootcert, variable, url.host, file);
  if ('problem' in tls) {
    return tls;
  }

  // 3. The settings, binding the channel when the server offers it, unless the address says
  // otherwise, as libpq does
  return {
    settings: {
      url: variable,
      host: url.host,
      port: url.port,
      database: url.database,
      user: url.user,
      ...(url.password === undefined ? {} : { password: url.password }),
      tls,
      channelBinding: url.channelBinding ?? 'prefer',
      ignored: url.ignored
    }
  };
}

// A port written in the file, or read from a variable, which must hold one of TCP's
function portOf(
  written: number | { env: string },
  read: (value: { env: string }) => string
): number | { problem: string } {
  // Written in the file: the schema has held it to TCP's ports
  if (typeof written === 'number') {
    return written;
  }

  // Read from a variable: its text must be one of them
  const port = Number(read(written));
  return Number.isInteger(port) && port >= 1 && port <= 65535
    ? port
    : { problem: `${written.env} holds no port: a port is a number from 1 to 65535.` };
}
