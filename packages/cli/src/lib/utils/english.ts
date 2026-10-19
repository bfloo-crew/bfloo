// Text written the way an English sentence is: names listed with "and", and a sentence ended with
// its stop

/**
 * Lists names the way a sentence does: each in single quotes, the last joined by "and".
 *
 * | Names          | Listed              |
 * | -------------- | ------------------- |
 * | `main`         | `'main'`            |
 * | `host`, `user` | `'host' and 'user'` |
 * | `a`, `b`, `c`  | `'a', 'b' and 'c'`  |
 *
 * @param names - The names, in the order to list them.
 * @returns The list as text. Empty for no names.
 */
export function listed(names: readonly string[]): string {
  // Each name quoted, and the last taken off to join the rest with "and"
  const quoted = names.map((name) => `'${name}'`);
  const last = quoted.pop();

  // One name stands alone, and none lists as empty text
  return quoted.length === 0 ? (last ?? '') : `${quoted.join(', ')} and ${last}`;
}

/**
 * Ends a sentence with a full stop, unless it already ends with `.`, `?` or `!`: for a library's
 * message, which may come with its stop or without.
 *
 * @param sentence - The sentence.
 * @returns The sentence, ended.
 */
export function withFullStop(sentence: string): string {
  return /[.?!]$/.test(sentence) ? sentence : `${sentence}.`;
}
