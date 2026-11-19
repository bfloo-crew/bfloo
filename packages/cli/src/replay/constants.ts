// The replay's named settings: the milliseconds in a minute and a second, the variable the address goes in, how
// much output is kept and shown, and which of the person's variables are left out

/**
 * The milliseconds in a minute: `--time-limit` is given in minutes, and a command stopped at its
 * limit says it in minutes.
 */
export const MS_PER_MINUTE = 60_000;

/** The milliseconds in a second, for a limit that is not a whole number of minutes. */
export const MS_PER_SECOND = 1000;

/** The variable the throwaway database's address is passed in, unless the caller names another. */
export const DEFAULT_URL_VARIABLE = 'DATABASE_URL';

/** The most bytes of a command's output kept: the last 64 KB. */
export const OUTPUT_KEPT = 64 * 1024;

/** The most lines of a failed command's output a problem shows: the last ones. */
export const LINES_SHOWN = 20;

/**
 * The shortest password that is blanked out of a command's output. A shorter one would blank out
 * ordinary words; the whole address is blanked whatever its password.
 */
export const SHORTEST_SECRET = 4;

/**
 * The person's variables that libpq reads (`PGHOST`, `PGDATABASE`, `PGPASSWORD`, …) and are not
 * passed on: a tool that connects through libpq would otherwise reach the person's own database,
 * not the throwaway one.
 */
export const LIBPQ_VARIABLE = /^PG[A-Z]/;
