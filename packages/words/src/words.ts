// Words for a person: a sentence whose parts are marked by what they are (a path, a variable, a
// command, a key, a name), so a terminal shows each its own way, while a program or a log reads it
// plain

/**
 * What a marked part of a sentence is.
 *
 * | Meaning    | Marks                                                         |
 * | ---------- | ------------------------------------------------------------- |
 * | `path`     | A file or a folder: `src/app.ts`, `.env`, `apps/api/`         |
 * | `variable` | An environment variable's name: `HOME`, `DATABASE_URL`        |
 * | `command`  | A command to run: `git status`                                |
 * | `key`      | A key in a file, or a key path: `port`, `servers.main.port`   |
 * | `name`     | A thing's name: an environment, a database, a branch          |
 */
export type Meaning = 'path' | 'variable' | 'command' | 'key' | 'name';

/** A part of a sentence marked by what it is ({@link Meaning}). */
export interface MarkedWord {
  /** The text, as written. */
  text: string;
  /** What it is. */
  style: Meaning;
}

/** A part of a sentence: plain text, or text marked by what it is ({@link MarkedWord}). */
export type Word = string | MarkedWord;

/** A sentence, or a line of text, its parts in order. */
export type Words = readonly Word[];

/**
 * Marks text as a file or a folder's path.
 *
 * @param text - The path, as shown.
 * @returns The marked word.
 */
export function asPath(text: string): MarkedWord {
  return { text, style: 'path' };
}

/**
 * Marks text as an environment variable's name.
 *
 * @param text - The name.
 * @returns The marked word.
 */
export function asVariable(text: string): MarkedWord {
  return { text, style: 'variable' };
}

/**
 * Marks text as a command to run.
 *
 * @param text - The command, as typed: `git status`.
 * @returns The marked word.
 */
export function asCommand(text: string): MarkedWord {
  return { text, style: 'command' };
}

/**
 * Marks text as a key in a file, or a key path.
 *
 * @param text - The key, or the path, as written: `port`, `servers.main.port`.
 * @returns The marked word.
 */
export function asKey(text: string): MarkedWord {
  return { text, style: 'key' };
}

/**
 * Marks text as a thing's name, such as an environment, a database, a table or a branch.
 *
 * @param text - The name, as shown.
 * @returns The marked word.
 */
export function asName(text: string): MarkedWord {
  return { text, style: 'name' };
}

/**
 * Quotes a value the person typed that bfloo could not use, as git does: between single quotes,
 * which are plain text, so they are there on a terminal and piped alike, while the value inside
 * keeps its own mark (a name bold, a path cyan, a variable purple). A thing that exists, such as
 * the name a suggestion offers or a table in a report, is not quoted: it is marked as it is.
 *
 * @param typed - The value, as typed: plain text, or text marked by what it is.
 * @returns The value between single quotes, as words for a sentence.
 */
export function asTyped(typed: Word): Words {
  return sentence(["'", typed, "'"]);
}

/**
 * Writes a sentence from a template, each value spliced in where it stands: plain text, a marked
 * word, or words. Plain text beside plain text is joined, and empty text left out, so a sentence
 * comes out the same however it was put together: `` say`${asVariable('HOME')} isn't set.` `` gives
 * `[{ text: 'HOME', style: 'variable' }, " isn't set."]`.
 *
 * @param strings - The template's text.
 * @param values - The values between them.
 * @returns The sentence.
 */
export function say(strings: TemplateStringsArray, ...values: readonly (Word | Words)[]): Words {
  return sentence(strings.flatMap((text, index) => [text, values[index] ?? '']));
}

/**
 * Lays words, and lists of them, end to end as one sentence: plain text beside plain text joined,
 * empty text left out, as {@link say} does with a template's parts. For a sentence built from a
 * list, where a template can't hold it.
 *
 * @param parts - The parts, each a word or words, in order.
 * @returns The sentence.
 */
export function sentence(parts: readonly (Word | Words)[]): Words {
  const words: Word[] = [];
  for (const word of parts.flatMap((part) => (isWord(part) ? [part] : part))) {
    // Empty text, nothing; plain text after plain text, joined to it; anything else, after it
    const before = words.at(-1);
    if (word === '') {
      continue;
    }
    if (typeof word === 'string' && typeof before === 'string') {
      words[words.length - 1] = `${before}${word}`;
    } else {
      words.push(word);
    }
  }
  return words;
}

/**
 * Lists words the way a sentence does, unquoted, the last joined by "and" or the word given: `a`,
 * `a and b`, `a, b or c`, each item as marked.
 *
 * @param items - The items, each a word or words, in the order to list them.
 * @param last - The word before the last item; left out: `and`.
 * @returns The list. Empty for no items.
 */
export function joinedWords(items: readonly (Word | Words)[], last = 'and'): Words {
  // One item, or none, stands alone; more, commas between all but the last two
  const final = items.at(-1);
  if (final === undefined || items.length === 1) {
    return sentence(items);
  }
  const listed = items.slice(0, -1).flatMap((item, index) => (index === 0 ? [item] : [', ', item]));
  return sentence([...listed, ` ${last} `, final]);
}

/**
 * Lists keys the way a sentence does: each marked as a key, never in quotes (the mark is what
 * sets a key apart, as of 2026-11-21), the last joined by "and": `host`, `host and user`,
 * `a, b and c`.
 *
 * @param keys - The keys, in the order to list them.
 * @returns The list. Empty for no keys.
 */
export function listedKeys(keys: readonly string[]): Words {
  return joinedWords(keys.map((key) => asKey(key)));
}

/**
 * Makes words start a sentence: a first word of plain text gets a capital first letter, and any
 * other first word is left as it is, as a marked word (a path, a variable, a key, a command) is
 * shown as written. A first letter that is a capital already, or a first character that is no
 * letter, stays as it is.
 *
 * @param words - The words that open a sentence.
 * @returns The words, the first of them as above; the same words for none.
 */
export function startingSentence(words: Words): Words {
  // 1. Nothing to capitalise: no words, or a first word that is marked
  const [first, ...rest] = words;
  if (typeof first !== 'string') {
    return words;
  }

  // 2. The first character (a whole code point) in capitals, the rest as it is; the text joined
  // back to the other words, which `sentence` does
  const [letter = ''] = first;
  return sentence([letter.toUpperCase(), first.slice(letter.length), rest]);
}

/**
 * Gives a sentence as plain text, its marks dropped: for output a program reads, for a message an
 * `Error` carries, and for a spec that reads the words alone.
 *
 * @param words - The sentence.
 * @returns Its text.
 */
export function plain(words: Words): string {
  return words.map((word) => (typeof word === 'string' ? word : word.text)).join('');
}

// Whether a part is one word, not a list of them
function isWord(part: Word | Words): part is Word {
  return typeof part === 'string' || 'text' in part;
}
