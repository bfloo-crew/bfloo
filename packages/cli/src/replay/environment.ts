// The environment the team's commands run in, and the secrets kept out of what bfloo shows of
// their output

import { hideSecrets } from '@bfloo/database/connection/secret';

import { DEFAULT_URL_VARIABLE, LIBPQ_VARIABLE } from './constants.ts';
import type { ReplayInput } from './types.ts';

/**
 * Builds the environment the team's commands run in: the environment they start from
 * (`ReplayInput.environment`) without its libpq variables, then the extra variables, then the
 * address in its variable, which nothing overrides. bfloo's own programs never get it: they run
 * with `ReplayInput.shell`.
 *
 * @param input - The replay's input.
 * @returns The whole environment.
 */
export function commandEnvironment(input: ReplayInput): Record<string, string | undefined> {
  // 1. What they start from, less what would make a tool connect to the person's own database
  const own = Object.entries(input.environment).filter(([name]) => !LIBPQ_VARIABLE.test(name));

  // 2. The extras on it, and the address last
  return {
    ...Object.fromEntries(own),
    ...input.extraEnvironment,
    [input.urlVariable ?? DEFAULT_URL_VARIABLE]: input.url
  };
}

/**
 * Lists what must never be shown of a command's output: the address, and the password when it
 * has one, as written and, where it differs, percent-encoded as an address holds it (the
 * database the run uses, whether the person gave it or bfloo started it). A short password is
 * listed too: `blankOut` hides it only where it stands alone, so it cuts no ordinary word.
 *
 * @param input - The replay's input.
 * @returns The secrets, the address first.
 */
export function secretsOf(input: ReplayInput): string[] {
  const password = input.settings.password;
  if (password === undefined || password === '') return [input.url];
  const encoded = encodeURIComponent(password);
  return encoded === password ? [input.url, password] : [input.url, password, encoded];
}

/**
 * Blanks secrets out of text by the rule every secret is hidden by (`hideSecrets`): one of four
 * characters or more wherever it appears, a shorter one only where it stands alone; the password
 * of any other address in the text, `scheme://user:password@`, is hidden too, listed or not. The
 * one place every output of a command is blanked, before it is kept: the terminal's error block,
 * `--json`, the comment and `--summary` all show what this has blanked.
 *
 * @param text - The text, such as a command's output.
 * @param secrets - What to blank out ({@link secretsOf}).
 * @returns The text with each secret replaced by `***`.
 */
export function blankOut(text: string, secrets: readonly string[]): string {
  return hideSecrets(text, secrets);
}
