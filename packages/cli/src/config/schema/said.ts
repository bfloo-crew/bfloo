// What the schema's rules said, kept by its text: zod carries a message as text alone, so a rule
// registers its words (its keys marked) and the text that puts it right where it stands, and the
// reader of the config finds both again by the text

import { plain, type Words } from '../../lib/utils/words.ts';

// The words of each message, by its text
const WORDS = new Map<string, Words>();

// The text to write that puts a message right, by the message's text
const FIXES = new Map<string, readonly string[]>();

/**
 * Registers a message's words, and the text that puts it right when there is one, and gives the
 * message as text to write in the rule.
 *
 * A message can be built from the file's own keys, such as an unknown key's, so the same text can
 * come marked two ways: the latest words are kept, and nothing the file holds can make this throw.
 * One text has one fix: a second, different fix for the same text is a mistake in the schema,
 * refused as it loads or as the rule first speaks, and a message built from keys has none.
 *
 * @param words - The message, its keys marked (`asKey`); plain text for one that marks none.
 * @param fix - The lines to write in the file, a line each; left out: the message says it all.
 * @returns The message's text, for zod.
 * @throws {Error} When the text already has another fix.
 */
export function said(words: string | Words, fix?: readonly string[]): string {
  // 1. The message as words and as text, its words kept
  const kept = typeof words === 'string' ? [words] : words;
  const text = plain(kept);
  WORDS.set(text, kept);

  // 2. Its fix, unless the same text already has another: two rules disagree
  if (fix !== undefined) {
    const registered = FIXES.get(text);
    if (registered !== undefined && registered.join('\n') !== fix.join('\n')) {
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
 * @returns The lines to write, or `undefined` when the message says it all.
 */
export function fixFor(message: string): readonly string[] | undefined {
  return FIXES.get(message);
}
