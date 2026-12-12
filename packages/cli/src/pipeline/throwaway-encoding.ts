// The encoding a replay's database must be in, and whether a throwaway is in it, said as a problem
// of the run when it is not (as of 2026-12-11): a text constant is stored as the bytes of its
// database's encoding, and the gate compares the bytes of the target's with those of the replay's,
// so a replay in another encoding would call the same text drift

import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import { asName, asVariable, say } from '@bfloo/words';

import { DATABASE_VARIABLE } from './constants.ts';
import type { ReplayExpectation, RunProblem } from './types.ts';

/** The encoding the target's database is in, and the name the words call that database by. */
export interface TargetEncoding {
  /** The encoding as PostgreSQL names it (`server_encoding`): `UTF8`, `LATIN1`. */
  encoding: string;
  /** The environment's name: `production`. */
  environment: string;
}

/**
 * Reads the encoding a replay's database must be in from what the replay expects.
 *
 * @param expected - What the replay is told of the major it runs on (`ReplayExpectation`).
 * @returns The target's encoding when the expectation's cause is the database a gate checks;
 * `undefined` for every other cause, as for `bfloo review`, which compares no database outside
 * the run with the replay's.
 */
export function targetEncodingOf(expected: ReplayExpectation): TargetEncoding | undefined {
  // Only the gate's cause carries an encoding; `follows` has no cause at all
  if ('because' in expected && expected.because.found === 'database') {
    return { encoding: expected.because.encoding, environment: expected.because.environment };
  }
  return undefined;
}

/**
 * Says that a throwaway database is in another encoding than the target, as a problem of the
 * run: `the throwaway database is in the encoding UTF8, and production is in LATIN1`, its
 * address (`host:port/database`, never the user or the password) and what to change. It is the
 * check of the encoding beside the check of the major (`throwawayVersionProblem`), for every
 * throwaway, started or given. A database bfloo started is made in the target's encoding
 * (`replayDatabaseOf`), so it never fails this check: if it does, that is a bug there.
 *
 * @param server - What the throwaway said of itself (`readServer`), which holds its encoding.
 * @param settings - How it is reached, for its address.
 * @param target - The encoding the replay's database must be in ({@link targetEncodingOf}).
 * @returns The problem, which ends the run as `no_database`; `undefined` for a database in the
 * encoding of the target, and for a run that expects none (`bfloo review`).
 */
export function throwawayEncodingProblem(
  server: { encoding: string },
  settings: Settings,
  target: TargetEncoding | undefined
): RunProblem | undefined {
  // 1. A run that expects no encoding, or one the throwaway is in, is no problem
  if (target === undefined || server.encoding === target.encoding) {
    return undefined;
  }

  // 2. The encoding the throwaway is in and the target's, with whose it is; the address, and the
  // way to change it
  return {
    what: say`the throwaway database is in the encoding ${server.encoding}, and ${asName(target.environment)} is in ${target.encoding}`,
    fields: [{ label: 'address', value: [`${placeOf(settings)}/${settings.database}`] }],
    next: say`give a database in the encoding ${target.encoding} in ${asVariable(DATABASE_VARIABLE)}, or leave it unset so bfloo starts one.`
  };
}
