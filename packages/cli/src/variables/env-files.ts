// The `.env` files a config lists: read from the project's folder, each variable with the line it
// is written on, so a person can be told where a value came from without ever seeing it

import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { errorCode, reason } from '../lib/utils/error-code.ts';
import { projectPath } from '../project/find.ts';

/** One variable a `.env` file sets: its value, and where and how it is written. */
export interface EnvValue {
  /** The value, as `parseEnv` reads it: quotes removed, `$NAME` left as written. */
  value: string;
  /**
   * The line the value is set on, from 1: the last, when the name is written more than once.
   * Left out for the rare setting `parseEnv` reads that the line reader doesn't recognise.
   */
  line?: number;
  /**
   * Whether an unquoted `#` cut the value short: `DB_NAME=app#2` is read as `app`, and
   * `DB_NAME=#2` as nothing. A `#` after a space, `A=1 # note`, is a comment as meant.
   */
  cut: boolean;
}

/** One `.env` file a config lists, as found on disk: read, missing, or there but unreadable. */
export type EnvFile =
  | {
      /** It was read. */
      found: 'file';
      /** Each variable it sets, by name, in the order they are first written. */
      values: ReadonlyMap<string, EnvValue>;
    }
  | {
      /** Nothing is at its path, as in CI, where the variables come from the shell. */
      found: 'missing';
    }
  | {
      /** Something is at its path that can't be read. */
      found: 'unreadable';
      /** Why, in a few words, such as `permission denied`. */
      reason: string;
      /** The system's code for why, such as `EACCES`, or `EISDIR` for a folder. */
      code: string;
    };

// A line that sets a variable: its name, and what follows the `=`, or the `: ` Bun's parseEnv also
// takes (as of 2026-10-18; Node's doesn't)
const SETTING = /^\s*(?:export\s+)?([^\s=:#]+)\s*(?:=|:(?=\s))(.*)$/;

// The marks a value may be quoted in, each holding a `#` as text
const QUOTES = new Set(['"', "'", '`']);

/**
 * Reads a `.env` file's text: each variable with its value, its line and whether an unquoted `#`
 * cut it short. The values are `parseEnv`'s, Bun's reading of the file, so `$NAME` is never
 * expanded and no variable it reads is missed; the lines and cuts come from reading the file line
 * by line beside it.
 *
 * @param text - The file's text.
 * @returns Each variable it sets, by name.
 */
export function parseEnvFile(text: string): ReadonlyMap<string, EnvValue> {
  // Bun's reading of the values, and the line reader's of where each is written
  const values = parseEnv(text);
  const written = settings(text);

  // Each value Bun read, with its line and cut where the line reader found them
  const read = new Map<string, EnvValue>();
  for (const name of Object.keys(values)) {
    const value = values[name];
    const setting = written.get(name);
    if (value !== undefined) {
      read.set(name, setting === undefined ? { value, cut: false } : { value, ...setting });
    }
  }
  return read;
}

// Each name's last setting: its line, and whether an unquoted `#` cut it. The lines inside a quoted
// value that runs over several are its text, not settings, and are passed over
function settings(text: string): Map<string, { line: number; cut: boolean }> {
  // 1. The file's lines, whichever line ending it uses
  const lines = text.split(/\r\n|\r|\n/);
  const found = new Map<string, { line: number; cut: boolean }>();
  for (let index = 0; index < lines.length; index++) {
    // 2. Only a line that sets a variable counts
    const setting = SETTING.exec(lines[index] ?? '');
    const [, name, rest = ''] = setting ?? [];
    if (name === undefined) {
      continue;
    }

    // 3. A quoted value is never cut. One whose quote doesn't close on its line runs on to the
    // line where it does, or to the end, and the lines it runs over are skipped
    const value = rest.trimStart();
    const quote = value[0];
    if (quote !== undefined && QUOTES.has(quote)) {
      found.set(name, { line: index + 1, cut: false });
      if (!value.slice(1).includes(quote)) {
        const closing = lines.findIndex((line, after) => after > index && line.includes(quote));
        index = closing === -1 ? lines.length : closing;
      }
      continue;
    }

    // 4. The first `#` starts the comment: after a space, as meant; right after the `=` or inside
    // the value, it cuts the value
    const hash = rest.indexOf('#');
    found.set(name, { line: index + 1, cut: hash !== -1 && !/\s/.test(rest[hash - 1] ?? '') });
  }
  return found;
}

/**
 * Reads the `.env` files a config lists, each from the project's folder.
 *
 * @param root - The project's folder, which holds `bfloo/`.
 * @param paths - The files, as the config lists them: relative to `root`, or absolute.
 * @returns Each file by its path as listed, read or not.
 */
export function readEnvFiles(root: string, paths: readonly string[]): ReadonlyMap<string, EnvFile> {
  return new Map(paths.map((path) => [path, readEnvFile(projectPath(root, path))]));
}

// One `.env` file from disk: its values, nothing at its path, or why it can't be read
function readEnvFile(path: string): EnvFile {
  try {
    return { found: 'file', values: parseEnvFile(readFileSync(path, 'utf8')) };
  } catch (error) {
    // An error with no system code is a bug, not the disk's state
    const code = errorCode(error);
    if (code === undefined) {
      throw error;
    }

    // Nothing at the path is how CI runs; anything else is said in a few words
    return code === 'ENOENT'
      ? { found: 'missing' }
      : { found: 'unreadable', reason: reason(code), code };
  }
}
