// A project's connection guessed from the variables it already sets: in its `.env` files, then in
// the shell, under the names tools and hosts give a database's address. Only the names are kept,
// never a value, so the config written from a guess reads them as `{ env: NAME }`. Decided here
// from files read elsewhere (`readEnvFiles`), so every case is a unit test

import type { z } from 'zod';

import type { Config_ConnectionSchema } from '../config/schema/connection.ts';
import { URL_SCHEMES } from '../lib/postgres.ts';
import { PART_NAMES, URL_NAMES } from './constants.ts';
import type { EnvFile } from './env-files.ts';

/** A connection guessed from where its variables are set. */
export interface GuessedConnection {
  /**
   * Every `.env` file that sets its variables, as listed, in the order given: the first wins
   * where two set the same. None when only the shell sets them.
   */
  files: string[];
  /** The connection, as the config writes it: every value read from a variable. */
  connection: z.infer<typeof Config_ConnectionSchema>;
}

/** A `.env` file looked in that is there, but can't be read. */
export interface UnreadableFile {
  /** The file, as listed. */
  file: string;
  /** Why, in a few words, such as `permission denied`. */
  reason: string;
}

/** What a guess at a project's connection found. */
export interface Guesses {
  /** Every connection guessed, likeliest first; none when nothing sets an address. */
  guesses: GuessedConnection[];
  /** Each file looked in that is there but can't be read, in the order given. */
  unreadable: UnreadableFile[];
}

// A connection, as the config writes it
type Connection = z.infer<typeof Config_ConnectionSchema>;

/**
 * Guesses a project's connection from the variables it sets, and names the files it couldn't
 * read.
 *
 * **Where:** each `.env` file in the order given, then the shell; in each, every whole address
 * (`URL_NAMES`), then every set of parts (`PART_NAMES`). A guess's place is where it is first
 * found, so the first is the likeliest.
 *
 * **Counted:**
 * - A whole address only when it is PostgreSQL's, `postgres://` or `postgresql://`: a MySQL or
 *   SQLite `DATABASE_URL`, or an unexpanded `${OTHER}`, is passed over. The value is read only to
 *   tell; a guess never holds it.
 * - A set of parts only when its host, name and user are all set in one place: a file, or the
 *   shell. Its port and password are written when set in that same place.
 * - A variable set only to nothing is not set, as `bfloo env` counts it. A value cut short by an
 *   unquoted `#` is still set: the guess names the variable, and `bfloo env` warns of the cut.
 *
 * **One guess, every file:** the same variables set in several files are one guess listing each
 * of them. Set in the shell too, the guess is the files', as their names are already in it.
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
  // 1. Each file's guesses, in order, one per connection with every file that sets it; and the
  // files that couldn't be read
  const found = new Map<string, GuessedConnection>();
  const unreadable: UnreadableFile[] = [];
  for (const [file, read] of files) {
    if (read.found === 'unreadable') {
      unreadable.push({ file, reason: read.reason });
    }
    // A connection already found gains this file; a new one starts with it
    if (read.found === 'file') {
      for (const connection of connectionsIn((name) => read.values.get(name)?.value)) {
        const known = found.get(keyOf(connection));
        if (known === undefined) {
          found.set(keyOf(connection), { files: [file], connection });
        } else {
          known.files.push(file);
        }
      }
    }
  }

  // 2. The shell's guesses after them, less those a file already gave
  for (const connection of connectionsIn((name) => shell[name])) {
    if (!found.has(keyOf(connection))) {
      found.set(keyOf(connection), { files: [], connection });
    }
  }

  // 3. Every guess in the order first found
  return { guesses: [...found.values()], unreadable };
}

// Every connection one place's variables make, in the order they are looked for
function connectionsIn(valueOf: (name: string) => string | undefined): Connection[] {
  // Each PostgreSQL address set whole
  const isSet = (name: string) => (valueOf(name) ?? '') !== '';
  const urls = URL_NAMES.filter((name) => isPostgres(valueOf(name))).map((name) => ({
    url: { env: name }
  }));

  // Each set of parts whose host, name and user are set, with its port and password if they are,
  // its keys always in this order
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

// Whether a value is a PostgreSQL address: one `URL` reads, with one of libpq's schemes
function isPostgres(value: string | undefined): boolean {
  const url = value === undefined ? null : URL.parse(value);
  return url !== null && URL_SCHEMES.has(url.protocol);
}

// A connection as one key, to find the same variables guessed twice; `connectionsIn` writes every
// connection's keys in one order, so the same variables always give the same key
function keyOf(connection: Connection): string {
  return JSON.stringify(connection);
}
