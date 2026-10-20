// A problem in a file a reader checks: where it is, what is wrong and how to put it right. Every
// reader reports in this one shape, so every message reads the same and an editor can jump to each
// from its `file:line:column`

import type { Words } from './utils/words.ts';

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

/** One problem in a file: where it is, what is wrong, and how to put it right. */
export interface Problem extends Position {
  /**
   * The key path of the value it is about, as {@link keyPath} writes it: `servers.main.port`. Left
   * out: the problem is in the text itself, such as a bracket never closed.
   */
  path?: string;
  /**
   * What is wrong and what to do about it, in a sentence or more, on one line: its keys marked
   * (`asKey`), so a terminal shows them as keys and `plain` reads it as text.
   */
  message: Words;
  /**
   * Text to write in the file to put it right, a line each, such as `port: 8080`. Never an
   * instruction: that goes in the message.
   */
  fix?: readonly string[];
}

/**
 * Writes a key path the way a person reads it: names joined by `.`, a list's items by their
 * index. A name that isn't a plain word is quoted, so no path reads two ways and none carries a
 * control character.
 *
 * | Path                          | Written             |
 * | ----------------------------- | ------------------- |
 * | `['servers', 'main', 'port']` | `servers.main.port` |
 * | `['hosts', 0]`                | `hosts[0]`          |
 * | `['servers', 'my db']`        | `servers["my db"]`  |
 *
 * @param path - The keys from the top of the file, and the indexes of list items, as a schema's
 * issue gives them.
 * @returns The path as text. Empty for the top of the file.
 */
export function keyPath(path: readonly PropertyKey[]): string {
  return path
    .map((step, index) => {
      // 1. A list's item, by its index
      if (typeof step === 'number') {
        return `[${step}]`;
      }

      // 2. A name that isn't a plain word, quoted, so a dot or a control character in it can't
      // misread
      const name = String(step);
      if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) {
        return `[${JSON.stringify(name)}]`;
      }

      // 3. A plain name, joined to the one before it by a dot
      return index === 0 ? name : `.${name}`;
    })
    .join('');
}
