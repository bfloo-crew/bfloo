// The replay's named settings: the milliseconds in a minute, a second and a day, how many commands
// a replay times, the variable the address goes in, how much output is kept, and which of the
// person's variables are left out

/**
 * The milliseconds in a minute: `--time-limit` is given in minutes, and `pipeline` says a command
 * stopped at its limit in minutes (`pipeline/replay-problem.ts`).
 */
export const MS_PER_MINUTE = 60_000;

/** The milliseconds in a second, for a limit that is not a whole number of minutes. */
export const MS_PER_SECOND = 1000;

/** The milliseconds in a day, for the latest moment a run can still be going (`latestEndOf`). */
export const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

/**
 * The most commands of a team's that one replay runs, each with the whole time limit: the install
 * command and the migrate command, at the base and at the head.
 */
export const TIMED_COMMANDS = 4;

/** The variable the throwaway database's address is passed in, unless the caller names another. */
export const DEFAULT_URL_VARIABLE = 'DATABASE_URL';

/** The most bytes of a command's output kept: the last 64 KB. */
export const OUTPUT_KEPT = 64 * 1024;

/**
 * The person's variables that libpq reads (`PGHOST`, `PGDATABASE`, `PGPASSWORD`, …) and are not
 * passed on: a tool that connects through libpq would otherwise reach the person's own database,
 * not the throwaway one.
 */
export const LIBPQ_VARIABLE = /^PG[A-Z]/;
