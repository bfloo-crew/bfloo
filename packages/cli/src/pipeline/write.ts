// A file a command was asked to write (`--comment`, `--summary`, `--record`), written, or why it could not be

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { errorCode, reason } from '@bfloo/error-code';
import { asPath, say } from '@bfloo/words';

import type { RunProblem } from './types.ts';

/**
 * Writes a file, creating or replacing it.
 *
 * @param cwd - The folder the run is in, that a relative path is taken from.
 * @param path - The path as the person gave it.
 * @param text - What the file holds.
 * @returns Why it could not be written, as a problem that stands on its own (`standalone`: the
 * run was made, only the file could not be written) and names the path; `undefined` when it was.
 * @throws {unknown} What isn't the disk's state: a bug.
 */
export function writeOutput(cwd: string, path: string, text: string): RunProblem | undefined {
  try {
    writeFileSync(resolve(cwd, path), text);
    return undefined;
  } catch (error) {
    // A failure of the disk is a value; anything else is a bug
    const code = errorCode(error);
    if (code === undefined) throw error;
    return {
      what: say`could not write ${asPath(path)}`,
      standalone: true,
      fields: [{ label: 'why', value: [reason(code)] }],
      next: say`check that the folder exists and can be written to, then run it again.`
    };
  }
}
