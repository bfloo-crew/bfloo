// Reading a YAML file bfloo is given, such as `bfloo/config.yaml`: its value, where each key and
// value is written, and every problem at once. What the value must hold is the schema's business;
// this file knows only YAML

import {
  type Document,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  parseDocument,
  Parser,
  visit,
  type YAMLError
} from 'yaml';

import { keyPath, type Position, type Problem } from '../problems.ts';

/** Where a key and its value are written: what a problem about either points at. */
export interface Place {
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
  at: (path: readonly PropertyKey[]) => Place;
}

/** A YAML file that can't be read as it is. */
export interface YamlProblems {
  /** Every problem in it, in the order of the text. */
  problems: Problem[];
}

// The YAML a config is written in is plain: a value is what is written where it stands, with
// nothing borrowed, typed or redefined elsewhere. These are what the parser's tokens show of the
// rest, each with what to say; a comment holds no token, so none is found inside one
const REFUSED = new Map<string, (written: string) => string>([
  [
    'directive',
    (written) => `'${written}' is a YAML directive, which this file doesn't use: remove it.`
  ],
  [
    'anchor',
    (written) => `'${written}' marks a value for reuse, which this file doesn't allow: remove it.`
  ],
  [
    'alias',
    (written) =>
      `'${written}' reuses a value from elsewhere in the file, which this file doesn't allow: ` +
      'write the value out here instead.'
  ],
  [
    'tag',
    (written) => `'${written}' sets a value's type, which this file doesn't allow: remove it.`
  ]
]);

const BYTE_ORDER_MARK = '﻿';

// The parser's tokens that open a level: a block mapping, a block list, a flow `{}` or `[]`
const COLLECTIONS = new Set(['block-map', 'block-seq', 'flow-collection']);
// The deepest a config nests is six levels (environments.local.connections.main.tls.mode); a text
// past this is refused before anything reads it level by level
const DEEPEST = 64;

/**
 * Reads YAML text as YAML 1.2, the core schema, and refuses what would make a value mean
 * something other than what is written where it stands:
 *
 * - a key written twice in one mapping, or a key that is a list or a mapping;
 * - more than one document (`---`);
 * - a directive (`%YAML 1.1`), an anchor (`&name`), an alias (`*name`) or a tag (`!!str`), so no
 *   value is borrowed, typed or read another way, and no file can expand into gigabytes;
 * - values nested more than 64 levels deep, as no config is, refused alone before anything else
 *   is read.
 *
 * `<<` is a key like any other: merge keys belong to YAML 1.1. A byte-order mark at the start is
 * left out, so positions match what an editor shows. Never throws, whatever the text.
 *
 * @param source - The file's text.
 * @returns The file, or every problem in it.
 */
export function readYaml(source: string): YamlFile | YamlProblems {
  const text = source.startsWith(BYTE_ORDER_MARK) ? source.slice(1) : source;
  const lines = new LineCounter();
  const place = (offset: number): Position => {
    const { line, col } = lines.linePos(offset);
    return { line, column: col };
  };
  // The tokens first, and alone for a text too deep: what reads the document after them calls
  // itself once per level
  const tokens = scanTokens([...new Parser(lines.addNewLine).parse(text)], place);
  if (tokens.tooDeep) {
    return { problems: tokens.problems };
  }

  const document = parseDocument(text, {
    version: '1.2',
    schema: 'core',
    merge: false,
    uniqueKeys: true,
    prettyErrors: false
  });
  const keys = scanKeys(document, place);
  const problems = [
    ...[...document.errors, ...document.warnings]
      // A tag is refused from the tokens, wherever it is
      .filter(({ code }) => code !== 'TAG_RESOLVE_FAILED')
      .map((error) => fromYaml(error, keys.written, place)),
    ...tokens.problems,
    ...keys.problems
  ].sort((a, b) => a.line - b.line || a.column - b.column);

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
  written: ReadonlyMap<number, { key: string; path: (string | number)[] }>,
  place: (offset: number) => Position
): Problem {
  const repeated = written.get(offset);
  if (code === 'DUPLICATE_KEY' && repeated !== undefined) {
    return {
      ...place(offset),
      path: keyPath(repeated.path),
      message: `'${repeated.key}' is written twice in the same block: keep one.`
    };
  }
  if (code === 'MULTIPLE_DOCS') {
    return {
      ...place(offset),
      message: "The file holds more than one YAML document, split by '---': it must hold one."
    };
  }
  return { ...place(offset), message: /[.?!]$/.test(message) ? message : `${message}.` };
}

// Every directive, anchor, alias and tag the text writes, from the parser's tokens; or, for a text
// nested deeper than any config needs, that alone. A loop, not recursion: a file a thousand levels
// deep would overflow the call stack of a walk that calls itself
function scanTokens(
  tokens: readonly unknown[],
  place: (offset: number) => Position
): { problems: Problem[]; tooDeep: boolean } {
  const problems: Problem[] = [];
  const stack = tokens.map((token) => ({ token, depth: 0 }));
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const { token, depth } = next;
    if (Array.isArray(token)) {
      stack.push(...token.map((item: unknown) => ({ token: item, depth })));
      continue;
    }
    if (typeof token !== 'object' || token === null) {
      continue;
    }
    let inner = depth;
    if ('type' in token && typeof token.type === 'string') {
      const offset = 'offset' in token && typeof token.offset === 'number' ? token.offset : 0;
      if (COLLECTIONS.has(token.type)) {
        inner = depth + 1;
        if (inner > DEEPEST) {
          const message = `Values nest more than ${DEEPEST} levels deep here, which no config needs.`;
          return { problems: [{ ...place(offset), message }], tooDeep: true };
        }
      }
      const refusal = REFUSED.get(token.type);
      if (refusal !== undefined && 'source' in token && typeof token.source === 'string') {
        problems.push({ ...place(offset), message: refusal(token.source) });
      }
    }
    stack.push(...Object.values(token).map((item: unknown) => ({ token: item, depth: inner })));
  }
  return { problems, tooDeep: false };
}

// One pass over the keys: each written key by where it starts, for the duplicates the yaml package
// reports by offset, and a problem for each key that is a list or a mapping
function scanKeys(
  document: Document,
  place: (offset: number) => Position
): {
  written: Map<number, { key: string; path: (string | number)[] }>;
  problems: Problem[];
} {
  const written = new Map<number, { key: string; path: (string | number)[] }>();
  const problems: Problem[] = [];
  visit(document, {
    Pair(_, pair, ancestors) {
      if (isScalar(pair.key)) {
        written.set(start(pair.key), {
          key: String(pair.key.value),
          path: [...pathOf(ancestors), String(pair.key.value)]
        });
      } else if (isNode(pair.key)) {
        const parent = pathOf(ancestors);
        problems.push({
          ...place(start(pair.key)),
          ...(parent.length > 0 ? { path: keyPath(parent) } : {}),
          message: 'A key must be plain text, not a list or a mapping.'
        });
      }
    }
  });
  return { written, problems };
}

// The key path of what sits below the mappings and lists given, from the top of the file
function pathOf(ancestors: readonly unknown[]): (string | number)[] {
  return ancestors.flatMap<string | number>((link, index) => {
    if (isPair(link)) {
      return [isScalar(link.key) ? String(link.key.value) : String(link.key)];
    }
    if (isSeq(link) && index + 1 < ancestors.length) {
      return [link.items.indexOf(ancestors[index + 1])];
    }
    return [];
  });
}

// Where a path's key and value are written, as offsets in the text: for a path that leaves the
// file, the last step it has
function offsetsOf(
  document: Document,
  path: readonly PropertyKey[]
): { key: number; value: number } {
  let node: unknown = document.contents;
  const top = isNode(node) ? start(node) : 0;
  let found = { key: top, value: top };
  for (const step of path) {
    if (isMap(node)) {
      const pair = node.items.find(
        (item) => isScalar(item.key) && String(item.key.value) === String(step)
      );
      if (pair === undefined || !isNode(pair.key)) {
        break;
      }
      const key = start(pair.key);
      // `databases:` with nothing after it holds a scalar that takes no characters, starting past
      // the colon; `""` takes two, and is written
      const { value } = pair;
      const written = isNode(value) && value.range?.[0] !== value.range?.[1];
      found = { key, value: written ? start(value) : key };
      node = pair.value;
    } else if (isSeq(node) && typeof step === 'number') {
      const item = node.items[step];
      if (!isNode(item)) {
        break;
      }
      found = { key: start(item), value: start(item) };
      node = item;
    } else {
      break;
    }
  }
  return found;
}

// Where a node starts in the text. A parsed node always has its range; only a node built in code
// lacks one, which this file never reads
function start(node: Node): number {
  return node.range?.[0] ?? 0;
}
