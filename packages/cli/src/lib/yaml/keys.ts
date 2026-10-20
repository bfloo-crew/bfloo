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
  // Each key written, by where it starts, and the problems found on the way
  const written = new Map<number, WrittenKey>();
  const problems: Problem[] = [];
  visit(document, {
    Pair(_, pair, ancestors) {
      // A plain key, kept with its path for the yaml package's report of one written twice
      if (isScalar(pair.key)) {
        written.set(start(pair.key), {
          key: String(pair.key.value),
          path: [...pathOf(ancestors), String(pair.key.value)]
        });
      } else if (isNode(pair.key)) {
        // A list or a mapping as a key, refused where it starts, under the mapping it sits in
        const parent = pathOf(ancestors);
        problems.push({
          ...place(start(pair.key)),
          ...(parent.length > 0 ? { path: keyPath(parent) } : {}),
          message: ['A key must be plain text, not a list or a mapping.']
        });
      }
    }
  });
  return { written, problems };
}

// The key path of what sits below the mappings and lists given, from the top of the document
function pathOf(ancestors: readonly unknown[]): (string | number)[] {
  return ancestors.flatMap<string | number>((link, index) => {
    // 1. A pair's key names the step below it
    if (isPair(link)) {
      return [isScalar(link.key) ? String(link.key.value) : String(link.key)];
    }

    // 2. A list's step is the index of the item below it, the next ancestor
    if (isSeq(link) && index + 1 < ancestors.length) {
      return [link.items.indexOf(ancestors[index + 1])];
    }

    // 3. The document and a mapping take no step of their own: their pairs do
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
  // 1. The top of the document, where a path with no step points
  let node: unknown = document.contents;
  const top = isNode(node) ? start(node) : 0;
  let found = { key: top, value: top };

  // 2. One step down at a time, stopping at the first the document doesn't have
  for (const step of path) {
    // A mapping's step: the pair whose key is the step's name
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
      // A list's step: the item at that index, which is both its key and its value
      const item = node.items[step];
      if (!isNode(item)) {
        break;
      }
      found = { key: start(item), value: start(item) };
      node = item;
    } else {
      // A step into a scalar, or a name into a list: the path leaves the document here
      break;
    }
  }

  // 3. The places of the last step the document has
  return found;
}

// Where a node starts in the text. A parsed node always has its range; only a node built in code
// lacks one, which this file never reads
function start(node: Node): number {
  return node.range?.[0] ?? 0;
}
