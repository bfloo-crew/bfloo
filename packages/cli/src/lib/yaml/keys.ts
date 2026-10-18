// Where each key and value of a YAML document is written: the keys by where they start, for the
// duplicates the yaml package reports by offset, and the offsets a path leads to

import { type Document, isMap, isNode, isPair, isScalar, isSeq, type Node, visit } from 'yaml';

import { keyPath, type Position, type Problem } from '../problems.ts';

/** A key written in a document: its text, and its path from the top. */
export interface WrittenKey {
  /** The key, as text. */
  key: string;
  /** The keys from the top of the document to it, and the indexes of list items, it included. */
  path: (string | number)[];
}

/**
 * Walks every key of a document once: each written key by the offset it starts at, and a problem
 * for each key that is a list or a mapping.
 *
 * @param document - The document, as the yaml package parsed it.
 * @param place - Turns an offset in the text into its line and column.
 * @returns The written keys, by offset, and the problems.
 */
export function scanKeys(
  document: Document,
  place: (offset: number) => Position
): { written: Map<number, WrittenKey>; problems: Problem[] } {
  const written = new Map<number, WrittenKey>();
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

// The key path of what sits below the mappings and lists given, from the top of the document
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

/**
 * Finds where a path's key and value are written, as offsets in the text: for a path that leaves
 * the document, the last step it has.
 *
 * @param document - The document, as the yaml package parsed it.
 * @param path - The keys from the top, and the indexes of list items.
 * @returns The offsets of the key and of the value; the key's for both when the value isn't
 * written.
 */
export function offsetsOf(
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
      // `key:` with nothing after it holds a scalar that takes no characters, starting past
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
