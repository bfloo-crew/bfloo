// The latest moment a run that replays migrations can still be going (as of 2026-12-23), which the
// container and the checkouts it makes carry, so a run that can't see its process knows when they
// are nobody's

import { MS_PER_DAY, TIMED_COMMANDS } from './constants.ts';

/**
 * Says until when a run that starts now can be going at the very most: a day, for everything that
 * has a limit of its own or needs none (an image pulled, a database read, the clocks of two
 * machines apart), and the whole time limit of each command it runs.
 *
 * @param timeLimit - The time each command may run, in milliseconds (`ReplayInput.timeLimit`).
 * @param now - When the run starts, in milliseconds since 1970; left out: now.
 * @returns The moment, in milliseconds since 1970.
 */
export function latestEndOf(timeLimit: number, now: number = Date.now()): number {
  return now + MS_PER_DAY + TIMED_COMMANDS * timeLimit;
}
