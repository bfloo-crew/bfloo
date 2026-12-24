// What the pull request comment writes as Markdown beyond its own words: a sentence told in marked
// words, the text a person wrote made safe to sit in a sentence, and lines as a code block

import { printable } from '@bfloo/terminal';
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

// A word the page would turn into something: a mention or an e-mail address (`@`), an issue or a
// pull request link (`#`), a web address (`://`, or a `www.` anywhere in the word, as in `(www.x.com)`
// or `_www.x.com_`); kept whole in a code span, where all of it is literal
const LINKING_WORD = /[@#]|:\/\/|www\./i;

// What is written out instead of shown: the controls and the invisible formatting characters (a
// right-to-left override), as `inlineCode` writes them
const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;

// Every character Markdown, HTML or a table could take for its own, each written after a backslash
const MARKDOWN_SPECIAL = /[\\`*_[\]<>|~&!]/g;

// A character written out as its code point: `\u{202e}`
function writtenOut(char: string): string {
  return `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`;
}

// The punctuation that ends a word in a sentence, which is not part of a mention or an address
const TRAILING_PUNCTUATION = /[.,;:!?'"”]$/;

// How many of a character a text holds
function countOf(text: string, char: string): number {
  return text.split(char).length - 1;
}

// The punctuation at the end of a word that belongs to the sentence: marks like a comma or a stop,
// and a closing parenthesis that has no opening one in the word
function tailOf(word: string): string {
  let end = word.length;
  while (end > 0) {
    const kept = word.slice(0, end);
    const closes = kept.endsWith(')') && countOf(kept, ')') > countOf(kept, '(');
    if (!closes && !TRAILING_PUNCTUATION.test(kept)) break;
    end -= 1;
  }
  return word.slice(end);
}

// A word of a person's text made safe: in a code span when the page would link it (without the
// punctuation that ends it), else with its special characters escaped
function safeWord(word: string): string {
  const tail = tailOf(word);
  const core = word.slice(0, word.length - tail.length);
  if (core !== '' && LINKING_WORD.test(core)) return `${inlineCode(core)}${tail}`;
  return word.replace(MARKDOWN_SPECIAL, (char) => `\\${char}`);
}

/**
 * Makes text a person wrote safe to put in a sentence of the comment: it stays on one line, and
 * nothing in it opens a code span, a table cell, a tag, an emphasis or a link, or pings anyone.
 * Whitespace of any kind, a line break among it, becomes one space; the other control and invisible
 * characters are written out (`\u{202e}`); Markdown's special characters are escaped with a
 * backslash; a word that holds an `@` (a mention or an address), a `#` (an issue link) or a web
 * address is put in a code span whole, where GitHub keeps it literal.
 *
 * @param text - What a person wrote, such as the reason of an accepted danger.
 * @returns The text, on one line; empty for text with nothing but whitespace.
 */
export function markdownText(text: string): string {
  // 1. The words, split at any whitespace (a line separator and a line break included), the other
  // invisible characters written out
  const words = text
    .split(/\s+/u)
    .map((word) => word.replace(INVISIBLE, writtenOut))
    .filter((word) => word !== '');

  // 2. Each word made safe, a space between
  return words.map(safeWord).join(' ');
}

// What `printable` leaves that a code block shows as nothing: the invisible formatting characters
// (a zero-width space) and the line and paragraph separators
const UNSEEN = /[\p{Cf}\p{Zl}\p{Zp}]/gu;

// A line of a block as the reader sees what it holds: the controls and the bidirectional ones
// written as their code, as the JSON output writes them (`printable`), and the characters that
// show as nothing as theirs, by `\uXXXX`, or `\u{X}` above the first plane
function shownLine(line: string): string {
  return printable(line).replace(UNSEEN, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, '0')}`;
  });
}

/**
 * Tells whether a code block writes a character as its code (`codeFence`), because the page would
 * show it as nothing or let it reorder the text.
 *
 * @param char - One character.
 * @returns Whether it is written as its code.
 */
export function isUnseen(char: string): boolean {
  return shownLine(char) !== char;
}

/**
 * Writes lines as a fenced code block, the fence longer than any run of backticks in the lines so
 * nothing inside can end it. A character the block would show as nothing, or that reorders the text
 * (a zero-width space, a right-to-left override) and a line break inside a line is written as its
 * code (`\u202e`), so what a reader checks is what the line holds and no name can start a line of
 * its own.
 *
 * @param lines - The lines of the block, as they are to be copied.
 * @param language - The language the block is shown in, such as `yaml`.
 * @returns The block's lines: the opening fence with the language, the lines, the closing fence.
 */
export function codeFence(lines: readonly string[], language: string): string[] {
  // 1. The lines as a reader sees what they hold
  const shown = lines.map(shownLine);

  // 2. The fence: three backticks, or one more than the longest run inside
  const runs = shown.flatMap((line) => (line.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, ...runs.map((run) => run + 1)));

  // 3. The lines between the fences
  return [`${fence}${language}`, ...shown, fence];
}
