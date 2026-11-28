// Every value in a parsed document with its path: what a rule that looks at every value of a file
// walks, whatever the file is for

import { isMapping } from './mapping.ts';

/** One value in a document, and where it is written. */
export interface ValueNode {
  /** The keys and list places that lead to the value from the document's top, in order. */
  path: (string | number)[];
  /** The value itself. */
  node: unknown;
}

/**
 * Lists every value in a value, itself included, with its path, in the order it is written. The
 * YAML reader refuses a file nested deeply enough to strain the recursion (`readYaml`). Pure.
 *
 * @param value - The document, or a part of it.
 * @param path - The path of `value` from the document's top; left out for the top itself.
 * @returns The value, then each item of a list and entry of a mapping, all the way down.
 */
export function nodes(value: unknown, path: (string | number)[] = []): ValueNode[] {
  // 1. The value itself first, then each item of a list or entry of a mapping, all the way down
  const found: ValueNode[] = [{ path, node: value }];
  if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...nodes(item, [...path, index])));
  } else if (isMapping(value)) {
    for (const [key, item] of Object.entries(value)) {
      found.push(...nodes(item, [...path, key]));
    }
  }
  return found;
}
