// A file a command was asked to write (`--comment`, `--summary`, `--record`), written, or why it could not be

import { closeSync, constants, fstatSync, lstatSync, openSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { errorCode, reason } from '@bfloo/error-code';
import { asPath, say } from '@bfloo/words';

import type { RunProblem } from './types.ts';

// How a file is opened to be written: made when new, emptied when there
const WRITE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC;

// The names a system gives the streams bfloo was started with: each is a link, to a terminal, a
// pipe or the file the person's shell sent the stream to, and only the system makes one there
const OWN_STREAM = /^\/(?:dev\/(?:stdout|stderr|fd\/\d+)|proc\/self\/fd\/\d+)$/;

/**
 * Writes a file, creating or replacing it, but never through a symbolic link of the repository's:
 * a link there, in the file's name or in a folder on its way, came with its files and could lead
 * anywhere, so it is refused. Outside the repository, a link as the path's last part is written
 * only where it leads to a device or a pipe, never to a file; a stream bfloo was started with
 * (`/dev/stdout`) is written wherever the person's shell sent it.
 *
 * @param run - Where the run is.
 * @param run.root - The repository's root.
 * @param run.cwd - The folder the run is in, that a relative path is taken from.
 * @param path - The path as the person gave it.
 * @param text - What the file holds.
 * @returns Why it could not be written, as a problem that stands on its own (`standalone`: the
 * run was made, only the file could not be written) and names the path; `undefined` when it was.
 * @throws {unknown} What isn't the disk's state: a bug.
 */
export function writeOutput(
  run: { root: string; cwd: string },
  path: string,
  text: string
): RunProblem | undefined {
  try {
    // 1. The file, opened; a link that must not be followed is refused
    const file = openToWrite(run, resolve(run.cwd, path));
    if (file === undefined) {
      return {
        what: say`could not write ${asPath(path)}`,
        standalone: true,
        fields: [{ label: 'why', value: ['it is, or is inside, a symbolic link'] }],
        next: say`write to the path the link leads to, or remove the link, then run it again.`
      };
    }

    // 2. The text
    try {
      writeFileSync(file, text);
    } finally {
      closeSync(file);
    }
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

// The file at the path asked, open to be written, or `undefined` where a link stands that must not
// be followed. Throws what the disk says of a path that can't be opened
function openToWrite(run: { root: string; cwd: string }, target: string): number | undefined {
  // 1. A stream bfloo was started with, wherever it goes
  if (OWN_STREAM.test(target)) return openSync(target, WRITE_FLAGS);

  // 2. No link on the way below the repository's root, or below the run's folder where that is
  // elsewhere, and none as the last part. The system is asked not to follow one either, where it
  // can be, so one made since the look is refused too
  if (linkBelow(run.root, target) || linkBelow(run.cwd, target)) return undefined;
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink() !== true) {
    return openSync(target, WRITE_FLAGS | (constants.O_NOFOLLOW ?? 0), 0o666);
  }

  // 3. A link outside both: opened with nothing made or emptied, and kept only when what
  // was opened is no file
  const opened = openSync(target, constants.O_WRONLY);
  if (!fstatSync(opened).isFile()) return opened;
  closeSync(opened);
  return undefined;
}

// Whether a part of the path below a folder is a link, as far as the path exists; never for a path
// outside that folder
function linkBelow(folder: string, target: string): boolean {
  // 1. The parts below the folder
  const below = relative(folder, target);
  if (below === '' || below === '..' || below.startsWith(`..${sep}`) || isAbsolute(below)) {
    return false;
  }

  // 2. Each looked at in turn, from the folder down
  let part = folder;
  for (const name of below.split(sep)) {
    part = join(part, name);
    const found = lstatSync(part, { throwIfNoEntry: false });
    if (found === undefined) return false;
    if (found.isSymbolicLink()) return true;
  }
  return false;
}
