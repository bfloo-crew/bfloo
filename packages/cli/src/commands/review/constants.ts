// The settings of `bfloo review`: where the throwaway database's address is read from, the
// defaults of the options left out, the time limit's bounds, and how many findings the text shows

/**
 * The variable that holds the throwaway database's address. It is a variable, never an option: an
 * option shows in the list of processes, with its password.
 */
export const DATABASE_VARIABLE = 'BFLOO_REPLAY_DATABASE_URL';

/** The pull request's head when `--head` is left out. */
export const DEFAULT_HEAD = 'HEAD';

/** The minutes each command may run when `--time-limit` is left out. */
export const DEFAULT_TIME_LIMIT_MINUTES = 10;

/** The milliseconds in a minute, to turn the time limit into the milliseconds a command may run. */
export const MS_PER_MINUTE = 60_000;

/**
 * The most minutes `--time-limit` takes: what fits in the 2^31 - 1 milliseconds a timer holds (as
 * of 2026-11-12), which is 35791. Above it a timer fires at once, and the command would be stopped
 * as it started.
 */
export const MAX_TIME_LIMIT_MINUTES = Math.floor((2 ** 31 - 1) / MS_PER_MINUTE);

/** The most findings the text lists; the rest are counted, and all are in the record. */
export const SHOWN_FINDINGS = 20;
