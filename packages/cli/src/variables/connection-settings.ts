// How to reach one database: a config's connection, its variables filled in, made into the settings
// every connection is opened with, a URL and parts alike. Its TLS is decided by `urlTls` and
// `defaultMode`, and what may be sent to its host by `strayValues`

import type { z } from 'zod';

import type { Settings } from '@bfloo/database/connection/settings';
import { defaultMode, isThisMachine, unverified, urlTls } from '@bfloo/database/connection/tls';
import { parseUrl } from '@bfloo/database/connection/url';
import { DEFAULT_PORT, type TlsMode } from '@bfloo/database/lib/postgres';
import { asKey, asName, asVariable, say, type Words } from '@bfloo/words';

import type { Config_ConnectionSchema } from '../config/schema/connection.ts';
import { variablesIn } from '../config/schema/values.ts';
import { projectPath } from '../project/find.ts';
import { CONFIG_NAMES, CONNECTION_LIMITS } from './constants.ts';
import { strayValues, type ValueField, type Whereabouts } from './destination.ts';
import type { Found } from './resolve.ts';

/** The project a connection is of: where its files are found, and whose each `.env` file is. */
export interface ConnectionProject extends Whereabouts {
  /** The project's folder, which a relative certificate authority's file is found from. */
  root: string;
}

/** Why a connection's settings could not be made, with what puts it right when there is some. */
export interface RefusedConnection {
  /** What is wrong, never with a variable's value. */
  problem: Words;
  /** Where the host and each value come from, when a value would go astray (`strayValues`). */
  fields?: readonly ValueField[];
  /**
   * What to do, a lowercase phrase without a full stop: for a value that is no address at all (as
   * of 2026-12-23), or one that would go astray (as of 2026-12-24).
   */
  next?: Words;
  /** The text to write that puts it right, a line each. */
  fix?: readonly string[];
  /** Set when it is unverified TLS the connection doesn't allow. */
  unverified?: true;
}

/**
 * Lists the variables a connection reads that have no value among those given: what keeps it from
 * being set up on this machine.
 *
 * @param connection - The connection, as the config gives it.
 * @param found - Each variable that has a value, by name (`resolveEnvironment`).
 * @returns Each such variable, once, in the order the config first writes them; none when every
 * one has a value.
 */
export function unsetVariables(
  connection: z.infer<typeof Config_ConnectionSchema>,
  found: ReadonlyMap<string, Found>
): string[] {
  return [...new Set(variablesIn(connection))].filter((name) => !found.has(name));
}

/**
 * Names the variable that gives a connection's password: its whole address's variable for a
 * connection written as a `url` (the password is in the address), or the variable its `password`
 * reads.
 *
 * @param connection - The connection, as the config gives it.
 * @returns The variable's name; `undefined` when the connection reads its password from none (a
 * connection with no `password`).
 */
export function passwordVariable(
  connection: z.infer<typeof Config_ConnectionSchema>
): string | undefined {
  return 'url' in connection ? connection.url.env : connection.password?.env;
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
 * - **Unverified TLS** (`require`, `disable`, or `verify-ca` with no authority's file) to a host
 *   other than this machine is refused
 *   (`unverified`), unless the connection says `allow_unverified_tls: true`: nothing would check
 *   it reaches the server it names. Its refusal says so (`unverified: true`), and carries that
 *   key as its `fix`.
 * - **A value of the person's own** goes to a host other than this machine only when the host is
 *   the person's too (`strayValues`, as of 2026-12-24). Its refusal carries the host and each
 *   value with where they come from (`fields`), and what to do (`next`).
 *
 * **Problems**, each naming the variable it came from, never a value: a variable not set; an
 * address `parseUrl` refuses; a weak, unknown or contradicting TLS mode; unverified TLS not
 * allowed; a port no port is; a host that is a Unix socket; a value that would go astray.
 *
 * @param connection - The connection, as the config gives it.
 * @param found - Each variable it reads, by name, with its value, none empty, and where that comes
 * from (`resolveEnvironment`).
 * @param project - The project the connection is of ({@link ConnectionProject}).
 * @returns The settings, or what is wrong with them ({@link RefusedConnection}).
 */
export function connectionSettings(
  connection: z.infer<typeof Config_ConnectionSchema>,
  found: ReadonlyMap<string, Found>,
  project: ConnectionProject
): { settings: Settings } | RefusedConnection {
  // 1. Every variable it reads, set. They are resolved before it is made; one still missing is
  // said all the same, as this function can be given any values
  const [missing] = unsetVariables(connection, found);
  if (missing !== undefined) {
    return { problem: say`${asVariable(missing)} isn't set.` };
  }

  // 2. A value as the config writes it or as its variable holds it, and a file the config names
  // as found from the project's folder
  const read = (value: string | { env: string }) =>
    typeof value === 'string' ? value : (found.get(value.env)?.value ?? '');
  const file = (path: string) => projectPath(project.root, path);

  // 3. A `url` makes its settings on its own, held to the rule of unverified TLS like parts
  const allowed = connection.allow_unverified_tls === true;
  if ('url' in connection) {
    return refusingUnverified(fromUrl(read(connection.url), connection.url.env, file), allowed);
  }

  // 4. Parts: a host reached over TCP, and the port as written, as read, or the default
  const host = read(connection.host);
  if (host.startsWith('/')) {
    return { problem: say`The host ${asName(host)} is a Unix socket: bfloo connects over TCP.` };
  }
  const port = connection.port === undefined ? DEFAULT_PORT : portOf(connection.port, read);
  if (typeof port !== 'number') {
    return port;
  }

  // 5. Nothing of the person's own to another machine that only the project names
  const stray = isThisMachine(host) ? undefined : strayValues(connection, found, project);
  if (stray !== undefined) {
    return stray;
  }

  // 6. The settings, their TLS as the connection writes it or the mode chosen for its host, held to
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
        ignored: [],
        limits: CONNECTION_LIMITS,
        names: CONFIG_NAMES
      }
    },
    allowed
  );
}

// The settings as made, or their refusal when their TLS leaves another machine's server unchecked
// (`unverified`) and the connection doesn't allow it, said in the words of the way it is written,
// with the key that allows it as the fix
function refusingUnverified(
  made: { settings: Settings } | { problem: Words; next?: Words },
  allowed: boolean
): { settings: Settings } | RefusedConnection {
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
  const { open, parts, address } = leftOpen(tls.mode);
  const instead = url === undefined ? parts : address;

  // 3. The refusal, said to be this one, the key that allows it written out as the fix
  return {
    problem: say`${asked}: ${open}. ${instead}, or allow it for this connection in the configuration file`,
    fix: ['allow_unverified_tls: true'],
    unverified: true
  };
}

// What a mode that `unverified` refuses leaves open, and what to write instead, for a connection
// in parts and for an address. Without the authority's file, `verify-ca` takes any certificate a
// public authority signed, so its way out is the file or `verify-full`
function leftOpen(mode: TlsMode): { open: string; parts: Words; address: Words } {
  if (mode === 'verify-ca') {
    return {
      open: "without the authority's file, any certificate a public authority signed is taken, so nothing checks it reaches your server",
      parts: say`Set ${asKey('tls.ca_file')} to the authority's file, or ${asKey('tls.mode')} to verify-full`,
      address: say`Give sslrootcert the authority's file, or use sslmode=verify-full`
    };
  }
  return {
    open:
      mode === 'require'
        ? 'the connection is encrypted, but nothing checks it reaches your server'
        : "the connection isn't encrypted, and nothing checks it reaches your server",
    parts: say`Set ${asKey('tls.mode')} to verify-full`,
    address: say`Use sslmode=verify-full`
  };
}

// The settings of a connection written as a `url`: the address's parts, and its TLS from its
// parameters
function fromUrl(
  text: string,
  variable: string,
  file: (path: string) => string
): { settings: Settings } | { problem: Words; next?: Words } {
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
  // otherwise, as libpq does; the CLI's time limits and the config's key names with them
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
      ignored: url.ignored,
      limits: CONNECTION_LIMITS,
      names: CONFIG_NAMES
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
