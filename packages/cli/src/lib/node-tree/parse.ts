// Reading the text form of a stored tree, as PostgreSQL's `outfuncs.c` writes it and `pg_strtok`
// cuts it into words, into a tree of values. It knows no node's fields: that is `fields.ts`

import { MAX_LIST_DEPTH, MAX_TREE_DEPTH } from './constants.ts';
import type {
  NodeValue,
  NumbersType,
  TreeDatum,
  TreeList,
  TreeNode,
  TreeNumbers
} from './types.ts';

// One word of the text: as written (`raw`, with its backslashes), as read (`text`, without them),
// and where it starts, counted from 0
interface Word {
  raw: string;
  text: string;
  start: number;
}

// Where the reader stands in the words of one text; each reader moves `at` as it takes words
interface Reader {
  words: readonly Word[];
  at: number;
}

// What a reader answers when the text is not a tree: a sentence
interface ReadProblem {
  problem: string;
}

// The characters `pg_strtok` skips between words
const BLANKS: ReadonlySet<string> = new Set([' ', '\n', '\t']);

// The characters that are a word alone
const BRACKETS: ReadonlySet<string> = new Set(['(', ')', '{', '}']);

// The first word of a list of numbers, by the kind it holds
const NUMBERS_TYPES: ReadonlyMap<string, NumbersType> = new Map([
  ['i', 'int'],
  ['o', 'oid'],
  ['x', 'xid'],
  ['b', 'bitmap']
]);

// A whole number as written, signed or not
const INTEGER = /^-?\d+$/;

// A datum's length as written: a number with no sign
const LENGTH = /^\d+$/;

// The least a byte of a datum can be written as: a signed `char`'s
const SIGNED_BYTE_MIN = -128;

// The most a byte of a datum can be written as: an unsigned `char`'s
const UNSIGNED_BYTE_MAX = 255;

// Whether a reader's answer is a problem and not a value
function failed<T extends object>(answer: T | ReadProblem): answer is ReadProblem {
  return 'problem' in answer;
}

// Where a word is, for a problem about it
function placeOf(word: Word): string {
  return `at character ${word.start + 1}`;
}

// The word that runs from `start` to the next blank or bracket, its backslashes taken out of
// `text`, a backslash keeping the character after it whatever it is
function plainWordFrom(text: string, start: number): Word {
  let at = start;
  let read = '';
  while (at < text.length) {
    const next = text.charAt(at);
    if (BLANKS.has(next) || BRACKETS.has(next)) {
      break;
    }
    if (next === '\\' && at + 1 < text.length) {
      read += text.charAt(at + 1);
      at += 2;
    } else {
      read += next;
      at += 1;
    }
  }
  return { raw: text.slice(start, at), text: read, start };
}

// Cuts a text into words as `pg_strtok` does: a bracket is a word alone, and any other word runs to
// the next blank or bracket
function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);

    // 1. Blanks between words are skipped
    if (BLANKS.has(char)) {
      at += 1;
      continue;
    }

    // 2. A bracket is a word of its own
    if (BRACKETS.has(char)) {
      words.push({ raw: char, text: char, start: at });
      at += 1;
      continue;
    }

    // 3. Anything else is a word that runs on
    const word = plainWordFrom(text, at);
    words.push(word);
    at += word.raw.length;
  }
  return words;
}

// The next word, moving past it, or undefined at the end of the text
function take(reader: Reader): Word | undefined {
  const word = reader.words[reader.at];
  if (word !== undefined) {
    reader.at += 1;
  }
  return word;
}

// The numbers of a list written `(i …)`, `(o …)`, `(x …)` or `(b …)`, from the first number to the
// closing bracket
function readNumbers(reader: Reader, type: NumbersType): TreeNumbers | ReadProblem {
  const values: number[] = [];
  for (;;) {
    // 1. The next number, or the end of the list
    const word = take(reader);
    if (word === undefined) {
      return { problem: 'the text ends inside a list of numbers' };
    }
    if (word.raw === ')') {
      return { kind: 'numbers', type, values };
    }

    // 2. A whole number, which a program can hold exactly
    const value = Number(word.raw);
    if (!INTEGER.test(word.raw) || !Number.isSafeInteger(value)) {
      return { problem: `'${word.raw}' is no whole number ${placeOf(word)}, in a list of numbers` };
    }
    values.push(value);
  }
}

// The bytes of a datum, after its length and its `[`, up to the closing `]`: each byte taken modulo
// 256, so a signed `char` and an unsigned one read the same
function readDatum(reader: Reader, length: number, lengthWord: Word): TreeDatum | ReadProblem {
  const bytes: number[] = [];
  for (;;) {
    // 1. The next byte, or the end of the datum
    const word = take(reader);
    if (word === undefined) {
      return { problem: `the text ends inside the datum ${placeOf(lengthWord)}` };
    }
    if (word.raw === ']') {
      break;
    }

    // 2. A whole number a `char` can be, signed or unsigned, put into 0 to 255
    const value = Number(word.raw);
    if (!INTEGER.test(word.raw) || value < SIGNED_BYTE_MIN || value > UNSIGNED_BYTE_MAX) {
      return { problem: `'${word.raw}' is no byte ${placeOf(word)}, in a datum` };
    }
    bytes.push(((value % 256) + 256) % 256);
  }

  // 3. The length is the one the text states: for a type passed by value it is the type's, while the
  // bytes are the whole word the value sits in (a 4-byte integer states 4 and holds 8), so the two
  // are not held to each other
  return { kind: 'datum', length, bytes };
}

// How deep the reader stands: the levels of nodes it is in, and the lists directly inside one
// another it is in since the last node
interface Depth {
  nodes: number;
  lists: number;
}

// The values of a list up to its closing bracket
function readItems(reader: Reader, depth: Depth): TreeList | ReadProblem {
  const items: NodeValue[] = [];
  for (;;) {
    // 1. The next item, or the end of the list
    const next = reader.words[reader.at];
    if (next === undefined) {
      return { problem: 'the text ends inside a list' };
    }
    if (next.raw === ')') {
      reader.at += 1;
      return { kind: 'list', items };
    }

    // 2. The item, one list deeper
    const item = readValue(reader, { nodes: depth.nodes, lists: depth.lists + 1 });
    if (failed(item)) {
      return item;
    }
    items.push(item);
  }
}

// A list, after its `(`: a list of numbers when its first word is one of their letters, else the
// values up to the closing bracket
function readList(reader: Reader, depth: Depth): NodeValue | ReadProblem {
  const first = reader.words[reader.at];
  const type = first === undefined ? undefined : NUMBERS_TYPES.get(first.raw);
  if (type === undefined) {
    return readItems(reader, depth);
  }
  reader.at += 1;
  return readNumbers(reader, type);
}

// One `:field value` of a node, after the node's tag, put into its fields; or what is wrong
function readField(
  reader: Reader,
  depth: Depth,
  tag: Word,
  word: Word,
  fields: Map<string, NodeValue>
): ReadProblem | undefined {
  // 1. A name with a colon before it, written once
  const name = word.raw.slice(1);
  if (!word.raw.startsWith(':') || name === '') {
    return {
      problem: `'${word.raw}' is no field of the node '${tag.text}' ${placeOf(word)}: a field is written with a colon before its name`
    };
  }
  if (fields.has(name)) {
    return { problem: `the node '${tag.text}' writes its field '${name}' twice` };
  }

  // 2. Its value, one level of nodes deeper
  const value = readValue(reader, { nodes: depth.nodes + 1, lists: 0 });
  if (failed(value)) {
    return value;
  }
  fields.set(name, value);
  return undefined;
}

// A node, after its `{`: its tag, then each `:field value` up to the closing bracket
function readNode(reader: Reader, depth: Depth): TreeNode | ReadProblem {
  // 1. The tag, a word and no bracket
  const tag = take(reader);
  if (tag === undefined || BRACKETS.has(tag.raw)) {
    return { problem: 'a node has no tag' };
  }

  // 2. Each field, up to the closing bracket
  const fields = new Map<string, NodeValue>();
  for (;;) {
    const word = take(reader);
    if (word === undefined) {
      return { problem: `the text ends inside the node '${tag.text}'` };
    }
    if (word.raw === '}') {
      return { kind: 'node', tag: tag.text, fields };
    }
    const problem = readField(reader, depth, tag, word, fields);
    if (problem !== undefined) {
      return problem;
    }
  }
}

// One value of the text, from its first word: a node, a list, `<>`, a datum, or a token
function readValue(reader: Reader, depth: Depth): NodeValue | ReadProblem {
  // 1. The first word, and a depth the reader stays within, so a hostile text cannot decide how far
  // this calls itself
  const word = take(reader);
  if (word === undefined) {
    return { problem: 'the text ends where a value was expected' };
  }
  if (depth.nodes > MAX_TREE_DEPTH) {
    return { problem: `the text nests deeper than ${MAX_TREE_DEPTH} levels ${placeOf(word)}` };
  }
  if (depth.lists > MAX_LIST_DEPTH) {
    return { problem: `the text nests lists deeper than ${MAX_LIST_DEPTH} ${placeOf(word)}` };
  }

  // 2. Brackets open a node or a list; a closing one has nothing to close
  if (word.raw === '{') {
    return readNode(reader, depth);
  }
  if (word.raw === '(') {
    return readList(reader, depth);
  }
  if (word.raw === ')' || word.raw === '}') {
    return { problem: `unexpected '${word.raw}' ${placeOf(word)}` };
  }

  // 3. `<>` is NULL, or a list with nothing in it
  if (word.raw === '<>') {
    return { kind: 'null' };
  }

  // 4. A number followed by `[` is a datum's length
  if (LENGTH.test(word.raw) && reader.words[reader.at]?.raw === '[') {
    reader.at += 1;
    return readDatum(reader, Number(word.raw), word);
  }

  // 5. Anything else is a token, a string when it is written in double quotes
  if (word.raw.startsWith('"')) {
    if (word.text.length < 2 || !word.text.endsWith('"')) {
      return { problem: `the string ${placeOf(word)} is never closed` };
    }
    return { kind: 'token', text: word.text.slice(1, -1), quoted: true };
  }
  return { kind: 'token', text: word.text, quoted: false };
}

/**
 * Reads the text of a stored tree (`pg_node_tree`) as PostgreSQL's `outfuncs.c` writes it, on any
 * major, into a tree of values.
 *
 * It reads what the format has and nothing of what a node's fields mean:
 *
 * - a node, `{TAG :field value …}`;
 * - a list, `( … )`, and a list of numbers, `(i …)` of integers, `(o …)` of ids, `(x …)` of
 *   transaction ids, `(b …)` of a set;
 * - `<>`, for NULL and an empty list;
 * - a datum, `length [ byte byte … ]`, each byte taken modulo 256, so a server that prints 255 as
 *   -1 and one that prints it as 255 give the same tree;
 * - a token: a number, `true`, `false` or a name written bare, or a string in double quotes,
 *   a backslash keeping the character after it, as `pg_strtok` reads it.
 *
 * **Problems** (never thrown, whatever the text):
 *
 * - the text is empty, or has more than one tree;
 * - a bracket is never closed, or closes nothing;
 * - a node has no tag, or a field with no colon, or the same field twice;
 * - a number list holds something that is no whole number;
 * - a datum holds something that is no byte, or is never closed;
 * - a string is never closed;
 * - the text nests deeper than `MAX_TREE_DEPTH` levels of nodes, or `MAX_LIST_DEPTH` lists directly
 *   inside lists.
 *
 * @param text - The text of one stored tree.
 * @returns The tree, or a sentence saying where the text is not one.
 */
export function parseNodeTree(text: string): { tree: NodeValue } | { problem: string } {
  // 1. The words of the text, which must hold a tree
  const reader: Reader = { words: wordsOf(text), at: 0 };
  if (reader.words.length === 0) {
    return { problem: 'the text is empty' };
  }

  // 2. The tree itself
  const tree = readValue(reader, { nodes: 0, lists: 0 });
  if (failed(tree)) {
    return tree;
  }

  // 3. Nothing may follow it: a second tree is a text of something else
  const extra = reader.words[reader.at];
  if (extra !== undefined) {
    return { problem: `unexpected '${extra.raw}' after the tree ${placeOf(extra)}` };
  }
  return { tree };
}
