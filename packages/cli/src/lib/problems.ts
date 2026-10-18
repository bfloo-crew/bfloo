// A problem in a file bfloo reads, as `bfloo/config.yaml`: where it is, what is wrong and how to
// put it right, and how a person sees it. Every reader reports in this one shape, so every message
// reads the same and an editor can jump to each from its `file:line:column`

import type { Line, Text } from '../output/terminal.ts';

/** A place in a file's text: its line and column, each counted from 1. */
export interface Position {
  /** The line, from 1. */
  line: number;
  /**
   * The column on that line, from 1, in UTF-16 units as editors count them: a character outside
   * the Basic Multilingual Plane, such as most emoji, counts two.
   */
  column: number;
}

/** One problem in a file bfloo reads: where it is, what is wrong, and how to put it right. */
export interface Problem extends Position {
  /**
   * The key path of the value it is about, as {@link keyPath} writes it:
   * `environments.production.connections.main`. Left out: the problem is in the text itself, such
   * as a bracket never closed.
   */
  path?: string;
  /** What is wrong and what to do about it, in a sentence or more, on one line. */
  message: string;
  /**
   * Text to write in the file to put it right, a line each, such as
   * `password: { env: DB_PASSWORD }`. Never an instruction: that goes in the message.
   */
  fix?: readonly string[];
}

// Past this many, a file's problems are counted, not shown: a hostile or mangled file can hold
// thousands, and the first ones are where to start
const SHOWN = 20;

/**
 * Writes a key path the way a person reads it: names joined by `.`, a list's items by their
 * index. A name that isn't a plain word is quoted, so no path reads two ways and none carries a
 * control character.
 *
 * | Path                                     | Written                        |
 * | ---------------------------------------- | ------------------------------ |
 * | `['environments', 'local', 'env_files']` | `environments.local.env_files` |
 * | `['env_files', 0]`                       | `env_files[0]`                 |
 * | `['databases', 'my db']`                 | `databases["my db"]`           |
 *
 * @param path - The keys from the top of the file, and the indexes of list items, as a schema's
 * issue gives them.
 * @returns The path as text. Empty for the top of the file.
 */
export function keyPath(path: readonly PropertyKey[]): string {
  return path
    .map((step, index) => {
      if (typeof step === 'number') {
        return `[${step}]`;
      }
      const name = String(step);
      if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) {
        return `[${JSON.stringify(name)}]`;
      }
      return index === 0 ? name : `.${name}`;
    })
    .join('');
}

/**
 * Lists names the way a sentence does: each in single quotes, the last joined by "and".
 *
 * | Names                 | Listed                 |
 * | --------------------- | ---------------------- |
 * | `main`                | `'main'`               |
 * | `host`, `user`        | `'host' and 'user'`    |
 * | `a`, `b`, `c`         | `'a', 'b' and 'c'`     |
 *
 * @param names - The names, in the order to list them.
 * @returns The list as text. Empty for no names.
 */
export function listed(names: readonly string[]): string {
  const quoted = names.map((name) => `'${name}'`);
  const last = quoted.pop();
  return quoted.length === 0 ? (last ?? '') : `${quoted.join(', ')} and ${last}`;
}

/**
 * Renders the problems of one file, in the order given, a blank line between each:
 *
 * - the place, `file:line:column`, in bold, then its key path when it has one;
 * - the message, indented two spaces;
 * - the fix, indented four.
 *
 * Past the first 20, the rest are counted on a last line: `And 7 more problems.`
 *
 * @param file - The file, as the person should see it: relative to the folder they are in.
 * @param problems - The problems, in the order to show them.
 * @returns The lines to print.
 */
export function renderProblems(file: string, problems: readonly Problem[]): Text {
  const shown = problems
    .slice(0, SHOWN)
    .flatMap<Line>(({ line, column, path, message, fix = [] }, index) => [
      ...(index === 0 ? [] : [[]]),
      [{ text: `${file}:${line}:${column}`, style: 'bold' }, ...(path ? [`  ${path}`] : [])],
      [`  ${message}`],
      ...fix.map((text) => [`    ${text}`])
    ]);
  const more = problems.length - SHOWN;
  if (more <= 0) {
    return shown;
  }
  return [...shown, [], [`And ${more} more ${more === 1 ? 'problem' : 'problems'}.`]];
}
