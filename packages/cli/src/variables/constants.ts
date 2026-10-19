// The settings of a guess at a project's connection: the `.env` files it looks in, and the
// variable names a database's address goes by

/**
 * The `.env` files a connection is guessed from, relative to the project's folder: those most
 * projects keep their local database's address in. In the order frameworks let them override
 * each other (Next.js, Vite, dotenv-flow, as of 2026-10-20), the first winning: a config lists
 * them so, and bfloo reads the value the app does.
 */
export const GUESSED_ENV_FILES = ['.env.local', '.env.development', '.env'];

/**
 * The variables a whole address is guessed from, in the order they are looked for: the common
 * name, then the one Vercel and Neon give (as of 2026-10-20).
 */
export const URL_NAMES = ['DATABASE_URL', 'POSTGRES_URL'];

/**
 * The sets of variables an address in parts is guessed from, in the order they are looked for:
 * the common `DB_*` names, then libpq's own. Host, name and user are needed; port and password
 * are written only when set.
 */
export const PART_NAMES = [
  { host: 'DB_HOST', port: 'DB_PORT', name: 'DB_NAME', user: 'DB_USER', password: 'DB_PASSWORD' },
  { host: 'PGHOST', port: 'PGPORT', name: 'PGDATABASE', user: 'PGUSER', password: 'PGPASSWORD' }
];
