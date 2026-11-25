// The PostgreSQL major a replay is expected to run on, read from a number and turned into the image
// bfloo starts for it (as of 2026-11-25)

import { DEFAULT_POSTGRES_MAJOR, POSTGRES_IMAGES } from './constants.ts';
import type { PostgresMajor, ReplayExpectation } from './types.ts';

/**
 * Reads a PostgreSQL major from the number a server's version gives (`majorOf`), as one of the
 * majors bfloo has an image for.
 *
 * @param value - A major version, such as `17`.
 * @returns The major as {@link PostgresMajor}; `undefined` for one with no image, such as `14`.
 */
export function postgresMajorOf(value: number): PostgresMajor | undefined {
  // The four cases are the type's own members, so the value reads as the type in each of them
  switch (value) {
    case 15:
    case 16:
    case 17:
    case 18:
      return value;
    default:
      return undefined;
  }
}

/**
 * Chooses the image of the throwaway PostgreSQL bfloo starts: the one the person gave with
 * `--postgres-image`, else the pinned image of the expected major.
 *
 * @param expected - What the replay is told of the major. One that follows a database given has
 * no major before that database answers, and starts nothing (a database is given, so bfloo starts
 * none): the default major's image stands in, which nothing starts.
 * @param given - The image `--postgres-image` gave; left out for none.
 * @returns The image to start the throwaway from.
 */
export function replayImageOf(expected: ReplayExpectation, given: string | undefined): string {
  return given ?? POSTGRES_IMAGES['follows' in expected ? DEFAULT_POSTGRES_MAJOR : expected.major];
}
