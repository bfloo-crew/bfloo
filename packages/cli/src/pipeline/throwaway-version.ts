// Whether the throwaway database runs a PostgreSQL bfloo works with, said as a problem of the run
// when it doesn't (as of 2026-11-23): the rules the findings are judged by were measured on one
// version, so a replay on another would be judged by them without anyone knowing

import {
  type ServerFacts,
  versionProblem,
  type VersionRange
} from '@bfloo/database/connection/session';
import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import { asCommand, asVariable, say } from '@bfloo/words';

import { versionRangeWords } from '../variables/version-range.ts';
import { DATABASE_VARIABLE } from './constants.ts';
import type { RunProblem } from './types.ts';

/**
 * Where the throwaway came from, which the problem names the way to change: bfloo started it, or
 * it was given.
 */
export type ThrowawaySource =
  | {
      /** Which source it is: a container bfloo started with Docker. */
      found: 'started';
      /** The image it was started from, as `--postgres-image` gave it. */
      image: string;
    }
  | {
      /** Which source it is: the address in `BFLOO_REPLAY_DATABASE_URL`. */
      found: 'given';
    };

/**
 * Says that the throwaway database runs a PostgreSQL bfloo does not work with, as a problem of the
 * run: `the throwaway database is PostgreSQL 18, and bfloo reads 16` (`15 to 18` for a range), the
 * image when bfloo started it, or its address (`host:port/database`, never the user or the
 * password) when it was given, and what to change. The check is `versionProblem`'s, the same one
 * a target is held to.
 *
 * @param server - What the throwaway said of itself (`readServer`).
 * @param settings - How it is reached, for the address of a given one.
 * @param source - Where the throwaway came from ({@link ThrowawaySource}).
 * @param supported - The major versions bfloo works with.
 * @returns The problem; `undefined` for a server bfloo works with.
 */
export function throwawayVersionProblem(
  server: ServerFacts,
  settings: Settings,
  source: ThrowawaySource,
  supported: VersionRange
): RunProblem | undefined {
  // 1. A version bfloo works with is no problem
  if (versionProblem(server, settings, supported) === undefined) {
    return undefined;
  }

  // 2. The major version the server runs, and the ones bfloo reads, as a person says them
  const major = Math.floor(server.versionNumber / 10_000);
  const works = versionRangeWords(supported);
  const what = say`the throwaway database is PostgreSQL ${String(major)}, and bfloo reads ${works}`;

  // 3. Where it came from, and the way to change that
  return source.found === 'started'
    ? {
        what,
        fields: [{ label: 'image', value: [source.image] }],
        next: say`use a PostgreSQL ${works} image with ${asCommand('--postgres-image')}, or leave the option out.`
      }
    : {
        what,
        fields: [{ label: 'address', value: [`${placeOf(settings)}/${settings.database}`] }],
        next: say`give a PostgreSQL ${works} database in ${asVariable(DATABASE_VARIABLE)}, or leave it unset so bfloo starts one.`
      };
}
