// Test only: the types, the names of ids and the writers of bytes the specs of `decodeDatum` build
// their constants with (`datums.unit.spec.ts`), each constant written as a server of either byte
// order writes it

import type { DatumPart } from '../lib/node-tree/types.ts';
import type { DatumSource } from './datums.ts';
import type {
  ByteOrder,
  CompositeAttribute,
  Identity,
  IdentityCatalog,
  IdentityResult,
  TypeFacts
} from './types.ts';

/** The two byte orders a server writes in; a spec runs once for each. */
export const WRITTEN_ORDERS = ['little', 'big'] as const;

/** The byte order of a server that writes constants, never `unknown`. */
export type WrittenOrder = (typeof WRITTEN_ORDERS)[number];

/** What a server of each byte order writes for the headers a spec checks or refuses. */
export const WRITTEN: Record<
  WrittenOrder,
  { header24: number[]; short3: number; compressed: number[]; external: number[] }
> = {
  little: {
    header24: [96, 0, 0, 0],
    short3: 7,
    compressed: [2, 0, 0, 0, 1, 2],
    external: [1, 18, 0, 0]
  },
  big: {
    header24: [0, 0, 0, 24],
    short3: 131,
    compressed: [0x40, 0, 0, 6, 1, 2],
    external: [0x80, 18, 0, 0]
  }
};

/** The ids of the types the specs' constants are of. The registered types keep PostgreSQL's own. */
export const TYPE = {
  bool: 16,
  int8: 20,
  int4: 23,
  text: 25,
  oid: 26,
  xid: 28,
  oidvector: 30,
  float8: 701,
  aclitem: 1033,
  aclitemArray: 1034,
  int4Array: 1007,
  textArray: 1009,
  int8Array: 1016,
  oidArray: 1028,
  cstring: 2275,
  record: 2249,
  regclass: 2205,
  int4range: 3904,
  int8range: 3926,
  int4multirange: 4451,
  int8multirange: 4536,
  mood: 9001,
  pair: 9100,
  wrapper: 9101,
  outer: 9102,
  positive: 9200,
  oidDomain: 9201,
  textrange: 9300,
  textmultirange: 9301,
  missing: 9999
} as const;

/** The ids of the enum labels of {@link TYPE}.mood. */
export const MOOD = { sad: 9101, ok: 9102 } as const;

/** The id of the relation `pg_class`, which a `regclass` constant of 1259 names. */
export const PG_CLASS = 1259;

// The facts of a type with the fields a spec doesn't care about at their plain values: a type of
// variable length that is no array, no range and no composite
function facts(rest: Partial<TypeFacts>): TypeFacts {
  return {
    kind: 'base',
    length: -1,
    byValue: false,
    alignment: 4,
    element: null,
    baseType: null,
    subtype: null,
    rangeType: null,
    attributes: null,
    ...rest
  };
}

// One attribute of the composite type `pair`
function attribute(
  number: number,
  name: string,
  type: number,
  rest: Partial<CompositeAttribute> = {}
): CompositeAttribute {
  return { number, name, type, dropped: false, length: 4, alignment: 4, ...rest };
}

/**
 * The attributes of the composite type `pair`: `a` an integer, `b` a text, `c` an integer that
 * was dropped, and `d` an integer. The dropped one keeps its number, its type's id (0) and its
 * length and alignment, as `pg_attribute` keeps them.
 */
export const PAIR_ATTRIBUTES: readonly CompositeAttribute[] = [
  attribute(1, 'a', TYPE.int4),
  attribute(2, 'b', TYPE.text, { length: -1 }),
  attribute(3, '........pg.dropped.3........', 0, { dropped: true }),
  attribute(4, 'd', TYPE.int4)
];

/**
 * The attributes of the composite type `wrapper`: `items` an array of integers, `span` a range of
 * integers, `label` a text and `words` a range of texts, each of variable length, which a tuple
 * packs with a one-byte header.
 */
export const WRAPPER_ATTRIBUTES: readonly CompositeAttribute[] = [
  attribute(1, 'items', TYPE.int4Array, { length: -1 }),
  attribute(2, 'span', TYPE.int4range, { length: -1 }),
  attribute(3, 'label', TYPE.text, { length: -1 }),
  attribute(4, 'words', TYPE.textrange, { length: -1 })
];

/**
 * The attributes of the composite type `outer`: `inner` a `wrapper`, `items` an array of integers
 * and `label` a text.
 */
export const OUTER_ATTRIBUTES: readonly CompositeAttribute[] = [
  attribute(1, 'inner', TYPE.wrapper, { length: -1, alignment: 8 }),
  attribute(2, 'items', TYPE.int4Array, { length: -1 }),
  attribute(3, 'label', TYPE.text, { length: -1 })
];

/** What each type of {@link TYPE} is, by its id. */
export const TYPES: ReadonlyMap<number, TypeFacts> = new Map([
  [TYPE.bool, facts({ length: 1, byValue: true, alignment: 1 })],
  [TYPE.int8, facts({ length: 8, byValue: true, alignment: 8 })],
  [TYPE.int4, facts({ length: 4, byValue: true })],
  [TYPE.oid, facts({ length: 4, byValue: true })],
  [TYPE.xid, facts({ length: 4, byValue: true })],
  [TYPE.oidvector, facts({})],
  [TYPE.oidArray, facts({ element: TYPE.oid })],
  [TYPE.oidDomain, facts({ kind: 'domain', length: 4, byValue: true, baseType: TYPE.oid })],
  [TYPE.wrapper, facts({ kind: 'composite', alignment: 8, attributes: WRAPPER_ATTRIBUTES })],
  [TYPE.outer, facts({ kind: 'composite', alignment: 8, attributes: OUTER_ATTRIBUTES })],
  [TYPE.textrange, facts({ kind: 'range', subtype: TYPE.text })],
  [TYPE.textmultirange, facts({ kind: 'multirange', rangeType: TYPE.textrange })],
  [TYPE.text, facts({})],
  [TYPE.float8, facts({ length: 8, byValue: true, alignment: 8 })],
  [TYPE.aclitem, facts({ length: 12 })],
  [TYPE.aclitemArray, facts({ element: TYPE.aclitem })],
  [TYPE.cstring, facts({ length: -2, alignment: 1 })],
  [TYPE.record, facts({ kind: 'pseudo' })],
  [TYPE.regclass, facts({ length: 4, byValue: true })],
  [TYPE.int4Array, facts({ element: TYPE.int4 })],
  [TYPE.textArray, facts({ element: TYPE.text })],
  [TYPE.int8Array, facts({ element: TYPE.int8 })],
  [TYPE.int4range, facts({ kind: 'range', subtype: TYPE.int4 })],
  [TYPE.int8range, facts({ kind: 'range', subtype: TYPE.int8, alignment: 8 })],
  [TYPE.int4multirange, facts({ kind: 'multirange', rangeType: TYPE.int4range })],
  [TYPE.int8multirange, facts({ kind: 'multirange', rangeType: TYPE.int8range, alignment: 8 })],
  [TYPE.mood, facts({ kind: 'enum', length: 4, byValue: true })],
  [TYPE.pair, facts({ kind: 'composite', attributes: PAIR_ATTRIBUTES })],
  [TYPE.positive, facts({ kind: 'domain', length: 4, byValue: true, baseType: TYPE.int4 })]
]);

// The identity of a type of PostgreSQL's own, by its name
function builtIn(name: string): Identity {
  return {
    kind: 'type',
    owner: { schema: 'pg_catalog' },
    name,
    typeKind: 'base',
    base: null
  };
}

// The identity of a type of the schema `public`, by its name; its kind is not what the specs that
// read these constants look at, so every type here is a base type
function ofPublic(name: string): Identity {
  return {
    kind: 'type',
    owner: { schema: 'public' },
    name,
    typeKind: 'base',
    base: null
  };
}

/** The identity of the relation `pg_class`. */
export const PG_CLASS_IDENTITY: Identity = {
  kind: 'relation',
  owner: { schema: 'pg_catalog' },
  name: 'pg_class',
  arguments: null,
  accessMethod: null
};

// What each type, enum label and relation the specs name is, by its catalog and id
const NAMES = new Map<string, IdentityResult>([
  [`type:${TYPE.bool}`, { identity: builtIn('bool') }],
  [`type:${TYPE.int8}`, { identity: builtIn('int8') }],
  [`type:${TYPE.int4}`, { identity: builtIn('int4') }],
  [`type:${TYPE.text}`, { identity: builtIn('text') }],
  [`type:${TYPE.float8}`, { identity: builtIn('float8') }],
  [`type:${TYPE.aclitem}`, { identity: builtIn('aclitem') }],
  [`type:${TYPE.aclitemArray}`, { identity: { kind: 'array', of: builtIn('aclitem') } }],
  [`type:${TYPE.cstring}`, { identity: builtIn('cstring') }],
  [`type:${TYPE.record}`, { identity: builtIn('record') }],
  [`type:${TYPE.regclass}`, { identity: builtIn('regclass') }],
  [`type:${TYPE.int4Array}`, { identity: { kind: 'array', of: builtIn('int4') } }],
  [`type:${TYPE.textArray}`, { identity: { kind: 'array', of: builtIn('text') } }],
  [`type:${TYPE.int8Array}`, { identity: { kind: 'array', of: builtIn('int8') } }],
  [`type:${TYPE.int4range}`, { identity: builtIn('int4range') }],
  [`type:${TYPE.int8range}`, { identity: builtIn('int8range') }],
  [`type:${TYPE.int4multirange}`, { identity: { kind: 'multirange', of: builtIn('int4range') } }],
  [`type:${TYPE.int8multirange}`, { identity: { kind: 'multirange', of: builtIn('int8range') } }],
  [`type:${TYPE.oid}`, { identity: builtIn('oid') }],
  [`type:${TYPE.xid}`, { identity: builtIn('xid') }],
  [`type:${TYPE.oidvector}`, { identity: builtIn('oidvector') }],
  [`type:${TYPE.oidArray}`, { identity: { kind: 'array', of: builtIn('oid') } }],
  [`type:${TYPE.mood}`, { identity: ofPublic('mood') }],
  [`type:${TYPE.pair}`, { identity: ofPublic('pair') }],
  [`type:${TYPE.wrapper}`, { identity: ofPublic('wrapper') }],
  [`type:${TYPE.outer}`, { identity: ofPublic('outer') }],
  [`type:${TYPE.positive}`, { identity: ofPublic('positive') }],
  [`type:${TYPE.oidDomain}`, { identity: ofPublic('oid_domain') }],
  [`type:${TYPE.textrange}`, { identity: ofPublic('textrange') }],
  [`type:${TYPE.textmultirange}`, { identity: { kind: 'multirange', of: ofPublic('textrange') } }],
  [
    `enum-label:${MOOD.sad}`,
    { identity: { kind: 'enum-label', type: ofPublic('mood'), label: 'sad' } }
  ],
  [
    `enum-label:${MOOD.ok}`,
    { identity: { kind: 'enum-label', type: ofPublic('mood'), label: 'ok' } }
  ],
  [`relation:${PG_CLASS}`, { identity: PG_CLASS_IDENTITY }]
]);

/**
 * Makes what a constant is read with, for a server of a byte order.
 *
 * @param byteOrder - The byte order the server writes in.
 * @param more - Names to add or to replace, each as `[catalog, id, answer]`, for the spec that
 * needs an id unnamed or named a problem.
 * @returns The source: the types of {@link TYPES} and the names of the ids the specs use.
 */
export function datumSourceOf(
  byteOrder: ByteOrder,
  more: [IdentityCatalog, number, IdentityResult][] = []
): DatumSource {
  const names = new Map(NAMES);
  for (const [catalog, id, answer] of more) {
    names.set(`${catalog}:${id}`, answer);
  }
  return {
    byteOrder,
    type: (type) => TYPES.get(type),
    identity: (catalog, id) => names.get(`${catalog}:${id}`)
  };
}

/**
 * Makes the identity a constant of a type reads as, as {@link datumSourceOf} names it.
 *
 * @param type - The type's id, one of {@link TYPE}.
 * @returns The identity.
 * @throws {Error} When the spec names a type that has none.
 */
export function identityOfType(type: number): Identity {
  const named = NAMES.get(`type:${type}`);
  if (named === undefined || 'problem' in named) {
    throw new Error(`the type ${type} has no identity in the fixtures`);
  }
  return named.identity;
}

/**
 * Writes an unsigned number as a server of a byte order writes it in memory.
 *
 * @param value - The number.
 * @param size - How many bytes it is written in.
 * @param order - The server's byte order.
 * @returns The bytes: the least significant first on a little-endian server, last on a big one.
 */
export function unsigned(value: number, size: number, order: WrittenOrder): number[] {
  const little = Array.from({ length: size }, (_, place) => Math.floor(value / 256 ** place) % 256);
  return order === 'little' ? little : little.toReversed();
}

/**
 * Writes the four-byte header of a value of variable length, which holds its size (the header
 * included) shifted left by two on a little-endian server and as it is on a big-endian one.
 *
 * @param size - The size of the value, its header included.
 * @param order - The server's byte order.
 * @returns The four bytes.
 */
export function longHeader(size: number, order: WrittenOrder): number[] {
  return order === 'little' ? unsigned(size * 4, 4, 'little') : unsigned(size, 4, 'big');
}

/**
 * Writes the one-byte header of a short value of variable length: the size shifted left by one
 * with the low bit set on a little-endian server, the size with the high bit set on a big one.
 *
 * @param size - The size of the value, its header included.
 * @param order - The server's byte order.
 * @returns The byte.
 */
export function shortHeader(size: number, order: WrittenOrder): number {
  return order === 'little' ? size * 2 + 1 : size + 0x80;
}

/**
 * Writes a value of variable length as a tuple holds it when it is small: the same bytes after the
 * header, with a one-byte header in place of the four-byte one (`heap_fill_tuple`).
 *
 * @param bytes - The value with its four-byte header, as `arrayOf`, `recordOf`, `rangeOf` and
 * `multirangeOf` write it.
 * @param order - The server's byte order.
 * @returns The value with a one-byte header and the same bytes after it.
 */
export function shortImageOf(bytes: readonly number[], order: WrittenOrder): number[] {
  return [shortHeader(bytes.length - 3, order), ...bytes.slice(4)];
}

/**
 * Writes a `text` value.
 *
 * @param text - Its characters, all ASCII.
 * @param order - The server's byte order.
 * @param short - Whether it carries a one-byte header, as a value in a tuple may, or a four-byte one.
 * @returns The bytes of the value, its header first.
 */
export function textOf(text: string, order: WrittenOrder, short: boolean): number[] {
  const characters = [...text].map((character) => character.charCodeAt(0));
  return short
    ? [shortHeader(1 + characters.length, order), ...characters]
    : [...longHeader(4 + characters.length, order), ...characters];
}

/**
 * Writes the datum of a value passed by value, which sits in a machine word of eight bytes.
 *
 * @param value - The value's bytes, the least significant first.
 * @param order - The server's byte order: a big-endian one writes the word's last bytes.
 * @returns The eight bytes.
 */
export function wordOf(value: readonly number[], order: WrittenOrder): number[] {
  const padding = Array.from<number>({ length: 8 - value.length }).fill(0);
  return order === 'little' ? [...value, ...padding] : [...padding, ...value.toReversed()];
}

// The bytes `bytes` followed by zeros up to the next multiple of `alignment` of their length
function padded(bytes: readonly number[], alignment: number): number[] {
  const size = Math.ceil(bytes.length / alignment) * alignment;
  return [...bytes, ...Array.from<number>({ length: size - bytes.length }).fill(0)];
}

/** What an array is written from. */
export interface ArrayParts {
  /** The element type's id. */
  element: number;
  /** The size and the lower bound of each dimension, none for an empty array. */
  dimensions: [size: number, lower: number][];
  /** Each element's bytes, `null` for a NULL, in the order an array holds them. */
  elements: (number[] | null)[];
  /** The element type's alignment: 1, 2, 4 or 8. */
  alignment: number;
}

/**
 * Writes the datum of an array, with the null bitmap when an element is NULL, and the elements
 * each moved up to the element type's alignment.
 *
 * @param parts - What the array holds.
 * @param order - The server's byte order.
 * @returns The bytes.
 */
export function arrayOf(parts: ArrayParts, order: WrittenOrder): number[] {
  // 1. The fixed header, the dimensions and their lower bounds, and the null bitmap if any
  const count = parts.elements.length;
  const hasNull = parts.elements.some((element) => element === null);
  const fixed = [
    ...unsigned(parts.dimensions.length, 4, order),
    ...unsigned(0, 4, order),
    ...unsigned(parts.element, 4, order),
    ...parts.dimensions.flatMap(([size]) => unsigned(size, 4, order)),
    ...parts.dimensions.flatMap(([, lower]) =>
      unsigned(lower >= 0 ? lower : 2 ** 32 + lower, 4, order)
    )
  ];
  const bitmap = Array.from<number>({ length: hasNull ? Math.ceil(count / 8) : 0 }).fill(0);
  parts.elements.forEach((element, index) => {
    if (hasNull && element !== null) {
      bitmap[index >> 3] = (bitmap[index >> 3] ?? 0) | (1 << (index & 7));
    }
  });

  // 2. Where the data starts: after the header on an array with no NULL (its data offset 0), else
  // as the data offset says, both rounded up to eight bytes
  const head = padded([0, 0, 0, 0, ...fixed, ...bitmap], 8);
  const dataOffset = hasNull ? head.length : 0;
  const body: number[] = [...head];
  body.splice(8, 4, ...unsigned(dataOffset, 4, order));

  // 3. The elements, each moved up to the alignment, a NULL holding no bytes
  for (const element of parts.elements) {
    if (element !== null) {
      body.push(...padded(body, parts.alignment).slice(body.length), ...element);
    }
  }
  body.splice(0, 4, ...longHeader(body.length, order));
  return body;
}

/** What a composite value is written from, an attribute at a time. */
export interface RecordAttribute {
  /** The attribute's bytes, `null` for a NULL. */
  bytes: number[] | null;
  /** The attribute type's alignment. */
  alignment: number;
  /** Whether it starts with a one-byte header, which a tuple never pads. */
  short?: boolean;
}

/**
 * Writes the datum of a composite value as a heap tuple: the header with the type's id, the
 * number of attributes it holds and the flag that says one is NULL, the null bitmap, and each
 * attribute where its alignment puts it.
 *
 * @param type - The composite type's id the header names.
 * @param attributes - What the tuple holds, in the type's order.
 * @param order - The server's byte order.
 * @returns The bytes.
 */
export function recordOf(
  type: number,
  attributes: RecordAttribute[],
  order: WrittenOrder
): number[] {
  // 1. The header's size, which holds the bitmap only when an attribute is NULL
  const hasNull = attributes.some((one) => one.bytes === null);
  const bitmap = Array.from<number>({
    length: hasNull ? Math.ceil(attributes.length / 8) : 0
  }).fill(0);
  attributes.forEach((one, index) => {
    if (hasNull && one.bytes !== null) {
      bitmap[index >> 3] = (bitmap[index >> 3] ?? 0) | (1 << (index & 7));
    }
  });
  const hoff = Math.ceil((23 + bitmap.length) / 8) * 8;

  // 2. The header: the datum's length, a typmod of -1, the type's id, the tuple's id (six bytes),
  // the number of attributes and the flags, the header's size and the bitmap
  const head = [
    0,
    0,
    0,
    0,
    ...unsigned(2 ** 32 - 1, 4, order),
    ...unsigned(type, 4, order),
    0,
    0,
    0,
    0,
    0,
    0,
    ...unsigned(attributes.length, 2, order),
    ...unsigned(hasNull ? 1 : 0, 2, order),
    hoff,
    ...bitmap
  ];
  const body = [...head, ...Array.from<number>({ length: hoff - head.length }).fill(0)];

  // 3. Each attribute that is not NULL, where its alignment puts it
  for (const one of attributes) {
    if (one.bytes !== null) {
      const at = one.short === true ? body.length : padded(body, one.alignment).length;
      body.push(...Array.from<number>({ length: at - body.length }).fill(0), ...one.bytes);
    }
  }
  body.splice(0, 4, ...longHeader(body.length, order));
  return body;
}

/**
 * Writes the datum of a range: the header, the type's id, each bound that is not open placed by
 * the subtype's alignment, and the flags in the last byte.
 *
 * @param type - The range type's id.
 * @param bounds - The bytes of each bound that is stored, the lower first.
 * @param flags - The range's flags.
 * @param alignment - The subtype's alignment.
 * @param order - The server's byte order.
 * @param short - Whether each bound starts with a one-byte header, which a range never pads.
 * @returns The bytes.
 */
export function rangeOf(
  type: number,
  bounds: number[][],
  flags: number,
  alignment: number,
  order: WrittenOrder,
  short = false
): number[] {
  const body = [0, 0, 0, 0, ...unsigned(type, 4, order)];
  for (const bound of bounds) {
    body.push(...(short ? [] : padded(body, alignment).slice(body.length)), ...bound);
  }
  body.push(flags);
  body.splice(0, 4, ...longHeader(body.length, order));
  return body;
}

/** What one range of a multirange is written from. */
export interface MultirangeRange {
  /** The range's flags. */
  flags: number;
  /** The bytes of each bound that is stored, the lower first. */
  bounds: number[][];
}

/**
 * Writes the datum of a multirange: the header, the type's id, the number of ranges, the items
 * the caller says, one flags byte for each range, and the bounds of each range from where the
 * subtype's alignment puts the first.
 *
 * @param type - The multirange type's id.
 * @param ranges - Each range.
 * @param items - The items, one fewer than the ranges.
 * @param alignment - The subtype's alignment.
 * @param order - The server's byte order.
 * @returns The bytes.
 */
export function multirangeOf(
  type: number,
  ranges: MultirangeRange[],
  items: number[],
  alignment: number,
  order: WrittenOrder
): number[] {
  const body = [
    0,
    0,
    0,
    0,
    ...unsigned(type, 4, order),
    ...unsigned(ranges.length, 4, order),
    ...items.flatMap((item) => unsigned(item, 4, order)),
    ...ranges.map((range) => range.flags)
  ];
  for (const range of ranges) {
    for (const bound of range.bounds) {
      body.push(...padded(body, alignment).slice(body.length), ...bound);
    }
  }
  body.splice(0, 4, ...longHeader(body.length, order));
  return body;
}

/**
 * Makes the constant a tree holds.
 *
 * @param type - The constant's type's id.
 * @param bytes - The datum's bytes; none for a NULL.
 * @returns The constant as `normalizeTree` hands it to a key; the length and whether it is passed
 * by value are those of the type in {@link TYPES}.
 * @throws {Error} When the spec names a type {@link TYPES} lacks.
 */
export function constantOf(type: number, bytes: readonly number[] | null): DatumPart {
  const known = TYPES.get(type);
  if (known === undefined) {
    throw new Error(`the type ${type} is not in the fixtures`);
  }
  return {
    type,
    typeModifier: -1,
    length: known.length,
    byValue: known.byValue,
    isNull: bytes === null,
    bytes: bytes ?? []
  };
}
