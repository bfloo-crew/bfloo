// Walking a parsed tree with a table of its nodes: each field is read as its kind says, an id or a
// column or a constant is named by the caller's keys, and what means nothing for equality is left
// out, so two trees that mean the same give the same value

import type {
  Catalog,
  DatumPart,
  FieldKind,
  KeyResult,
  NodeFields,
  NodeValue,
  Normalized,
  NormalizeKeys,
  TreeNode
} from './types.ts';

// What every step of the walk answers: the normalized value, or a sentence saying why not
type Walk = { normalized: Normalized } | { problem: string };

// What the walk carries to every node: the table and the keys it was given
interface Walker {
  fields: NodeFields;
  keys: NormalizeKeys;
}

// A whole number as a node writes it
const INTEGER = /^-?\d+$/;

// The field of a constant that holds its type's id. This and the four after it are what the kind
// `datum` reads its bytes with: a constant writes its type, its modifier, its length and whether it
// is passed by value or NULL beside its bytes
const CONSTANT_TYPE = 'consttype';

// The constant's type modifier
const CONSTANT_TYPE_MODIFIER = 'consttypmod';

// The constant's type's length
const CONSTANT_LENGTH = 'constlen';

// Whether the constant's type is passed by value
const CONSTANT_BY_VALUE = 'constbyval';

// Whether the constant is NULL
const CONSTANT_IS_NULL = 'constisnull';

// The field that holds a node's argument, whose type a `field-number` is an attribute of
const ARGUMENT = 'arg';

// Whether a step of the walk failed
function failed(walk: Walk): walk is { problem: string } {
  return 'problem' in walk;
}

// What a value is, in the words of a problem
function describe(value: NodeValue): string {
  switch (value.kind) {
    case 'node':
      return `the node '${value.tag}'`;
    case 'list':
      return 'a list';
    case 'numbers':
      return 'a list of numbers';
    case 'null':
      return 'NULL';
    case 'datum':
      return 'a datum';
    case 'token':
      return value.quoted ? `the string '${value.text}'` : `'${value.text}'`;
  }
}

// A problem about one field of one node
function fieldProblem(node: TreeNode, name: string, sentence: string): { problem: string } {
  return { problem: `the field '${name}' of the node '${node.tag}' ${sentence}` };
}

// The whole number a value is, or undefined when it is not one
function integerOf(value: NodeValue | undefined): number | undefined {
  if (value?.kind !== 'token' || value.quoted || !INTEGER.test(value.text)) {
    return undefined;
  }
  return Number(value.text);
}

// What a key answered, with the field it was asked for named when it was a problem
function keyed(node: TreeNode, name: string, result: KeyResult): Walk {
  return 'problem' in result
    ? fieldProblem(node, name, `cannot be read: ${result.problem}`)
    : result;
}

// The ids of a list of numbers of the kind `oid`, or of NULL, which is an empty one
function idsOf(value: NodeValue): readonly number[] | undefined {
  if (value.kind === 'null') {
    return [];
  }
  return value.kind === 'numbers' && value.type === 'oid' ? value.values : undefined;
}

// The items of a list, each walked as a child, or the first problem
function normalizeItems(items: readonly NodeValue[], walker: Walker): Walk {
  const normalized: Normalized[] = [];
  for (const item of items) {
    const walk = normalizeChild(item, walker);
    if (failed(walk)) {
      return walk;
    }
    normalized.push(walk.normalized);
  }
  return { normalized };
}

// A word, a string, a list of numbers or NULL as it is compared: as written
function normalizeLeaf(value: NodeValue): Walk | undefined {
  switch (value.kind) {
    case 'token':
      return { normalized: value.quoted ? { quoted: value.text } : value.text };
    case 'null':
      return { normalized: null };
    case 'numbers':
      return { normalized: { type: value.type, values: value.values } };
    default:
      return undefined;
  }
}

// A value compared as written: a word, a string, a list of numbers or NULL. A node or a list is no
// plain value, and a table that says a field is plain is refused a tree that holds one
function normalizePlain(node: TreeNode, name: string, value: NodeValue): Walk {
  return (
    normalizeLeaf(value) ??
    fieldProblem(node, name, `holds ${describe(value)} where a plain value was expected`)
  );
}

// A value that holds a node, a list or NULL, read by the table of each node in it
function normalizeChild(value: NodeValue, walker: Walker): Walk {
  switch (value.kind) {
    case 'node':
      return normalizeNode(value, walker);
    case 'list':
      return normalizeItems(value.items, walker);
    case 'datum':
      return { problem: 'a datum is held outside the field of a constant' };
    default:
      return normalizeLeaf(value) ?? { problem: 'a value of no form' };
  }
}

// What a constant writes beside its bytes: its type, modifier, length and flags, each as the form
// it must have, or a problem saying which is missing
function constantOf(
  node: TreeNode,
  name: string
): { part: Omit<DatumPart, 'bytes'> } | { problem: string } {
  // 1. The three whole numbers
  const type = integerOf(node.fields.get(CONSTANT_TYPE));
  const typeModifier = integerOf(node.fields.get(CONSTANT_TYPE_MODIFIER));
  const length = integerOf(node.fields.get(CONSTANT_LENGTH));
  if (type === undefined || typeModifier === undefined || length === undefined) {
    return fieldProblem(
      node,
      name,
      `needs the whole numbers '${CONSTANT_TYPE}', '${CONSTANT_TYPE_MODIFIER}' and '${CONSTANT_LENGTH}' in its node`
    );
  }

  // 2. The two flags, each true or false
  const byValue = node.fields.get(CONSTANT_BY_VALUE);
  const isNull = node.fields.get(CONSTANT_IS_NULL);
  if (
    byValue?.kind !== 'token' ||
    isNull?.kind !== 'token' ||
    !['true', 'false'].includes(byValue.text) ||
    !['true', 'false'].includes(isNull.text)
  ) {
    return fieldProblem(
      node,
      name,
      `needs the flags '${CONSTANT_BY_VALUE}' and '${CONSTANT_IS_NULL}' in its node, each true or false`
    );
  }
  return {
    part: {
      type,
      typeModifier,
      length,
      byValue: byValue.text === 'true',
      isNull: isNull.text === 'true'
    }
  };
}

// A constant's bytes, read with the type, length and flags the constant writes beside them
function normalizeDatum(node: TreeNode, name: string, value: NodeValue, walker: Walker): Walk {
  // 1. What the constant writes beside its bytes
  const constant = constantOf(node, name);
  if ('problem' in constant) {
    return constant;
  }

  // 2. NULL has no bytes, and anything else has them
  if (constant.part.isNull && value.kind !== 'null') {
    return fieldProblem(node, name, `holds ${describe(value)} in a constant that is NULL`);
  }
  if (!constant.part.isNull && value.kind !== 'datum') {
    return fieldProblem(node, name, `holds ${describe(value)} in a constant that is not NULL`);
  }

  // 3. The key reads them
  const bytes = value.kind === 'datum' ? value.bytes : [];
  return keyed(node, name, walker.keys.datum({ ...constant.part, bytes }));
}

// The id of the type an argument's node says its result has: the composite type a `field-number`
// is an attribute of
function argumentType(node: TreeNode, name: string, walker: Walker): number | { problem: string } {
  // 1. The argument must be a node whose table says where its result type is
  const argument = node.fields.get(ARGUMENT);
  if (argument?.kind !== 'node') {
    return fieldProblem(node, name, `needs a node in its '${ARGUMENT}', and has none`);
  }
  const resultType = walker.fields.get(argument.tag)?.resultType;
  if (resultType === undefined) {
    return fieldProblem(
      node,
      name,
      `is an attribute of the type of the node '${argument.tag}', which holds no type of its result`
    );
  }

  // 2. That field must hold the type's id
  const type = integerOf(argument.fields.get(resultType));
  return (
    type ??
    fieldProblem(
      node,
      name,
      `cannot be read: '${argument.tag}' has no whole number in '${resultType}'`
    )
  );
}

// The ids of a list, each named by the key, or the first problem
function normalizeIds(
  node: TreeNode,
  name: string,
  oids: readonly number[],
  walker: Walker,
  kind: { ids: Catalog }
): Walk {
  const normalized: Normalized[] = [];
  for (const oid of oids) {
    const walk = keyed(node, name, walker.keys.id(kind.ids, oid));
    if (failed(walk)) {
      return walk;
    }
    normalized.push(walk.normalized);
  }
  return { normalized };
}

// A field that is one whole number, named by the key its kind says
function normalizeNumber(
  node: TreeNode,
  name: string,
  kind: 'column' | 'field-number' | { id: Catalog },
  value: NodeValue,
  walker: Walker
): Walk {
  // 1. The number
  const number = integerOf(value);
  if (number === undefined) {
    return fieldProblem(node, name, `holds ${describe(value)} where a whole number was expected`);
  }

  // 2. A column, or an id
  if (kind === 'column') {
    return keyed(node, name, walker.keys.column(number));
  }
  if (kind !== 'field-number') {
    return keyed(node, name, walker.keys.id(kind.id, number));
  }

  // 3. An attribute of the type of the argument
  const type = argumentType(node, name, walker);
  return typeof type === 'number' ? keyed(node, name, walker.keys.fieldNumber(type, number)) : type;
}

// A field read as its kind says
function normalizeField(
  node: TreeNode,
  name: string,
  kind: Exclude<FieldKind, 'ignored'>,
  value: NodeValue,
  walker: Walker
): Walk {
  // 1. The kinds that need no more than the value
  if (kind === 'plain') {
    return normalizePlain(node, name, value);
  }
  if (kind === 'child') {
    return normalizeChild(value, walker);
  }
  if (kind === 'datum') {
    return normalizeDatum(node, name, value, walker);
  }

  // 2. A list of ids
  if (typeof kind === 'object' && 'ids' in kind) {
    const oids = idsOf(value);
    if (oids === undefined) {
      return fieldProblem(node, name, `holds ${describe(value)} where a list of ids was expected`);
    }
    return normalizeIds(node, name, oids, walker, kind);
  }

  // 3. The kinds that are one whole number
  return normalizeNumber(node, name, kind, value, walker);
}

// The first field of a node the table does not know, as a problem
function unknownField(node: TreeNode, walker: Walker): { problem: string } | undefined {
  const spec = walker.fields.get(node.tag);
  if (spec === undefined) {
    return { problem: `the node '${node.tag}' is not known` };
  }
  for (const name of node.fields.keys()) {
    if (!spec.fields.has(name)) {
      return { problem: `the node '${node.tag}' has a field '${name}' that is not known` };
    }
  }
  return undefined;
}

// A node read by its table: every field the table lists must be there and the node may hold none
// else, and each is read as its kind says, in the table's order
function normalizeNode(node: TreeNode, walker: Walker): Walk {
  // 1. The table must know the node, and every field the tree has
  const unknown = unknownField(node, walker);
  if (unknown !== undefined) {
    return unknown;
  }

  // 2. Each field the table lists, in its order: it must be there, and an ignored one is left out
  const normalized: Record<string, Normalized> = {};
  for (const [name, kind] of walker.fields.get(node.tag)?.fields ?? []) {
    const value = node.fields.get(name);
    if (value === undefined) {
      return { problem: `the node '${node.tag}' lacks its field '${name}'` };
    }
    if (kind === 'ignored') {
      continue;
    }
    const walk = normalizeField(node, name, kind, value, walker);
    if (failed(walk)) {
      return walk;
    }
    normalized[name] = walk.normalized;
  }
  return { normalized: { tag: node.tag, fields: normalized } };
}

/**
 * Walks a parsed tree by a table of its nodes, and gives the plain value two databases can
 * compare.
 *
 * Each field is read as its kind says (`FieldKind`): an id, a column, a constant's bytes or an
 * attribute number is named by the matching key, a `plain` field is kept as written, a `child` is
 * walked, and an `ignored` one is left out. A node is `{ tag, fields }`, its fields in the table's
 * order, a list is an array, a word is its text, a string is `{ quoted }`, a list of numbers is
 * `{ type, values }` and NULL is `null`. Two trees that differ only in an ignored field give equal
 * values.
 *
 * The result is comparable only with a tree normalized by the same major's table: the tables'
 * fields differ between majors, and a node's fields are written in its table's order.
 *
 * **Problems** (never thrown), each naming the node and the field:
 *
 * | When                                                         |
 * | ------------------------------------------------------------ |
 * | A node's tag is not in the table                             |
 * | A node has a field the table does not list                   |
 * | A node lacks a field the table lists, an ignored one too     |
 * | A field holds another form than its kind reads               |
 * | A `field-number` whose argument's node holds no result type  |
 * | A key answered with a problem                                |
 *
 * @param tree - The tree `parseNodeTree` read.
 * @param fields - The table of the server's major (`nodeFieldsOf`).
 * @param keys - What an id, a column, a constant and an attribute number mean outside this
 * database.
 * @returns The normalized tree, or the first problem the walk met.
 */
export function normalizeTree(
  tree: NodeValue,
  fields: NodeFields,
  keys: NormalizeKeys
): { normalized: Normalized } | { problem: string } {
  return normalizeChild(tree, { fields, keys });
}

// Whether a normalized value is a list
function isList(value: Normalized): value is readonly Normalized[] {
  return Array.isArray(value);
}

// Whether two lists have the same items in the same order
function sameList(a: readonly Normalized[], b: Normalized): boolean {
  return (
    isList(b) &&
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index];
      return other !== undefined && sameNormalized(item, other);
    })
  );
}

// Whether two objects have the same keys, each with the same value
function sameObject(a: { readonly [key: string]: Normalized }, b: Normalized): boolean {
  if (typeof b !== 'object' || b === null || isList(b)) {
    return false;
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const mine = a[key];
      const theirs = b[key];
      return mine !== undefined && theirs !== undefined && sameNormalized(mine, theirs);
    })
  );
}

/**
 * Whether two normalized values are equal: the same strings, numbers, booleans and nulls, in the
 * same lists and the same objects, an object's keys in any order.
 *
 * @param a - One value.
 * @param b - The other.
 * @returns `true` when they are the same value all the way down.
 */
export function sameNormalized(a: Normalized, b: Normalized): boolean {
  // 1. A list is the same as a list of the same items in the same order
  if (isList(a)) {
    return sameList(a, b);
  }

  // 2. An object is the same as an object with the same keys, each with the same value
  if (typeof a === 'object' && a !== null) {
    return sameObject(a, b);
  }

  // 3. Anything else is a string, a number, a boolean or null, the same when it is equal
  return a === b;
}
