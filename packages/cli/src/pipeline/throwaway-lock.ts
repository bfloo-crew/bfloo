// What a run says when another run holds the lock on the throwaway database it was given (as of
// 2026-11-23): two runs replaying on one database would see each other's tables, so the second is
// refused before it reads or runs anything

import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import { asVariable, say } from '@bfloo/words';

import { DATABASE_VARIABLE } from './constants.ts';
import type { RunProblem } from './types.ts';

/**
 * Says that another bfloo run is using the throwaway database, as a problem of the run: `another
 * bfloo run is using the throwaway database`, its address (`host:port/database`, never the user or
 * the password) and the two ways out.
 *
 * @param settings - How the throwaway database is reached, for its address.
 * @returns The problem, which ends the run as `no_database`.
 */
export function lockedProblem(settings: Settings): RunProblem {
  return {
    what: say`another bfloo run is using the throwaway database`,
    fields: [{ label: 'address', value: [`${placeOf(settings)}/${settings.database}`] }],
    next: say`give each run its own database in ${asVariable(DATABASE_VARIABLE)}, or leave it unset so bfloo starts one.`
  };
}
