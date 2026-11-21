// A sentence told in marked words, written as Markdown for the pull request comment

import type { Words } from '@bfloo/words';

import { inlineCode } from '../review/inline-code.ts';

/**
 * Writes a sentence of marked words as Markdown: plain text as it is, and every marked word (a
 * command, a path, a variable, a key, a name) in a code span, which is how the comment marks what
 * the terminal shows bold or coloured. The sentences of the review's words are built once
 * (`report/review-words.ts`) and each text writes them its own way.
 *
 * @param words - The sentence.
 * @returns The Markdown, on one line.
 */
export function markdownWords(words: Words): string {
  return words.map((word) => (typeof word === 'string' ? word : inlineCode(word.text))).join('');
}
