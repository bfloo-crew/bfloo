// Test only: the stored forms (PostgreSQL's node trees, as text) that the snapshot, comparison and
// stack specs pin, said for each PostgreSQL major and as the snapshot keeps them for `bfloo review`
// (snapshot/read.integration.spec.ts, diff/compare.integration.spec.ts,
// diff/stack-*.integration.spec.ts). It states how the major's text differs and hands the text to
// the walk (`reviewFormOf`), so a spec that pins a form through it holds the wiring and the
// rewrite; what the walk itself gives is pinned by hand in snapshot/trees.unit.spec.ts and
// snapshot/trees.integration.spec.ts (as of 2026-12-10)

import { forMajor, type PostgresMajor } from '@bfloo/test-harness';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { parseNodeTree } from '../lib/node-tree/parse.ts';
import type { NodeFields, NodeValue } from '../lib/node-tree/types.ts';
import { reviewFormOf } from '../snapshot/trees.ts';

// How a node tree written on PostgreSQL 16 reads on another major, one rewrite for each major,
// from the texts each server gave (measured on 2026-11-25, PostgreSQL 15.x to 18.x):
// - 15 has no `:varnullingrels` in a variable: it began in 16;
// - 16 and 17 write the trees alike, so the pinned texts are theirs;
// - 18 adds `:varreturningtype 0` to a variable, after `:varlevelsup 0`.
const NODE_TREE_REWRITES: Record<PostgresMajor, (text: string) => string> = {
  15: (text) => text.replaceAll(' :varnullingrels (b)', ''),
  16: (text) => text,
  17: (text) => text,
  18: (text) =>
    text.replaceAll(' :varlevelsup 0 :varnosyn', ' :varlevelsup 0 :varreturningtype 0 :varnosyn')
};

// What a pinned node tree looks like: a node or a list of them, written as the server writes it.
// A string that is not a tree (a printed definition, a name) is never one of these
const TREE_LIKE = /^\(*\{[A-Z]+ :/;

// The text of a pinned tree, which has no `:location`, with the location of each node that has
// one put back as -1: the pinned forms were written before the snapshot kept a tree whole, with
// each location cut out, and a tree is read only whole
function withLocations(value: NodeValue, fields: NodeFields): NodeValue {
  // 1. A node: its children first, then its location if its table lists one and the text lacks it
  if (value.kind === 'node') {
    const restored = new Map<string, NodeValue>();
    for (const [name, field] of value.fields) {
      restored.set(name, withLocations(field, fields));
    }
    if (fields.get(value.tag)?.fields.has('location') === true && !restored.has('location')) {
      restored.set('location', { kind: 'token', text: '-1', quoted: false });
    }
    return { ...value, fields: restored };
  }

  // 2. A list: each item
  if (value.kind === 'list') {
    return { ...value, items: value.items.map((item) => withLocations(item, fields)) };
  }

  // 3. Anything else stands
  return value;
}

// A node tree as the major writes it, without its locations, as the snapshot keeps it for `bfloo
// review` on that major (`reviewFormOf`); the text itself when it cannot be read, as the
// snapshot does (`readExpression`)
function reviewForm(major: PostgresMajor, written: string): string {
  // 1. The tree read whole
  const fields = nodeFieldsOf(major);
  const parsed = parseNodeTree(written);
  if (fields === undefined || 'problem' in parsed) {
    return written;
  }

  // 2. The form `bfloo review` compares
  const walked = reviewFormOf(withLocations(parsed.tree, fields), fields);
  return 'problem' in walked ? written : walked.review;
}

// A value with every string in it changed by `change`: arrays and plain objects are walked, and
// anything else (a matcher such as `expect.any(Number)`, a number) is left as it is
function mapStrings(value: unknown, change: (text: string) => unknown): unknown {
  // 1. A string is changed
  if (typeof value === 'string') {
    return change(value);
  }

  // 2. An array and a plain object are rebuilt from their changed parts
  if (Array.isArray(value)) {
    return value.map((item: unknown) => mapStrings(item, change));
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)])
    );
  }

  // 3. Anything else stands
  return value;
}

/**
 * Gives an expected value as the snapshot of the test's server keeps its node trees. The value is
 * written as PostgreSQL 16 gives its stored forms (`checkStored`, `expressionsStored`,
 * `predicateStored`, `defaultStored`, `generatedStored`) with each location cut out, and each major
 * states how its trees differ in `NODE_TREE_REWRITES`, which `forMajor` picks; each tree is then
 * turned into the string `bfloo review` compares (`reviewFormOf`), which keeps every id, attribute
 * number and byte of it, so a spec that pins a tree still pins what it is.
 *
 * @param connection - How the test reaches its database, from `freshDatabase` or the stack fixtures.
 * @param expected - The expected value, its node trees as PostgreSQL 16 writes them.
 * @returns The value with each node tree in it, nested ones too, as the snapshot keeps it on the
 * server's major (a tree that is one part of a string a spec joins with ' | ' too); any other
 * string, a matcher and a number in it are left as they were.
 */
export function onServer(connection: { major: PostgresMajor }, expected: unknown): unknown {
  const rewrite = forMajor(connection, NODE_TREE_REWRITES);
  return mapStrings(expected, (text) =>
    // A string a spec builds of several parts, trees among them, joined by ' | '
    text
      .split(' | ')
      .map((part) => (TREE_LIKE.test(part) ? reviewForm(connection.major, rewrite(part)) : part))
      .join(' | ')
  );
}

// What a string the snapshot keeps starts with when it is a stored form read whole: the JSON of a
// node (`{"tag":`) or of a list of them (`[{"tag":`), which no printed definition or name does
const REVIEW_FORM = /^\[?\{"tag":/;

// A string with its stored forms read as the structures they are: the form itself, or for a string
// a spec joins by ' | ' the array of its parts, the forms parsed and the rest as written; a string
// without a form stands
function parsedForm(text: string): unknown {
  // 1. The parts of the string, and whether any is a form
  const parts = text.split(' | ');
  if (!parts.some((part) => REVIEW_FORM.test(part))) {
    return text;
  }

  // 2. Each form parsed
  const parsed: unknown[] = parts.map((part) => (REVIEW_FORM.test(part) ? JSON.parse(part) : part));
  return parsed.length === 1 ? parsed[0] : parsed;
}

/**
 * Gives a value with every stored form in it read as the structure it is, so a spec can say the
 * shape of a form that holds what a run decides (an id of an object the spec made) with matchers,
 * where a string could only be matched by a pattern copied from its text (as of 2026-12-10).
 *
 * Apply it to the value a spec got and to the value it expects (`onServer`'s too): a form that is a
 * whole string becomes its parsed structure, a string a spec joins with ' | ' becomes the array of
 * its parts with the forms parsed, and anything else stands, a matcher and a number included.
 *
 * @param value - The value, its forms the strings the snapshot keeps.
 * @returns The value with each form in it, nested ones too, parsed.
 */
export function parsedForms(value: unknown): unknown {
  return mapStrings(value, parsedForm);
}
