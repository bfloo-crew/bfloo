// The fix for an unknown key that has a near one: the same line written under the key it was most
// likely meant as, its value kept exactly, or none when the value can't be written back as it is

import { z } from 'zod';

// A text YAML reads back as the same text when it is written plain: it starts with a letter, `_`,
// `.` or `/` and holds only those, digits and `-`, so no indicator, `: `, ` #` or space can change
// what it means. A value with a `:` or `@` in it, such as an address with a password, never passes
const PLAIN_TEXT = /^[A-Za-z_./][A-Za-z0-9_./-]*$/;

// The texts the YAML core schema reads as something else than text, written plain: its true and
// false, null, and the numbers `.inf` and `.nan`, in any case, and a text like `.5`
const NOT_TEXT = /^(?:true|false|null|\.inf|\.nan|\.\d.*)$/i;

/**
 * How a key's value is written, for the fix of a key mistyped as it: a list, one scalar, or
 * neither. A mapping, such as `tls`, and a secret, which is only ever read from a variable, are
 * neither: renaming a key whose value is one would only move the problem, or copy a password.
 *
 * @param schema - The schema of the key it was likely meant as.
 * @returns `list` for a list, `scalar` for text, a number, a true or false, or a choice; `none`
 * for anything else.
 */
export function valueKind(schema: z.core.$ZodType): 'list' | 'scalar' | 'none' {
  // 1. A key that may be left out is judged by what it holds
  const held = schema instanceof z.ZodOptional ? schema.unwrap() : schema;

  // 2. A list; one scalar; anything else, none
  if (held instanceof z.ZodArray) {
    return 'list';
  }
  const scalar =
    held instanceof z.ZodString ||
    held instanceof z.ZodNumber ||
    held instanceof z.ZodBoolean ||
    held instanceof z.ZodEnum ||
    held instanceof z.ZodUnion;
  return scalar ? 'scalar' : 'none';
}

/**
 * Writes a scalar as YAML reads it back as the same value, plain: text that is safe to write
 * unquoted, a finite number, or true or false.
 *
 * @param value - The value written in the file.
 * @returns How to write it; `undefined` for any other text, a list, a mapping or `null`.
 */
export function plainScalar(value: unknown): string | undefined {
  // A text only when writing it plain can't change it; a number or a true or false as itself
  if (typeof value === 'string') {
    return PLAIN_TEXT.test(value) && !NOT_TEXT.test(value) ? value : undefined;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : undefined;
  }
  return typeof value === 'boolean' ? String(value) : undefined;
}

/**
 * The fix for an unknown key with a near one: the key renamed, its value kept. A key that takes a
 * list, written with one text, gets it as a one-item list.
 *
 * @param key - The key as written.
 * @param meant - The known key it most likely meant.
 * @param kind - How the known key's value is written ({@link valueKind}).
 * @returns A function of the mapping that holds the key (the issue's input): the lines to write,
 * or `undefined` when the value isn't one the fix can write exactly.
 */
export function renamedKey(
  key: string,
  meant: string,
  kind: ReturnType<typeof valueKind>
): (input: unknown) => readonly string[] | undefined {
  return (input) => {
    // 1. The value written under the key; none for something that isn't a mapping
    const value =
      typeof input === 'object' && input !== null
        ? Object.entries(input).find(([written]) => written === key)?.[1]
        : undefined;

    // 2. Where the kind is neither, or the value can't be written exactly, no fix
    const written = plainScalar(value);
    if (kind === 'none' || written === undefined) {
      return undefined;
    }

    // 3. A list takes a text, as one item; any other scalar goes on the line
    if (kind === 'list') {
      return typeof value === 'string' ? [`${meant}:`, `  - ${written}`] : undefined;
    }
    return [`${meant}: ${written}`];
  };
}
