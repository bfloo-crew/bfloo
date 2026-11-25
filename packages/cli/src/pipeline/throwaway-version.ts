// Whether the throwaway database runs the PostgreSQL major the replay is expected to run on, said
// as a problem of the run when it doesn't (as of 2026-11-25): the replay follows the major of the
// database it stands for, so a throwaway of another major would be judged by rules measured on
// that other one without anyone knowing

import { majorOf, type ServerFacts } from '@bfloo/database/connection/session';
import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import { asCommand, asName, asVariable, say, type Words } from '@bfloo/words';

import { DATABASE_VARIABLE } from './constants.ts';
import type { ExpectedMajor, RunProblem } from './types.ts';

/**
 * Where the throwaway came from, which the problem names the way to change: bfloo started it, or
 * it was given.
 */
export type ThrowawaySource =
  | {
      /** Which source it is: a container bfloo started with Docker. */
      found: 'started';
      /** The image it was started from, as `--postgres-image` gave it or the table pinned it. */
      image: string;
    }
  | {
      /** Which source it is: the address in `BFLOO_REPLAY_DATABASE_URL`. */
      found: 'given';
    };

// Why the major is the one expected, as the sentence's end: the database a gate checks runs it, or
// nothing said otherwise
function becauseWords(expected: ExpectedMajor): Words {
  const { major, because } = expected;
  // No `default` clause, so a cause added to `MajorCause` fails to compile until it is said here
  switch (because.found) {
    case 'database':
      return say`${asName(because.environment)} runs PostgreSQL ${String(major)}`;
    case 'default':
      return say`bfloo replays on PostgreSQL ${String(major)} unless told otherwise`;
  }
}

/**
 * Says that the throwaway database runs another PostgreSQL major than the replay is expected to
 * run on, as a problem of the run: `the throwaway database is PostgreSQL 16, and production runs
 * PostgreSQL 17` for a gate, `the throwaway database is PostgreSQL 18, and bfloo replays on
 * PostgreSQL 16 unless told otherwise` for the default, the image when bfloo started it, or its
 * address (`host:port/database`, never the user or the password) when it was given, and what to
 * change. The one check of the major; the range of the versions bfloo works with is
 * `versionProblem`'s, for targets and `ping`.
 *
 * @param server - What the throwaway said of itself (`readServer`).
 * @param settings - How it is reached, for the address of a given one.
 * @param source - Where the throwaway came from ({@link ThrowawaySource}).
 * @param expected - The major it must run, and why ({@link ExpectedMajor}).
 * @returns The problem; `undefined` for a server of the expected major.
 */
export function throwawayVersionProblem(
  server: ServerFacts,
  settings: Settings,
  source: ThrowawaySource,
  expected: ExpectedMajor
): RunProblem | undefined {
  // 1. The expected major is no problem
  const major = majorOf(server);
  if (major === expected.major) {
    return undefined;
  }

  // 2. The major the server runs, and the one expected with its cause, as a person says them
  const what = say`the throwaway database is PostgreSQL ${String(major)}, and ${becauseWords(expected)}`;

  // 3. Where it came from, and the way to change that
  const wanted = String(expected.major);
  return source.found === 'started'
    ? {
        what,
        fields: [{ label: 'image', value: [source.image] }],
        next: say`use a PostgreSQL ${wanted} image with ${asCommand('--postgres-image')}, or leave the option out and bfloo starts one.`
      }
    : {
        what,
        fields: [{ label: 'address', value: [`${placeOf(settings)}/${settings.database}`] }],
        next: say`give a PostgreSQL ${wanted} database in ${asVariable(DATABASE_VARIABLE)}, or leave it unset so bfloo starts one.`
      };
}
