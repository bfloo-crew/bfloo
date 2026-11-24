// The config's mappings in zod, in our words: a mapping of known keys, which names an unknown key
// with the one it likely meant, and a mapping of names a person picks, whose rule is checked here
// for a name given anywhere else too

import { z } from 'zod';

import { asKey, asTyped, joinedWords, listedKeys, say } from '@bfloo/words';

import { nearest } from '../../lib/utils/nearest.ts';
import { renamedKey, valueKind } from './renamed.ts';
import { said } from './said.ts';

// The rule a name a person picks keeps to
const NAME_RULE = "A name is lowercase letters, digits, '-' and '_', starting with a letter.";

// The rule's pattern, one for the schema and for a name given anywhere else
const NAME_PATTERN = /^[a-z][a-z0-9_-]*$/;

/**
 * Checks a name a person picks for a database or an environment, by the rule the config's
 * mappings of names hold (`named`): lowercase letters, digits, `-` and `_`, starting with a
 * letter. For a name given outside the file, such as `bfloo init --db`.
 *
 * @param name - The name, as given.
 * @returns The rule, when the name breaks it; `undefined` when it keeps to it.
 */
export function nameProblem(name: string): string | undefined {
  return NAME_PATTERN.test(name) ? undefined : NAME_RULE;
}

/**
 * The messages a mapping's own issues get: `missing`, when it is left out where it must be written;
 * `wrong`, when it is something else than a mapping, which may depend on what it is; and `unknown`,
 * in place of the usual message for keys it doesn't know, when the keys call for another.
 */
export interface Messages {
  /** For the mapping left out; `wrong`'s when not given. */
  missing?: string;
  /** For something else written in its place. */
  wrong: string | ((written: unknown) => string);
  /** For unknown keys, when they call for other words; `undefined` keeps the usual message. */
  unknown?: (keys: readonly string[]) => string | undefined;
}

/**
 * A mapping with only these keys, its messages ours: an unknown key is named, with the known one it
 * most likely meant among those not yet written, and the lines that rename it where its value is
 * a plain scalar (`renamedKey`).
 *
 * @typeParam Shape - The mapping's keys and what each holds.
 * @param shape - The mapping's keys and what each holds.
 * @param messages - What its own issues say ({@link Messages}).
 * @returns The schema.
 */
export function strict<Shape extends z.ZodRawShape>(shape: Shape, messages: Messages) {
  // The keys the mapping knows, and what it says of something else in its place
  const known = Object.keys(shape);
  const wrong = (written: unknown) =>
    typeof messages.wrong === 'string' ? messages.wrong : messages.wrong(written);

  return z.strictObject(shape, {
    error: (issue) => {
      // Unknown keys: the mapping's own words for them, or what they likely meant. A key already
      // written isn't what a mistyped one was meant as
      if (issue.code === 'unrecognized_keys') {
        const written = typeof issue.input === 'object' && issue.input !== null ? issue.input : {};
        const open = known.filter((key) => !(key in written));
        return (
          messages.unknown?.(issue.keys) ??
          unknownKeys(issue.keys, known, open, (key) => {
            const meantSchema = shape[key];
            return meantSchema === undefined ? 'none' : valueKind(meantSchema);
          })
        );
      }

      // The mapping itself, left out or something else written in its place
      return issue.input === undefined
        ? (messages.missing ?? wrong(undefined))
        : wrong(issue.input);
    }
  });
}

/**
 * What a mapping says of keys it doesn't know, registered with {@link said} so its words and its
 * fix are found again by the text (`wordsFor`, `fixFor`): one key, with the known key it most
 * likely meant among those not yet written and the fix that renames it where its value can be
 * written back; several, listed with every key the mapping knows. A mapping of the config's schema
 * (`strict`) and a mapping a rule reads from the file itself (the accepted dangers' entries) say
 * it in the same words.
 *
 * @param keys - The keys written that the mapping doesn't know.
 * @param known - Every key the mapping knows.
 * @param open - The known keys not yet written, the ones a mistyped key may have been meant as.
 * @param kindOf - How a known key's value is written ({@link valueKind}), for the fix.
 * @returns The message's text, for zod or for a problem's message.
 */
export function unknownKeys(
  keys: readonly string[],
  known: readonly string[],
  open: readonly string[],
  kindOf: (key: string) => ReturnType<typeof valueKind>
): string {
  // 1. One: what it likely meant, or else every key the mapping knows
  const [key] = keys;
  if (keys.length === 1 && key !== undefined) {
    const meant = nearest(key, open);
    if (meant === undefined) {
      return said(say`Unknown key ${asTyped(asKey(key))}: the keys here are ${listedKeys(known)}.`);
    }

    // 2. The key it meant, with the line renamed as the fix, kept exactly as written
    return said(
      say`Unknown key ${asTyped(asKey(key))}: did you mean ${asKey(meant)}?`,
      renamedKey(key, meant, kindOf(meant))
    );
  }

  // 3. Several: each named, and every key the mapping knows
  return said(
    say`Unknown keys ${joinedWords(keys.map((typed) => asTyped(asKey(typed))))}: the keys here are ${listedKeys(known)}.`
  );
}

/**
 * A mapping from names a person picks to what each names, holding at least one.
 *
 * @typeParam Value - What each name maps to.
 * @param value - The schema of what each name maps to.
 * @param messages - What it says when it is left out, written as something else, or empty.
 * @returns The schema.
 */
export function named<Value extends z.ZodType>(
  value: Value,
  messages: { missing: string; wrong: string; empty: string }
) {
  // Names that keep to the naming rule, and at least one, as an empty mapping names nothing
  return z
    .record(z.string().regex(NAME_PATTERN), value, {
      error: (issue) => {
        // A name that breaks the naming rule
        if (issue.code === 'invalid_key') {
          return NAME_RULE;
        }

        // The mapping itself, left out or something else written in its place
        return issue.input === undefined ? messages.missing : messages.wrong;
      }
    })
    .refine((names) => Object.keys(names).length > 0, { error: messages.empty });
}
