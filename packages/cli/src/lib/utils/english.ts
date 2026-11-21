// Text written the way an English sentence is: a sentence ended with its stop. Names listed in a
// sentence are words, each marked (`joinedWords`, `listedKeys`)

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

/**
 * Gives a sentence a small first letter, to carry it on after a colon: a description written as a
 * sentence of its own, `The command that…`, read as `…: the command that…`.
 *
 * @param sentence - The sentence.
 * @returns The sentence, its first letter lower case.
 */
export function lowercaseFirst(sentence: string): string {
  return sentence.charAt(0).toLowerCase() + sentence.slice(1);
}
