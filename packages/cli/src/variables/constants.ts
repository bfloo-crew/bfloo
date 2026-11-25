// The settings of a guess at a project's connection: the `.env` files it looks in, and the
// variable names a database's address goes by; and what the CLI hands `@bfloo/database`: its
// time limits, the PostgreSQL it works with, and the config's keys as messages name them

import type { VersionRange } from '@bfloo/database/connection/session';
import type { Limits, Names } from '@bfloo/database/connection/settings';
import { asKey, say } from '@bfloo/words';

import { POSTGRES_VERSIONS } from '../config/constants.ts';

/** The `.env` file of this machine's own values, which frameworks keep out of git. */
export const LOCAL_ENV_FILE = '.env.local';

/** The `.env` file every tool reads, when a project has one file of variables. */
export const ENV_FILE = '.env';

/**
 * The `.env` files a connection is guessed from, relative to the project's folder: those most
 * projects keep their local database's address in. In the order Next.js and dotenv-flow let them
 * override each other, the first winning (as of 2026-10-20; Vite puts `.env.development` before
 * `.env.local`): a config lists them so, and bfloo reads the value such an app does.
 */
export const GUESSED_ENV_FILES = [LOCAL_ENV_FILE, '.env.development', ENV_FILE];

/**
 * The variables a whole address is guessed from, in the order they are looked for: the common
 * name, then the one Vercel and Neon give (as of 2026-10-20).
 */
export const URL_NAMES = ['DATABASE_URL', 'POSTGRES_URL'];

/**
 * The variable a first config reads its address from when every one of `URL_NAMES` holds another
 * database's address: a name of bfloo's own, so the person is never told to change what their
 * app reads.
 */
export const OWN_URL_NAME = 'BFLOO_DATABASE_URL';

/**
 * The sets of variables an address in parts is guessed from, in the order they are looked for:
 * the common `DB_*` names, then libpq's own. Host, name and user are needed; port and password
 * are written only when set.
 */
export const PART_NAMES = [
  { host: 'DB_HOST', port: 'DB_PORT', name: 'DB_NAME', user: 'DB_USER', password: 'DB_PASSWORD' },
  { host: 'PGHOST', port: 'PGPORT', name: 'PGDATABASE', user: 'PGUSER', password: 'PGPASSWORD' }
];

/** How long the CLI lets connecting and each query take, in milliseconds (10 000: ten seconds). */
export const CONNECTION_LIMITS: Limits = { connect: 10_000, query: 10_000 };

/**
 * The PostgreSQL major versions the CLI works with, the ends included: a server running another
 * is refused, as what bfloo reads from it can't be trusted there. Bfloo's choice, not
 * PostgreSQL's (15 to 18, as of 2026-11-25; 16 alone before). Every major in it has an image
 * (`POSTGRES_IMAGES`). It is the range a database's `postgres_version` takes in the config
 * (`POSTGRES_VERSIONS`, which `config` can hold as it can't import this area), so the two cannot
 * differ (as of 2026-11-25).
 */
export const SUPPORTED_VERSIONS: VersionRange = POSTGRES_VERSIONS;

/**
 * The words of `bfloo/config.yaml`'s keys as the connection's messages name them: the keys marked,
 * `allow_unverified_tls` with its value, and the password's written out.
 */
export const CONFIG_NAMES: Names = {
  tlsMode: [asKey('tls.mode')],
  caFile: [asKey('tls.ca_file')],
  serverName: [asKey('tls.server_name')],
  allowUnverified: say`${asKey('allow_unverified_tls')}: true`,
  password: ['password: { env: … }']
};
