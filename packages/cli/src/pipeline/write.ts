// A file a command was asked to write (`--comment`, `--record`), written, or why it could not be

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { errorCode, reason } from '../lib/utils/error-code.ts';
import { asPath, say, type Words } from '../lib/utils/words.ts';

/**
 * Writes a file, creating or replacing it.
 *
 * @param cwd - The folder the run is in, that a relative path is taken from.
 * @param path - The path as the person gave it.
 * @param text - What the file holds.
 * @returns Why it could not be written, in words naming its path; `undefined` when it was.
 * @throws {unknown} What isn't the disk's state: a bug.
 */
export function writeOutput(cwd: string, path: string, text: string): Words | undefined {
  try {
    writeFileSync(resolve(cwd, path), text);
    return undefined;
  } catch (error) {
    // A failure of the disk is a value; anything else is a bug
    const code = errorCode(error);
    if (code === undefined) throw error;
    return say`Couldn't write ${asPath(path)}: ${reason(code)}.`;
  }
}
