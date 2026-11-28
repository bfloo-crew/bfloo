// The lines of source around where a test failed, as Bun's own report shows them: the text of the
// file the failure's place names, read only from inside the package's folder, which is itself only
// inside the repository (so a place or a folder a test, or a file a test could write, names can
// never make verify read another file), and the lines around a place cut from that text

import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { withoutControlCodes } from './plain-text.ts';

// How many lines of source come before the failing line
const LINES_BEFORE = 5;

// The largest source file read, in bytes
const MAX_FILE_BYTES = 2_000_000;

// The widest source line shown, in characters
const MAX_LINE_WIDTH = 240;

// Whether a path is strictly inside a folder, both already resolved
function inside(folder: string, path: string): boolean {
  const way = relative(folder, path);
  return way !== '' && way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

/**
 * The folder of a package, when it is inside the repository: the folder the results file names,
 * resolved from the root, with its real path (so a link out of the repository leads nowhere) too.
 *
 * @param root - The repository's root.
 * @param folder - The package's folder as the results file names it, relative to the root.
 * @returns The folder's path, or `undefined` when it is the root itself, outside it (`../x`, an
 * absolute path, `pkg/..`) or no folder that can be read.
 */
export function packageFolder(root: string, folder: string): string | undefined {
  try {
    const base = realpathSync(root);
    const real = realpathSync(resolve(base, folder));
    return inside(base, real) ? real : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The text of a source file: only a regular file inside the package's folder (its real path too, so
 * a link out of the folder leads nowhere), and of no more than 2 MB.
 *
 * @param folder - The package's folder, which the file must be in.
 * @param file - The file, as the failure names it: relative to the folder.
 * @returns The text, or `undefined` when the file is outside the folder, is no regular file (a
 * folder, a pipe), is too large or can't be read.
 */
export function sourceText(folder: string, file: string): string | undefined {
  try {
    const base = realpathSync(folder);
    const real = realpathSync(resolve(folder, file));
    // A regular file only: a pipe has no size and a read of it could wait for ever
    const stat = statSync(real);
    if (!inside(base, real) || !stat.isFile() || stat.size > MAX_FILE_BYTES) {
      return undefined;
    }
    return readFileSync(real, 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * The text of a source file of a package, by what a results file names: the package's folder must
 * be inside the repository ({@link packageFolder}) and the file inside the folder
 * ({@link sourceText}).
 *
 * @param root - The repository's root.
 * @param folder - The package's folder as the results file names it, relative to the root.
 * @param file - The file, as the failure names it: relative to the package's folder.
 * @returns The text, or `undefined` when either is not where it must be or the file can't be read.
 */
export function sourceOf(root: string, folder: string, file: string): string | undefined {
  const base = packageFolder(root, folder);
  return base === undefined ? undefined : sourceText(base, file);
}

/**
 * The lines of source around a failure's place: the {@link LINES_BEFORE} lines before it and the
 * line itself, each after its number and a bar (`20 | …`, the numbers padded to the last's width),
 * and, where the column is known, a line under the failing one with a caret under the column.
 * Control characters are removed, and a tab is one space, so the caret stands under its character.
 *
 * @param text - The source file's text.
 * @param line - The failing line, from 1.
 * @param column - The failing column, from 1, or `null` for a place with none.
 * @returns The lines, or `undefined` when the text has no such line.
 */
export function frameLines(
  text: string,
  line: number,
  column: number | null
): string[] | undefined {
  // 1. The line in the text
  if (!Number.isInteger(line) || line < 1) {
    return undefined;
  }
  const lines = text.split('\n');
  if (line > lines.length) {
    return undefined;
  }

  // 2. The lines shown, numbered to the width of the last number
  const first = Math.max(1, line - LINES_BEFORE);
  const width = String(line).length;
  const shown = lines.slice(first - 1, line).map((source, index) => {
    const safe = withoutControlCodes(source).replace(/[\r\t]/g, ' ');
    const cut = safe.length > MAX_LINE_WIDTH ? `${safe.slice(0, MAX_LINE_WIDTH)}…` : safe;
    return `${String(first + index).padStart(width)} | ${cut}`;
  });

  // 3. The caret under the column, when it falls on a line shown whole
  if (column !== null && Number.isInteger(column) && column >= 1 && column <= MAX_LINE_WIDTH) {
    shown.push(`${' '.repeat(width + 3 + column - 1)}^`);
  }
  return shown;
}
