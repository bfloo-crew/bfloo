// A project's connection guessed from the variables it already sets: in its `.env` files, then in
// the shell, under the names tools and hosts give a database's address. Only the names are kept,
// never a value, so the config written from a guess reads them as `{ env: NAME }`; a value is
// read only to tell what it is. Decided here from files read elsewhere (`readEnvFiles`), so every
// case is a unit test

import type { z } from 'zod';

import { DEFAULT_PORT, URL_SCHEMES } from '@bfloo/database/lib/postgres';

import type { Config_ConnectionSchema } from '../config/schema/connection.ts';
import { ENV_FILE, LOCAL_ENV_FILE, OWN_URL_NAME, PART_NAMES, URL_NAMES } from './constants.ts';
import type { EnvFile } from './env-files.ts';

/** A connection found where its variables are set. */
export interface FoundConnection {
  /**
   * Every `.env` file that sets its variables, as listed, in the order given: the first wins
   * where two set the same. None when only the shell sets them.
   */
  files: string[];
  /** The connection, as the config writes it: every value read from a variable. */
  connection: z.infer<typeof Config_ConnectionSchema>;
}

/** A connection guessed, with the others found that reach the same address. */
export interface GuessedConnection extends FoundConnection {
  /**
   * The other connections found whose values reach the same server, database and role, as
   * Vercel and Neon set one address under several names: one guess, not a choice. In the order
   * found; none when no other does.
   */
  alsoSet: FoundConnection[];
}

/** A `.env` file looked in that is there, but can't be read. */
export interface UnreadableFile {
  /** The file, as listed. */
  file: string;
  /** Why, in a few words, such as `permission denied`. */
  reason: string;
  /** The system's code for why, such as `EACCES`, or `EISDIR` for a folder. */
  code: string;
}

/** A variable of `URL_NAMES` set to an address that isn't PostgreSQL's, so not guessed from. */
export interface PassedOver {
  /** The variable's name. */
  name: string;
  /** The `.env` file that sets it, as listed; left out when it is the shell's. */
  file?: string;
}

/** What a guess at a project's connection found. */
export interface Guesses {
  /** Every connection guessed, likeliest first; none when nothing sets a PostgreSQL address. */
  guesses: GuessedConnection[];
  /** Each file looked in that is there but can't be read, in the order given. */
  unreadable: UnreadableFile[];
  /** Each whole address set to another database's, in the order found: files, then the shell. */
  passedOver: PassedOver[];
}

// A connection, as the config writes it
type Connection = z.infer<typeof Config_ConnectionSchema>;

/**
 * Guesses a project's connection from the variables it sets, and names the files it couldn't
 * read and the addresses it passed over.
 *
 * **Where:** each `.env` file in the order given, then the shell; in each, every whole address
 * (`URL_NAMES`), then every set of parts (`PART_NAMES`). A guess's place is where it is first
 * found, so the first is the likeliest.
 *
 * **Counted:**
 * - A whole address only when it is PostgreSQL's, by its scheme, `postgres://` or
 *   `postgresql://`, even one bfloo can't read whole (`bfloo ping` says why): a MySQL or SQLite
 *   `DATABASE_URL`, or an unexpanded `${OTHER}`, is passed over, and named in `passedOver`. The
 *   value is read only to tell; a guess never holds it.
 * - A set of parts only when its host, name and user are all set in one place: a file, or the
 *   shell. Its port and password are written when set in that same place.
 * - A variable set only to nothing is not set, as `bfloo env` counts it. A value cut short by an
 *   unquoted `#` is still set: the guess names the variable, and `bfloo env` warns of the cut.
 *
 * **One guess, every file:** the same variables set in several files are one guess listing each
 * of them. Set in the shell too, the guess is the files', as their names are already in it.
 *
 * **One guess, one address:** guesses whose values, as `bfloo` would read them (the shell's
 * first, then the first file's, read as `bfloo ping` reads an address), reach the same host,
 * port, database and role are one guess: the likeliest, with the others in its `alsoSet`. A value
 * that can't be read as an address, such as one with a `%` that isn't an escape, is never the
 * same as another.
 *
 * @param files - The `.env` files looked in, by their paths as listed, in the order a config is to
 * list them, read by `readEnvFiles` (`GUESSED_ENV_FILES`). A missing file is passed over.
 * @param shell - The shell's variables.
 * @returns What was found ({@link Guesses}).
 */
export function guessConnections(
  files: ReadonlyMap<string, EnvFile>,
  shell: Readonly<Record<string, string | undefined>>
): Guesses {
  // 1. Each file's connections, in order, one per connection with every file that sets it; the
  // files that couldn't be read, and the addresses passed over
  const found = new Map<string, FoundConnection>();
  const unreadable: UnreadableFile[] = [];
  const passedOver: PassedOver[] = [];
  for (const [file, read] of files) {
    if (read.found === 'unreadable') {
      unreadable.push({ file, reason: read.reason, code: read.code });
    }

    // A connection already found gains this file; a new one starts with it
    if (read.found === 'file') {
      const valueOf = (name: string) => read.values.get(name)?.value;
      passedOver.push(...notPostgres(valueOf).map((name) => ({ name, file })));
      for (const connection of connectionsIn(valueOf)) {
        const known = found.get(keyOf(connection));
        if (known === undefined) {
          found.set(keyOf(connection), { files: [file], connection });
        } else {
          known.files.push(file);
        }
      }
    }
  }

  // 2. The shell's connections after them, less those a file already gave
  const fromShell = (name: string) => shell[name];
  passedOver.push(...notPostgres(fromShell).map((name) => ({ name })));
  for (const connection of connectionsIn(fromShell)) {
    if (!found.has(keyOf(connection))) {
      found.set(keyOf(connection), { files: [], connection });
    }
  }

  // 3. Those reaching one address folded into the first of them, in the order first found
  return { guesses: folded([...found.values()], files, shell), unreadable, passedOver };
}

/** The `.env` file a first config lists when no connection was guessed, and why. */
export interface FallbackFile {
  /** The file, as a config lists it: `.env.local` or `.env`. */
  file: string;
  /**
   * Why `.env` was passed over for `.env.local`: it is a `folder`, as a Python project's
   * virtualenv often is, or `tracked` by git, so a password set in it would be committed; left
   * out when it wasn't.
   */
  envPassedOver?: 'folder' | 'tracked';
}

/**
 * Gives the `.env` file a first config lists when no connection was guessed, for the person to
 * set its address in: `.env.local` when it is there, as frameworks keep this machine's values in
 * it, out of git; otherwise `.env`, unless it is a folder or git tracks it, when `.env.local` it
 * is.
 *
 * @param files - The `.env` files looked in, as `readEnvFiles` read them (`GUESSED_ENV_FILES`).
 * @param envTracked - Whether git tracks `.env`.
 * @returns The file, and why `.env` was passed over, if it was ({@link FallbackFile}).
 */
export function fallbackFile(
  files: ReadonlyMap<string, EnvFile>,
  envTracked: boolean
): FallbackFile {
  // 1. `.env.local` when it is there
  if (files.get(LOCAL_ENV_FILE)?.found === 'file') {
    return { file: LOCAL_ENV_FILE };
  }

  // 2. Otherwise `.env`, unless it is a folder or committed
  const env = files.get(ENV_FILE);
  if (env?.found === 'unreadable' && env.code === 'EISDIR') {
    return { file: LOCAL_ENV_FILE, envPassedOver: 'folder' };
  }
  return envTracked ? { file: LOCAL_ENV_FILE, envPassedOver: 'tracked' } : { file: ENV_FILE };
}

/**
 * Gives the variable a first config reads its address from when no connection was guessed:
 * `DATABASE_URL`, or the first of `URL_NAMES` not already holding another database's address, or,
 * every one of them holding one, `OWN_URL_NAME`: the person is never told to change what their
 * app reads.
 *
 * @param passedOver - The addresses passed over, as `guessConnections` names them.
 * @returns The variable's name.
 */
export function fallbackVariable(passedOver: readonly PassedOver[]): string {
  const taken = new Set(passedOver.map(({ name }) => name));
  return URL_NAMES.find((name) => !taken.has(name)) ?? OWN_URL_NAME;
}

// Every connection one place's variables make, in the order they are looked for
function connectionsIn(valueOf: (name: string) => string | undefined): Connection[] {
  // 1. Each PostgreSQL address set whole
  const isSet = (name: string) => (valueOf(name) ?? '') !== '';
  const urls = URL_NAMES.filter((name) => isPostgres(valueOf(name))).map((name) => ({
    url: { env: name }
  }));

  // 2. Each set of parts whose host, name and user are set, with its port and password if they
  // are, its keys always in this order
  const parts = PART_NAMES.filter(
    (names) => isSet(names.host) && isSet(names.name) && isSet(names.user)
  ).map((names) => ({
    host: { env: names.host },
    ...(isSet(names.port) ? { port: { env: names.port } } : {}),
    name: { env: names.name },
    user: { env: names.user },
    ...(isSet(names.password) ? { password: { env: names.password } } : {})
  }));
  return [...urls, ...parts];
}

// The whole-address variables one place sets to something that isn't a PostgreSQL address
function notPostgres(valueOf: (name: string) => string | undefined): string[] {
  return URL_NAMES.filter((name) => (valueOf(name) ?? '') !== '' && !isPostgres(valueOf(name)));
}

// Whether a value is a PostgreSQL address, by its scheme, `postgres://` or `postgresql://`: as
// `URL` reads it, or, for one `URL` can't read (an unquoted `#` that cut a password, a port that
// isn't a number), as its text starts; it is still the guess, and `bfloo env` and `bfloo ping`
// say what is wrong with it
function isPostgres(value: string | undefined): boolean {
  // 1. Nothing to read
  if (value === undefined) {
    return false;
  }

  // 2. Read by `URL`: its protocol; otherwise the scheme its text starts with
  const url = URL.parse(value);
  if (url !== null) {
    return URL_SCHEMES.has(url.protocol);
  }
  const scheme = /^\s*([a-z][a-z0-9+.-]*:)\/\//i.exec(value)?.[1]?.toLowerCase();
  return scheme !== undefined && URL_SCHEMES.has(scheme);
}

// The connections found, each reaching an address an earlier one reaches folded into it, as
// `alsoSet`; the values read as bfloo would read them, the shell's first
function folded(
  found: readonly FoundConnection[],
  files: ReadonlyMap<string, EnvFile>,
  shell: Readonly<Record<string, string | undefined>>
): GuessedConnection[] {
  const guesses: { address: string | undefined; guess: GuessedConnection }[] = [];
  for (const connection of found) {
    // 1. Its value for a variable: the shell's, then the first of its files that sets it
    const valueOf = (name: string) => {
      const inShell = shell[name];
      if (inShell !== undefined && inShell !== '') {
        return inShell;
      }
      return connection.files
        .map((file) => {
          const read = files.get(file);
          return read?.found === 'file' ? read.values.get(name)?.value : undefined;
        })
        .find((value) => value !== undefined && value !== '');
    };

    // 2. Folded into an earlier guess reaching the same address, or a guess of its own
    const address = addressOf(connection.connection, valueOf);
    const same = guesses.find((earlier) => address !== undefined && earlier.address === address);
    if (same === undefined) {
      guesses.push({ address, guess: { ...connection, alsoSet: [] } });
    } else {
      same.guess.alsoSet.push(connection);
    }
  }
  return guesses.map(({ guess }) => guess);
}

// The host, port, database and role a connection reaches, as one key, from its variables'
// values, read as bfloo's own reader reads them (`parseUrl`); `undefined` when they can't be
// read as an address
function addressOf(
  connection: Connection,
  valueOf: (name: string) => string | undefined
): string | undefined {
  // 1. A whole address: one `URL` can't read, or whose query names a host (a socket, which bfloo
  // refuses), is no address to compare
  if ('url' in connection) {
    const url = URL.parse(valueOf(connection.url.env) ?? '');
    if (url === null || url.searchParams.has('host')) {
      return undefined;
    }

    // Its parts as bfloo reads them: percent-decoded, the database the role's when it names
    // none, an IPv6 host without its brackets; a `%` not followed by two hex digits, or bytes
    // that aren't UTF-8, make it one bfloo can't read either
    const user = decoded(url.username);
    const database = decoded(url.pathname.replace(/^\//, ''));
    if (user === undefined || database === undefined) {
      return undefined;
    }
    return keyOfAddress(
      url.hostname.replace(/^\[(.*)\]$/, '$1'),
      url.port,
      database === '' ? user : database,
      user
    );
  }

  // 2. Its parts, each read from its variable; a port left out is PostgreSQL's
  const read = (value: string | { env: string } | number | undefined) =>
    typeof value === 'object'
      ? valueOf(value.env)
      : value === undefined
        ? undefined
        : String(value);
  const host = read(connection.host);
  const name = read(connection.name);
  const user = read(connection.user);
  if (host === undefined || name === undefined || user === undefined) {
    return undefined;
  }
  return keyOfAddress(host, read(connection.port) ?? '', name, user);
}

// A part of an address, percent-decoded; `undefined` when it can't be, as the
// address reader of `@bfloo/database` (`parseUrl`) refuses it too
function decoded(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch (error) {
    if (error instanceof URIError) {
      return undefined;
    }
    throw error;
  }
}

// An address's host, port, database and role as one key: the host in lowercase, a port left
// out PostgreSQL's
function keyOfAddress(host: string, port: string, database: string, user: string): string {
  return JSON.stringify([
    host.toLowerCase(),
    port === '' ? String(DEFAULT_PORT) : port,
    database,
    user
  ]);
}

// A connection as one key, to find the same variables guessed twice; `connectionsIn` writes every
// connection's keys in one order, so the same variables always give the same key
function keyOf(connection: Connection): string {
  return JSON.stringify(connection);
}
