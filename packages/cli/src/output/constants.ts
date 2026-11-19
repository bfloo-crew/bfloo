// The settings of what bfloo prints: the limits on how much of one thing it shows, and the exit
// code of a run that could not be made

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
