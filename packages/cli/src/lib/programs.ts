// Where a program bfloo runs itself is: looked for on the PATH once, the first time it is run, and
// run from that place for the rest of the run. So a program of the same name that turns up on the
// PATH later is never run in its place. `lib/git.ts` and `lib/docker.ts` run what this finds

import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

import { errorCode } from '@bfloo/error-code';

// Each program looked for, by its name and the PATH it was looked for on; `undefined` for one that
// wasn't there, which stays so
const places = new Map<string, string | undefined>();

/**
 * Finds a program on the PATH: the first file of its name a person may run, in the PATH's order.
 * An entry of the PATH that isn't absolute is passed over, as it would name a folder of whatever
 * project bfloo runs in. The answer of the first call holds for the whole process, a program that
 * isn't there included.
 *
 * @param name - The program's name, such as `git`.
 * @param env - The environment it will run with, whose `PATH` is searched.
 * @returns The program's absolute path; `undefined` when the PATH has none.
 */
export function programPath(
  name: string,
  env: Readonly<Record<string, string | undefined>>
): string | undefined {
  // 1. Looked for before: the same answer
  const path = env.PATH ?? '';
  const asked = `${name}\0${path}`;
  if (places.has(asked)) {
    return places.get(asked);
  }

  // 2. The first folder that has it
  const place = path
    .split(delimiter)
    .filter((folder) => isAbsolute(folder))
    .map((folder) => join(folder, name))
    .find(isProgram);
  places.set(asked, place);
  return place;
}

// Whether a path is a file this person may run
function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch (error) {
    // Not there, or not to be run by this person; an error with no system code is a bug
    if (errorCode(error) === undefined) {
      throw error;
    }
    return false;
  }
}
