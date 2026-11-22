// Reading a YAML file: its value, where each key and value is written, and every problem at once.
// What the value must hold is its reader's business; this area knows only YAML

import { LineCounter, parseDocument, Parser, type YAMLError } from 'yaml';

import { keyPath, type Position, type Problem } from '../problems.ts';
import { offsetsOf, scanKeys, type WrittenKey } from './keys.ts';
import { scanTokens } from './refusals.ts';
import { repeatedKeyWords, yamlWords } from './yaml-errors.ts';

/** Where a key and its value are written: what a problem about either points at. */
export interface YamlPlace {
  /** The key's place; for a list item, the item's. */
  key: Position;
  /** The value's place; the key's when the key has no value written. */
  value: Position;
}

/** A YAML file read without a problem: its value, and where each key and value is written. */
export interface YamlFile {
  /** The file's value: a mapping, a list or a scalar; `null` for an empty file. */
  value: unknown;
  /**
   * Finds where a key and its value are written, for a problem about them: an unknown key points
   * at the key, a wrong value at the value.
   *
   * @param path - The keys from the top of the file, and the indexes of list items, as a schema's
   * issue gives them.
   * @returns The place of the last step; where the path leaves the file, as for a key that must be
   * written and isn't, the place of the last step the file has.
   */
  at: (path: readonly PropertyKey[]) => YamlPlace;
}

/** A YAML file that can't be read as it is. */
export interface YamlProblems {
  /** Every problem in it, in the order of the text. */
  problems: Problem[];
}

// The byte-order mark an editor may put first, which is no part of the text
const BYTE_ORDER_MARK = '﻿';

/**
 * Reads YAML text as YAML 1.2, the core schema, and refuses what would make a value mean
 * something other than what is written where it stands:
 *
 * - a key written twice in one mapping, or a key that is a list or a mapping;
 * - more than one document (`---`);
 * - a directive (`%YAML 1.1`), an anchor (`&name`), an alias (`*name`) or a tag (`!!str`), so no
 *   value is borrowed, typed or read another way, and no file can expand into gigabytes;
 * - values nested deeper than the reader's limit (`MAX_DEPTH`), refused alone before anything
 *   else is read.
 *
 * `<<` is a key like any other: merge keys belong to YAML 1.1. A byte-order mark at the start is
 * left out, so positions match what an editor shows. Never throws, whatever the text.
 *
 * @param source - The file's text.
 * @returns The file, or every problem in it.
 */
export function readYaml(source: string): YamlFile | YamlProblems {
  // 1. The text without a byte-order mark, and a way to turn an offset in it into the line and
  // column an editor shows; the parser counts the lines as it goes
  const text = source.startsWith(BYTE_ORDER_MARK) ? source.slice(1) : source;
  const lines = new LineCounter();
  const place = (offset: number): Position => {
    const { line, col } = lines.linePos(offset);
    return { line, column: col };
  };

  // 2. The tokens first, and alone for a text too deep: what reads the document after them calls
  // itself once per level
  const tokens = scanTokens([...new Parser(lines.addNewLine).parse(text)], place);
  if (tokens.tooDeep) {
    return { problems: tokens.problems };
  }

  // 3. The document, as YAML 1.2 with merge keys off and a key written twice reported
  const document = parseDocument(text, {
    version: '1.2',
    schema: 'core',
    merge: false,
    uniqueKeys: true,
    prettyErrors: false
  });

  // 4. Every problem at once, in the order of the text: the yaml package's, the refused tokens and
  // the keys that aren't plain text
  const keys = scanKeys(document, place);
  // Where the package says a map is nested in a compact one: it says the same fault again there
  // as a key over more than one line, which is one problem, not two
  const nestedAt = new Set(
    document.errors.filter(({ code }) => code === 'BLOCK_AS_IMPLICIT_KEY').map(({ pos }) => pos[0])
  );
  const problems = [
    ...[...document.errors, ...document.warnings]
      // A tag is refused from the tokens, wherever it is
      .filter(({ code }) => code !== 'TAG_RESOLVE_FAILED')
      .filter(({ code, pos }) => code !== 'MULTILINE_IMPLICIT_KEY' || !nestedAt.has(pos[0]))
      .map((error) => fromYaml(error, keys.written, place)),
    ...tokens.problems,
    ...keys.problems
  ].sort((a, b) => a.line - b.line || a.column - b.column);

  // 5. Any problem, and the value isn't handed out; none, and it comes with a way to find where
  // each of its keys and values is written
  if (problems.length > 0) {
    return { problems };
  }
  return {
    value: document.toJS(),
    at: (path) => {
      const { key, value } = offsetsOf(document, path);
      return { key: place(key), value: place(value) };
    }
  };
}

// One of the yaml package's errors or warnings as a problem, in our words where its own would
// leave a person asking what to do
function fromYaml(
  { code, message, pos: [offset] }: YAMLError,
  written: ReadonlyMap<number, WrittenKey>,
  place: (offset: number) => Position
): Problem {
  // 1. A key written twice, named with its path, which the package's message leaves out
  const repeated = written.get(offset);
  if (code === 'DUPLICATE_KEY' && repeated !== undefined) {
    return {
      ...place(offset),
      path: keyPath(repeated.path),
      message: repeatedKeyWords(repeated.key)
    };
  }

  // 2. More than one document, said as the rule the file breaks
  if (code === 'MULTIPLE_DOCS') {
    return {
      ...place(offset),
      message: ["The file holds more than one YAML document, split by '---': it must hold one."]
    };
  }

  // 3. Any other, in our words where `yamlWords` has them, the package's own otherwise
  return { ...place(offset), message: yamlWords(code, message) };
}
