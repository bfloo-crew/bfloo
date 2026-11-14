// How to reach one database: a config's connection, its variables filled in, made into the settings
// every connection is opened with, a URL and parts alike. Its TLS is decided by `urlTls` and
// `defaultMode`

import type { z } from 'zod';

import type { Config_ConnectionSchema } from '../config/schema/connection.ts';
import { variablesIn } from '../config/schema/values.ts';
import { type ChannelBinding, DEFAULT_PORT } from '../lib/postgres.ts';
import { asKey, asVariable, say, type Words } from '../lib/utils/words.ts';
import { projectPath } from '../project/find.ts';
import { defaultMode, type TlsSettings, unverified, urlTls } from './tls.ts';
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

/**
 * Lists the variables a connection reads that have no value among those given: what keeps it from
 * being set up on this machine.
 *
 * @param connection - The connection, as the config gives it.
 * @param values - The value of each variable that has one, by name (`resolveEnvironment`).
 * @returns Each such variable, once, in the order the config first writes them; none when every
 * one has a value.
 */
export function unsetVariables(
  connection: z.infer<typeof Config_ConnectionSchema>,
  values: ReadonlyMap<string, string>
): string[] {
  return [...new Set(variablesIn(connection))].filter((name) => !values.has(name));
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
 * - **Unverified TLS** (`require` or `disable`) to a host other than this machine is refused
 *   (`unverified`), unless the connection says `allow_unverified_tls: true`: nothing would check
 *   it reaches the server it names. Its refusal says so (`unverified: true`), and carries that
 *   key as its `fix`.
 *
 * **Problems**, each naming the variable it came from, never a value: a variable not set; an
 * address `parseUrl` refuses; a weak, unknown or contradicting TLS mode; unverified TLS not
 * allowed; a port no port is; a host that is a Unix socket.
 *
 * @param connection - The connection, as the config gives it.
 * @param values - The value of each variable it reads, by name, none empty (`resolveEnvironment`).
 * @param root - The project's folder, which a relative certificate authority's file is found from.
 * @returns The settings, or what is wrong with them, with the text that puts it right when there is
 * some, and `unverified: true` when it is unverified TLS not allowed.
 */
export function connectionSettings(
  connection: z.infer<typeof Config_ConnectionSchema>,
  values: ReadonlyMap<string, string>,
  root: string
): { settings: Settings } | { problem: Words; fix?: readonly string[]; unverified?: true } {
  // 1. Every variable it reads, set. They are resolved before it is made; one still missing is
  // said all the same, as this function can be given any values
  const [missing] = unsetVariables(connection, values);
  if (missing !== undefined) {
    return { problem: say`${asVariable(missing)} isn't set.` };
  }

  // 2. A value as the config writes it or as its variable holds it, and a file the config names
  // as found from the project's folder
  const read = (value: string | { env: string }) =>
    typeof value === 'string' ? value : (values.get(value.env) ?? '');
  const file = (path: string) => projectPath(root, path);

  // 3. A `url` makes its settings on its own, held to the rule of unverified TLS like parts
  const allowed = connection.allow_unverified_tls === true;
  if ('url' in connection) {
    return refusingUnverified(fromUrl(read(connection.url), connection.url.env, file), allowed);
  }

  // 4. Parts: a host reached over TCP, and the port as written, as read, or the default
  const host = read(connection.host);
  if (host.startsWith('/')) {
    return { problem: say`The host '${host}' is a Unix socket: bfloo connects over TCP.` };
  }
  const port = connection.port === undefined ? DEFAULT_PORT : portOf(connection.port, read);
  if (typeof port !== 'number') {
    return port;
  }

  // 5. The settings, their TLS as the connection writes it or the mode chosen for its host, held to
  // the rule of unverified TLS
  const { tls } = connection;
  return refusingUnverified(
    {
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
    },
    allowed
  );
}

// The settings as made, or their refusal when their TLS leaves another machine's server unchecked
// (`unverified`) and the connection doesn't allow it, said in the words of the way it is written,
// with the key that allows it as the fix
function refusingUnverified(
  made: { settings: Settings } | { problem: Words },
  allowed: boolean
): { settings: Settings } | { problem: Words; fix?: readonly string[]; unverified?: true } {
  // 1. A problem already, a connection that allows it, or TLS that checks the server: as made
  if ('problem' in made || allowed || !unverified(made.settings.tls, made.settings.host)) {
    return made;
  }

  // 2. What the connection asks for, and what that leaves open, in its own words
  const { url, tls } = made.settings;
  const asked =
    url === undefined
      ? say`${asKey('tls.mode')} is ${tls.mode}`
      : say`${asVariable(url)} asks for sslmode=${tls.mode}`;
  const open =
    tls.mode === 'require'
      ? 'the connection is encrypted, but nothing checks it reaches your server'
      : "the connection isn't encrypted, and nothing checks it reaches your server";
  const instead =
    url === undefined ? say`Set ${asKey('tls.mode')} to verify-full` : 'Use sslmode=verify-full';

  // 3. The refusal, said to be this one, the key that allows it written out as the fix
  return {
    problem: say`${asked}: ${open}. ${instead}, or allow it for this connection in the configuration file with:`,
    fix: ['allow_unverified_tls: true'],
    unverified: true
  };
}

// The settings of a connection written as a `url`: the address's parts, and its TLS from its
// parameters
function fromUrl(
  text: string,
  variable: string,
  file: (path: string) => string
): { settings: Settings } | { problem: Words } {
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
): number | { problem: Words } {
  // Written in the file: the schema has held it to TCP's ports
  if (typeof written === 'number') {
    return written;
  }

  // Read from a variable: its text must be one of them
  const port = Number(read(written));
  return Number.isInteger(port) && port >= 1 && port <= 65535
    ? port
    : {
        problem: say`${asVariable(written.env)} holds no port: a port is a number from 1 to 65535.`
      };
}
