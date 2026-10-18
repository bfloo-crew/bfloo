// How to reach one database: a config's connection, its variables filled in, made into the settings
// every connection is opened with, a URL and parts alike. The TLS rules are decided here, once

import { isAbsolute, join } from 'node:path';
import type { z } from 'zod';

import { type Config_Schema, TLS_MODES, WEAK_MODES } from '../config/schema/file.ts';
import { variablesIn } from '../variables/resolve.ts';
import { parseUrl } from './url.ts';

/**
 * How to reach one database, whichever way the config writes it. It holds the password: for
 * connecting, never for printing.
 */
export interface Settings {
  /** The variable that holds the address, for a connection written as a `url`; left out for parts. */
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
  /** How the connection is encrypted. */
  tls: {
    /** The mode, as written or as bfloo chose it. */
    mode: (typeof TLS_MODES)[number];
    /** Whether bfloo chose the mode, as nothing wrote one: `verify-full`, or `disable` locally. */
    chosen: boolean;
    /** The certificate authority's file, absolute; left out for the authorities Bun trusts. */
    caFile?: string;
    /** The name the server's certificate must hold, when it isn't the host. */
    serverName?: string;
  };
  /**
   * SCRAM channel binding, as an address's `channel_binding` asks: `prefer` when it asks nothing,
   * as libpq does. `pg` binds whenever the server offers it and can't refuse one that doesn't, so
   * `require` holds only as far as the server offers (as of 2026-10-18).
   */
  channelBinding: 'disable' | 'prefer' | 'require';
  /** The parameters of the address bfloo doesn't use, by name, such as `pgbouncer`. */
  ignored: string[];
}

// This machine, by the names it is reached by. No certificate a server on it could present would
// match a public authority, and its traffic never leaves it, so its connections are not encrypted
// unless the config says so
const LOCAL = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Makes the settings one database is reached with, from its connection in the config and the
 * values of the variables it reads.
 *
 * - **A `url`** is taken apart (`parseUrl`). Its `sslmode` and `sslrootcert` keep libpq's
 *   meanings: `require` encrypts and checks nothing, but checks the certificate's signer when
 *   `sslrootcert` names an authority, as libpq does; `sslrootcert=system` asks for the
 *   authorities Bun trusts, and `verify-full`.
 * - **Parts** are taken as written or from their variables; the port is 5432 when left out.
 * - **TLS** is `verify-full` when nothing writes a mode, but `disable` for `localhost`, `127.0.0.1`
 *   and `::1`. libpq's `allow` and `prefer` are refused: they may connect without encryption. A
 *   relative certificate authority's file is found from the project's folder.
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
  connection: z.infer<typeof Config_Schema>['environments'][string]['connections'][string],
  values: ReadonlyMap<string, string>,
  root: string
): { settings: Settings } | { problem: string } {
  // A connection's variables are resolved before it is made; one still missing is said all the
  // same, as this function can be given any values
  const missing = variablesIn(connection).find((name) => !values.has(name));
  if (missing !== undefined) {
    return { problem: `${missing} isn't set.` };
  }
  const read = (value: string | { env: string }) =>
    typeof value === 'string' ? value : (values.get(value.env) ?? '');
  const file = (path: string) => (isAbsolute(path) ? path : join(root, path));

  if ('url' in connection) {
    return fromUrl(read(connection.url), connection.url.env, file);
  }

  const host = read(connection.host);
  if (host.startsWith('/')) {
    return { problem: `The host '${host}' is a Unix socket: bfloo connects over TCP.` };
  }
  const port = connection.port === undefined ? 5432 : portOf(connection.port, read);
  if (typeof port !== 'number') {
    return port;
  }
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

function fromUrl(
  text: string,
  variable: string,
  file: (path: string) => string
): { settings: Settings } | { problem: string } {
  const parsed = parseUrl(text, variable);
  if ('problem' in parsed) {
    return parsed;
  }
  const { url } = parsed;
  const tls = urlTls(url.sslmode, url.sslrootcert, variable, url.host, file);
  if ('problem' in tls) {
    return tls;
  }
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

// The mode bfloo chooses for a host no mode is written for
function defaultMode(host: string): 'disable' | 'verify-full' {
  return LOCAL.has(host.toLowerCase().replace(/\.$/, '')) ? 'disable' : 'verify-full';
}

// A port written in the file, or read from a variable, which must hold one
function portOf(
  written: number | { env: string },
  read: (value: { env: string }) => string
): number | { problem: string } {
  if (typeof written === 'number') {
    return written;
  }
  const port = Number(read(written));
  return Number.isInteger(port) && port >= 1 && port <= 65535
    ? port
    : { problem: `${written.env} holds no port: a port is a number from 1 to 65535.` };
}

// An address's TLS, from its `sslmode` and `sslrootcert`, in libpq's words
function urlTls(
  sslmode: string | undefined,
  sslrootcert: string | undefined,
  variable: string,
  host: string,
  file: (path: string) => string
): Settings['tls'] | { problem: string } {
  if (sslmode !== undefined && WEAK_MODES.has(sslmode)) {
    return {
      problem:
        `${variable} asks for sslmode=${sslmode}, which may connect without encryption and never ` +
        'checks the server: use sslmode=require, or verify-full to check it too.'
    };
  }
  const written = TLS_MODES.find((known) => known === sslmode);
  if (sslmode !== undefined && written === undefined) {
    return {
      problem:
        `${variable} asks for sslmode=${sslmode}: it is disable, require, verify-ca or ` +
        'verify-full.'
    };
  }

  if (sslrootcert === 'system') {
    // libpq's rule: the authorities everyone trusts are only worth checking a name against
    if (written !== undefined && written !== 'verify-full') {
      return {
        problem: `${variable} gives sslrootcert=system, which needs sslmode=verify-full, or none.`
      };
    }
    return { mode: 'verify-full', chosen: false };
  }
  const caFile = sslrootcert === undefined ? {} : { caFile: file(sslrootcert) };
  if (written === undefined) {
    return { mode: defaultMode(host), chosen: true, ...caFile };
  }
  // libpq checks the certificate's signer for require too, when an authority is named
  return {
    mode: written === 'require' && sslrootcert !== undefined ? 'verify-ca' : written,
    chosen: false,
    ...caFile
  };
}
