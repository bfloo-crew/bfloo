// How long a step took, in words a line can end with

// How many milliseconds make a second
const SECOND_MS = 1000;

// How many seconds make a minute
const MINUTE_SECONDS = 60;

// How many tenths of a second make a second
const TENTHS_PER_SECOND = 10;

/**
 * How long something took, short: seconds with a tenth under a minute (`2.1s`), minutes and
 * whole seconds from a minute on (`1m 03s`).
 *
 * @param ms - The time, in milliseconds; below 0 is taken as 0.
 * @returns The words, such as `0.4s`, `59.9s` or `1m 03s`.
 */
export function durationText(ms: number): string {
  // 1. Rounded to the tenth of a second the words will show, so 59.96 s is a minute, not `60.0s`
  const tenths = Math.round(Math.max(ms, 0) / (SECOND_MS / TENTHS_PER_SECOND));
  if (tenths < MINUTE_SECONDS * TENTHS_PER_SECOND) {
    return `${(tenths / TENTHS_PER_SECOND).toFixed(1)}s`;
  }

  // 2. A minute or more: whole seconds
  const seconds = Math.round(Math.max(ms, 0) / SECOND_MS);
  const rest = String(seconds % MINUTE_SECONDS).padStart(2, '0');
  return `${Math.floor(seconds / MINUTE_SECONDS)}m ${rest}s`;
}
