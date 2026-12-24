// Secrets taken out of text a person may see: one rule for a password, whoever shows a library's
// or a tool's words (`explain`'s messages, a migrate command's output)

import { LONG_SECRET } from './constants.ts';

// A letter or a digit in any script, as a regular expression's lookaround holds it
const WORD_CHARACTER = String.raw`[\p{L}\p{N}]`;

// Whether a character is a letter or a digit in any script
const IS_WORD_CHARACTER = new RegExp(`^${WORD_CHARACTER}$`, 'u');

// A secret as a pattern that matches it only: its characters escaped, and for a short one, a
// letter or digit touching it ruled out at each end that is itself a letter or digit, so it is
// hidden only where it stands alone as a word. A short secret with no letter or digit at all
// (`.`) has both sides ruled out, as it would otherwise be hidden in every sentence
function patternOf(secret: string): string {
  // 1. The characters escaped; a long secret is hidden wherever it appears
  const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  if (secret.length >= LONG_SECRET) {
    return escaped;
  }

  // 2. Which ends are a word's: only those are ruled out beside a letter or digit
  const characters = [...secret];
  const first = characters.at(0) ?? '';
  const last = characters.at(-1) ?? '';
  const noWord = !characters.some((character) => IS_WORD_CHARACTER.test(character));
  const before = noWord || IS_WORD_CHARACTER.test(first) ? `(?<!${WORD_CHARACTER})` : '';
  const after = noWord || IS_WORD_CHARACTER.test(last) ? `(?!${WORD_CHARACTER})` : '';
  return `${before}${escaped}${after}`;
}

// The mark that stands in the place of a secret
const MASK = '***';

// The password of anything shaped like a connection address, `scheme://user:password@`: the
// scheme, the user and its colon are kept, then the password, hidden up to the last `@` before the
// next whitespace. The user is anything up to the first `:` after `://` that no whitespace comes
// before, so it may hold an `@` or a `/`; the password is greedy and may hold both too. Hiding too
// much (a `@` later in the same word) is right, showing a part of a password is not. Held to the
// address's own shape, so a time (`12:30`) or a port (`host:5432/db`) is not taken for one
const URI_PASSWORD = /([A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s:]*:)\S+(?=@)/gu;

/**
 * Hides secrets in text, each replaced by `***`: a secret of {@link LONG_SECRET} characters or
 * more wherever it appears; a shorter one only where it stands alone, with no letter or digit
 * touching it at a letter or digit end (a secret that has none, as `.`, is kept apart from letters
 * and digits on both sides), so `postgres://u:p@host` becomes `postgres://u:***@host` while
 * `permission` stays whole. A secret that is empty is not looked for, as it would match between
 * every two letters.
 *
 * The text is read once, longer secrets first, so a secret that holds another (an address holding
 * its password) is hidden whole, and what is put in place of one is never taken for another. A
 * password is given as written and, where an address holds it, percent-encoded
 * (`encodeURIComponent`): the caller lists both.
 *
 * Whatever secrets are listed, the password of any address in the text is hidden too, as a tool
 * may print the address of a database bfloo was not given: `scheme://user:password@host` becomes
 * `scheme://user:***@host` (as of 2026-11-30). A password that holds an `@` or a `/`, or a user that
 * does, is hidden whole: the password is everything from the first `:` after the scheme's `://` to
 * the last `@` before the next whitespace (as of 2026-12-24).
 *
 * @param text - The text, such as a library's message or a command's output.
 * @param secrets - What to hide.
 * @returns The text with each secret replaced by `***`; the same text when none is in it.
 */
export function hideSecrets(text: string, secrets: readonly string[]): string {
  // 1. The secrets there are to hide, longest first so the one that holds another wins
  const present = [...new Set(secrets.filter((secret) => secret !== ''))].sort(
    (first, second) => second.length - first.length
  );

  // 2. One pass over the text, any of them
  const hidden =
    present.length === 0
      ? text
      : text.replace(new RegExp(present.map(patternOf).join('|'), 'gu'), MASK);

  // 3. The password of any address left, which is none of the secrets listed
  return hidden.replace(URI_PASSWORD, `$1${MASK}`);
}
