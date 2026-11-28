// What a run says about the lock on the throwaway database it was given (as of 2026-11-23): that
// another run holds it (two runs replaying on one database would see each other's tables, so the
// second is refused before it reads or runs anything), that it could not be taken, and that it was
// lost during the run

import type { Failure } from '@bfloo/database/connection/explain';
import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import { asKey, asVariable, say } from '@bfloo/words';

import { DATABASE_VARIABLE } from './constants.ts';
import type { RunProblem } from './types.ts';

/**
 * Says that the lock on the throwaway database could not be taken, as a problem of the run (as of
 * 2026-11-28): the address can't be reached, the server refuses a setting the lock needs, or a
 * pooler refuses the lock's transaction (PgBouncer in statement mode). A run never replays on a
 * given database without holding the lock, so it ends here, before any command runs. The words
 * are the failure's own, as the address's version read said them before.
 *
 * @param failure - Why the take failed, in words (`takeLock`'s problem).
 * @returns The problem: `the throwaway database could not be locked`, why, and to check the
 * address or leave it unset; it ends the run as `no_database`.
 */
export function lockFailedProblem(failure: Failure): RunProblem {
  return {
    what: say`the throwaway database could not be locked`,
    fields: [{ label: 'why', value: failure.what }],
    next: say`check the address in ${asVariable(DATABASE_VARIABLE)}, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.`
  };
}

/**
 * How the loss of the lock was found out: `connection`, the lock's connection ended, failed or
 * was cut (`HeldLock.lost`), or `check`, the check before the outcome (`HeldLock.holds`) could
 * not confirm the lock held (it says it is not held, or gives no answer in time) with no
 * connection having said so.
 */
export type LockLoss = 'connection' | 'check';

/**
 * Says that the lock on the throwaway database was lost during the run, as a problem of the run
 * (as of 2026-11-28): another run may have replayed on the database meanwhile, so what this run
 * read is no verdict. It says what is known, how the loss was found out, and the ways the lock
 * can go: the server, a pooler's own idle limit or the network ended its connection.
 *
 * @param settings - How the throwaway database is reached, for its address.
 * @param how - How the loss was found out.
 * @returns The problem: `the throwaway database's lock was lost`, its address (no user, no
 * password), why, and to run it again and, if the lock is lost again, to give the database's
 * direct address or raise the pooler's idle limit for transactions (as of 2026-11-28); it ends the
 * run as `replay_failed`.
 */
export function lockLostProblem(settings: Settings, how: LockLoss): RunProblem {
  return {
    what: say`the throwaway database's lock was lost`,
    fields: [
      { label: 'address', value: [`${placeOf(settings)}/${settings.database}`] },
      {
        label: 'why',
        value:
          how === 'connection'
            ? [
                "the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it"
              ]
            : [
                "the check before the outcome could not confirm that the lock is still held (not held, or no answer in time), though its connection had not said it ended: a pooler's idle limit or the network may have dropped it"
              ]
      }
    ],
    next: say`run it again, and if the lock is lost again, set ${asVariable(DATABASE_VARIABLE)} to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's ${asKey('idle_transaction_timeout')}).`
  };
}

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
