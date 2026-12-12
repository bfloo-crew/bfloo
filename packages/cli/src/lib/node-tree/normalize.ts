// Walking a parsed tree with a table of its nodes: each field is read as its kind says, an id or a
// column or a constant is named by the caller's keys, and what means nothing for equality is left
// out, so two trees that mean the same give the same value

import { isList, isRecord } from './guards.ts';
import type {
  Catalog,
  DatumPart,
  FieldKind,
  KeyProblem,
  KeyResult,
  NodeFields,
  NodeValue,
  Normalized,
  NormalizedRecord,
  NormalizeKeys,
  TreeNode
} from './types.ts';

// What every step of the walk answers: the normalized value, or a sentence saying why not, with
// the refusal of a key that refused on purpose
type Walk = { normalized: Normalized } | KeyProblem;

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

// The tag of a constant, whose `constisnull` tells a NULL written for an attribute of a row
const CONSTANT_TAG = 'CONST';

// The tag of a call, which a NULL written for an attribute of a row is wrapped in when the type
// has a length or precision (`varchar(5)`): a call of the cast function whose first argument is
// the input and whose others are the constants of the modifier
const CALL_TAG = 'FUNCEXPR';

// The field of a call that holds its arguments
const CALL_ARGUMENTS = 'args';

// The field of a call that holds how it was written: the value of a cast, 1 for one written
// explicitly and 2 for one PostgreSQL added (`COERCE_EXPLICIT_CAST`, `COERCE_IMPLICIT_CAST`)
const CALL_FORMAT = 'funcformat';

// The values of a call's format that make it a cast
const CAST_FORMATS: readonly string[] = ['1', '2'];

// The tags of the nodes that carry a value from one type to another and hold the input in `arg`:
// a cast between binary-compatible types, one through the types' text form, and a domain's checks
const COERCION_TAGS: ReadonlySet<string> = new Set([
  'RELABELTYPE',
  'COERCEVIAIO',
  'COERCETODOMAIN'
]);

// Whether a step of the walk failed
function failed(walk: Walk): walk is KeyProblem {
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

// What a key answered, with the field it was asked for named when it was a problem, and what it
// refused on purpose (`KeyProblem.refused`) carried out beside the sentence as the key gave it
function keyed(node: TreeNode, name: string, result: KeyResult): Walk {
  if (!('problem' in result)) {
    return result;
  }
  const { problem, ...rest } = result;
  return { ...fieldProblem(node, name, `cannot be read: ${problem}`), ...rest };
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
// it must have, or which of the two groups is missing or malformed
function readConstant(
  node: TreeNode
): { part: Omit<DatumPart, 'bytes'> } | { lacks: 'numbers' | 'flags' } {
  // 1. The three whole numbers
  const type = integerOf(node.fields.get(CONSTANT_TYPE));
  const typeModifier = integerOf(node.fields.get(CONSTANT_TYPE_MODIFIER));
  const length = integerOf(node.fields.get(CONSTANT_LENGTH));
  if (type === undefined || typeModifier === undefined || length === undefined) {
    return { lacks: 'numbers' };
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
    return { lacks: 'flags' };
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

// What a constant writes beside its bytes, or a problem saying which is missing
function constantOf(
  node: TreeNode,
  name: string
): { part: Omit<DatumPart, 'bytes'> } | { problem: string } {
  const read = readConstant(node);
  if ('part' in read) {
    return read;
  }
  return read.lacks === 'numbers'
    ? fieldProblem(
        node,
        name,
        `needs the whole numbers '${CONSTANT_TYPE}', '${CONSTANT_TYPE_MODIFIER}' and '${CONSTANT_LENGTH}' in its node`
      )
    : fieldProblem(
        node,
        name,
        `needs the flags '${CONSTANT_BY_VALUE}' and '${CONSTANT_IS_NULL}' in its node, each true or false`
      );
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

// The id of the type a node holds as its result, from the field its table names; undefined when
// the table names none or the field holds no whole number
function resultTypeOf(node: TreeNode, walker: Walker): number | undefined {
  const field = walker.fields.get(node.tag)?.resultType;
  return field === undefined ? undefined : integerOf(node.fields.get(field));
}

// The id of the type of a row, from the field its table names (`row_typeid`)
function rowTypeOf(node: TreeNode, name: string, walker: Walker): number | { problem: string } {
  // 1. The table must say where the row's type is
  const field = walker.fields.get(node.tag)?.resultType;
  if (field === undefined) {
    return fieldProblem(node, name, 'holds no type of its result');
  }

  // 2. That field must hold the type's id
  return (
    integerOf(node.fields.get(field)) ??
    fieldProblem(node, name, `needs a whole number in its '${field}', and has none`)
  );
}

// The value a node carries from one type to another without changing it, which a cast of a NULL
// is made of; undefined for any other node
function coercedInput(node: TreeNode): NodeValue | undefined {
  // 1. A relabel, a conversion through the text form and a domain's checks hold it in `arg`
  if (COERCION_TAGS.has(node.tag)) {
    return node.fields.get(ARGUMENT);
  }

  // 2. A call is a cast only when written as one, and then its first argument is the input and
  // any others are the constants of the modifier
  const format = node.fields.get(CALL_FORMAT);
  const args = node.fields.get(CALL_ARGUMENTS);
  if (
    node.tag !== CALL_TAG ||
    format?.kind !== 'token' ||
    !CAST_FORMATS.includes(format.text) ||
    args?.kind !== 'list'
  ) {
    return undefined;
  }
  const [input, ...modifiers] = args.items;
  return modifiers.every((one) => one.kind === 'node' && one.tag === CONSTANT_TAG)
    ? input
    : undefined;
}

// Whether a value is a NULL written for an attribute: a NULL constant, or a chain of coercions of
// nothing else ending in one. Anything else at the place stays a value
function isWrittenNull(value: NodeValue): boolean {
  // 1. Only a node holds one
  if (value.kind !== 'node') {
    return false;
  }

  // 2. The end of the chain is a NULL constant
  if (value.tag === CONSTANT_TAG) {
    const read = readConstant(value);
    return 'part' in read && read.part.isNull;
  }

  // 3. A coercion is one whose input is
  const input = coercedInput(value);
  return input !== undefined && isWrittenNull(input);
}

// The id of the type of a NULL written for an attribute, the result type of the outermost node
// that holds it; undefined for a value that is not one
function writtenNullType(value: NodeValue, walker: Walker): number | undefined {
  return value.kind === 'node' && isWrittenNull(value) ? resultTypeOf(value, walker) : undefined;
}

// A NULL of the attribute type given: `{ nullOf }` the key's name of the type, the one record a
// row's place that holds NULL is, written or missing
function nullOfType(node: TreeNode, name: string, type: number, walker: Walker): Walk {
  const named = keyed(node, name, walker.keys.id('type', type));
  return failed(named) ? named : { normalized: { nullOf: named.normalized } };
}

// The arguments of a typed row, read with the row's own type: the places the key says are dropped
// attributes left out, a NULL written for a live place and a live place the row lacks both made
// `{ nullOf }` the attribute's type, and every other argument walked
function normalizeRowArguments(
  node: TreeNode,
  name: string,
  value: NodeValue,
  walker: Walker
): Walk {
  // 1. A list, or NULL for none
  const items = value.kind === 'null' ? [] : value.kind === 'list' ? value.items : undefined;
  if (items === undefined) {
    return fieldProblem(
      node,
      name,
      `holds ${describe(value)} where a list of arguments was expected`
    );
  }

  // 2. What the key says of the row's type
  const type = rowTypeOf(node, name, walker);
  if (typeof type !== 'number') {
    return type;
  }
  const answer = walker.keys.rowArguments(type, items.length);
  if ('problem' in answer) {
    return fieldProblem(node, name, `cannot be read: ${answer.problem}`);
  }

  // 3. Where every place is kept, the list is walked as written
  if ('all' in answer) {
    return normalizeChild(value, walker);
  }

  // 4. The key is the caller's: places for another number of arguments would shift every one
  if (answer.keep.length !== items.length) {
    return fieldProblem(
      node,
      name,
      `cannot be read: the key kept ${answer.keep.length} places for ${items.length} arguments`
    );
  }

  // 5. Each place that stays, in order
  const normalized: Normalized[] = [];
  for (const [at, item] of items.entries()) {
    // A dropped attribute's place is left out, whatever it holds
    if (answer.keep[at] !== true) {
      continue;
    }

    // A NULL written for the place is the record a missing place is, of the type it was written in
    const nullType = writtenNullType(item, walker);
    const walked =
      nullType === undefined
        ? normalizeChild(item, walker)
        : nullOfType(node, name, nullType, walker);
    if (failed(walked)) {
      return walked;
    }
    normalized.push(walked.normalized);
  }

  // 6. The live attributes past the row's last argument, which PostgreSQL runs as NULL
  for (const attributeType of answer.live.slice(normalized.length)) {
    const filled = nullOfType(node, name, attributeType, walker);
    if (failed(filled)) {
      return filled;
    }
    normalized.push(filled.normalized);
  }
  return { normalized };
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

  // 3. The arguments of a row
  if (kind === 'row-arguments') {
    return normalizeRowArguments(node, name, value, walker);
  }

  // 4. The kinds that are one whole number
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
 * **A row's arguments** (`row-arguments`) are read with the row's type: `keys.rowArguments` says
 * which places to keep and the type of each live attribute. Where it keeps some, each argument of
 * a place that stays is walked, except a NULL written for it (a NULL constant, or one in a chain of
 * casts, which a length or a domain adds), and that is `{ nullOf }` the type it was written in, as
 * `keys.id` names it. The live places the row lacks are that same record of the attribute's type,
 * so a row stored before an attribute was added reads as the row that writes its NULL. Where the
 * key keeps all, the list is walked as written.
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
 * | A row's arguments that are no list                           |
 * | A row whose type field holds no whole number                 |
 * | A key answered with a problem                                |
 * | A row's key that kept places for another number of arguments |
 *
 * @param tree - The tree `parseNodeTree` read.
 * @param fields - The table of the server's major (`nodeFieldsOf`).
 * @param keys - What an id, a column, a constant, an attribute number and the places of a row's
 * arguments mean outside this database.
 * @returns The normalized tree, or the first problem the walk met.
 */
export function normalizeTree(
  tree: NodeValue,
  fields: NodeFields,
  keys: NormalizeKeys
): { normalized: Normalized } | KeyProblem {
  return normalizeChild(tree, { fields, keys });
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
function sameObject(a: NormalizedRecord, b: Normalized): boolean {
  if (!isRecord(b)) return false;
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
