// The environment the team's commands run in, and the secrets kept out of what bfloo shows of
// their output

import { DEFAULT_URL_VARIABLE, LIBPQ_VARIABLE, SHORTEST_SECRET } from './constants.ts';
import type { ReplayInput } from './types.ts';

/**
 * Builds the environment the commands run in: the person's shell without its libpq variables, then
 * the extra variables, then the address in its variable, which nothing overrides.
 *
 * @param input - The replay's input.
 * @returns The whole environment.
 */
export function commandEnvironment(input: ReplayInput): Record<string, string | undefined> {
  // 1. The shell, less what would make a tool connect to the person's own database
  const own = Object.entries(input.shell).filter(([name]) => !LIBPQ_VARIABLE.test(name));

  // 2. The extras on it, and the address last
  return {
    ...Object.fromEntries(own),
    ...input.extraEnvironment,
    [input.urlVariable ?? DEFAULT_URL_VARIABLE]: input.url
  };
}

/**
 * Lists what must never be shown of a command's output: the address, and the password when it is
 * long enough to be told from ordinary words.
 *
 * @param input - The replay's input.
 * @returns The secrets, the address first.
 */
export function secretsOf(input: ReplayInput): string[] {
  const password = input.settings.password;
  return password !== undefined && password.length >= SHORTEST_SECRET
    ? [input.url, password]
    : [input.url];
}

/**
 * Blanks secrets out of text, wherever they appear.
 *
 * @param text - The text, such as a command's output.
 * @param secrets - What to blank out ({@link secretsOf}).
 * @returns The text with each secret replaced by `***`.
 */
export function blankOut(text: string, secrets: readonly string[]): string {
  return secrets.reduce((blanked, secret) => blanked.replaceAll(secret, '***'), text);
}
