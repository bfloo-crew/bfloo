// The settings of what bfloo prints: the limits on how much of one thing it shows, and the exit
// codes: every code of a run's outcome, those of the signals, and that of a run not made

/**
 * Every code a run's own outcome can exit with, the list `ExitCode` is made from (its doc tells
 * what each means). The manual's `exit-codes.md` lists the same codes, and a spec holds the two
 * together (`output/exit-codes-docs.unit.spec.ts`).
 */
export const EXIT_CODES = [0, 1, 2, 3, 4] as const;

/**
 * The signals that cut a run short, each with the exit code a shell gives it, 128 and its number.
 * The entry point exits with these, and `exit-codes.md` lists them.
 */
export const SIGNAL_EXIT_CODES = [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129]
] as const;

/**
 * The exit code of a `bfloo review` or `bfloo gate` that could not be made (as of 2026-11-19): the
 * run could not be completed (a verdict may still have been printed, when only a file could not be
 * written), so a pipeline tells it from a verdict of no (`1`). The one place that spells it;
 * `refusal` and `withoutConfig` use it.
 */
export const COULD_NOT_BE_MADE = 4;

/**
 * The most problems of one file shown in full; past them, the rest are counted on a last line. A
 * hostile or mangled file can hold thousands, and the first ones are where to start.
 */
export const SHOWN_PROBLEMS = 20;
