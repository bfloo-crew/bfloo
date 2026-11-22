// What the schema's rules said, kept by its text: zod carries a message as text alone, so a rule
// registers its words (its keys marked) and the text that puts it right where it stands, and the
// reader of the config finds both again by the text

import { plain, type Words } from '@bfloo/words';

// The words of each message, by its text
const WORDS = new Map<string, Words>();

/**
 * The text that puts a message right: lines to write, a line each, or a function of the value the
 * issue is about (`input`, as zod hands it over) that gives them, or none when that value can't
 * be written back exactly (as of 2026-11-21: an unknown key's rename keeps the value written).
 */
export type Fix = readonly string[] | ((input: unknown) => readonly string[] | undefined);

// The text to write that puts a message right, by the message's text
const FIXES = new Map<string, Fix>();

/**
 * Registers a message's words, and the text that puts it right when there is one, and gives the
 * message as text to write in the rule.
 *
 * A message can be built from the file's own keys, such as an unknown key's, so the same text can
 * come marked two ways: the latest words are kept, and nothing the file holds can make this throw.
 * One text has one fix: a second, different list of lines for the same text is a mistake in the
 * schema, refused as it loads or as the rule first speaks. A fix that is a function is the one
 * thing a message built from keys has, as the text then names the keys and the function only
 * reads the value written under them; the latest function for a text is kept.
 *
 * @param words - The message, its keys marked (`asKey`); plain text for one that marks none.
 * @param fix - The lines to write in the file, a line each, or a function of the value the issue
 * is about that gives them ({@link Fix}); left out: the message says it all.
 * @returns The message's text, for zod.
 * @throws {Error} When the text already has another list of lines.
 */
export function said(words: string | Words, fix?: Fix): string {
  // 1. The message as words and as text, its words kept
  const kept = typeof words === 'string' ? [words] : words;
  const text = plain(kept);
  WORDS.set(text, kept);

  // 2. Its fix, unless the same text already has other lines: two rules disagree
  if (fix !== undefined) {
    // Fixes are keyed by the text alone: a function replaces lines or another function for it
    // (the latest is kept), so a rename of one key to one near key must read the same wherever it
    // is registered
    const registered = FIXES.get(text);
    if (
      Array.isArray(registered) &&
      Array.isArray(fix) &&
      registered.join('\n') !== fix.join('\n')
    ) {
      throw new Error(`Two fixes for one message: ${text}`);
    }
    FIXES.set(text, fix);
  }
  return text;
}

/**
 * The words of a message the schema gives.
 *
 * @param message - The message of one of the schema's issues.
 * @returns Its words, as registered with {@link said}; the text as it is, for one never registered.
 */
export function wordsFor(message: string): Words {
  return WORDS.get(message) ?? [message];
}

/**
 * The text to write that puts a problem right, for a message the schema gives.
 *
 * @param message - The message of one of the schema's issues.
 * @param input - The value the issue is about, as zod handed it over (`reportInput`): what a fix
 * that is a function reads; left out: none.
 * @returns The lines to write, or `undefined` when the message says it all or the value can't be
 * written back exactly.
 */
export function fixFor(message: string, input?: unknown): readonly string[] | undefined {
  const fix = FIXES.get(message);
  return typeof fix === 'function' ? fix(input) : fix;
}
