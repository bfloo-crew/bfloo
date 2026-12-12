// A constant's bytes read as the value they hold, with every id inside them named: what lets two
// databases that wrote the same constant with other ids and other layouts compare equal, and two
// that wrote different ones compare apart. The layout it reads is PostgreSQL's on a 64-bit
// platform (8-byte `Datum`, `MAXALIGN` 8), which `decodeDatum`'s doc says with what a 32-bit
// server would give

import type { DatumPart, KeyProblem, KeyResult, Normalized } from '../lib/node-tree/types.ts';
import {
  ACL_ITEM_HOLDER,
  ACL_ITEM_TYPE,
  ANONYMOUS_RECORD_TYPE,
  ID_HOLDING_TYPES,
  REGISTERED_TYPES
} from './constants.ts';
import type {
  ByteOrder,
  CompositeAttribute,
  Identity,
  IdentityCatalog,
  IdentityResult,
  IdHolder,
  TypeFacts
} from './types.ts';

/**
 * What a constant is read with (as of 2026-12-10): the byte order of the server that wrote it and
 * what the snapshot knows of the ids it holds. Each lookup answers `undefined` for an id the
 * snapshot never asked about, which is not the same as the problem of one it asked about and the
 * database did not have.
 */
export interface DatumSource {
  /** How the server writes a number in memory. */
  byteOrder: ByteOrder;
  /**
   * What a constant of the type needs, by the type's id.
   *
   * @param type - The type's id.
   */
  type: (type: number) => TypeFacts | undefined;
  /**
   * What an id was named, by catalog.
   *
   * @param catalog - The catalog the id is from.
   * @param id - The id.
   */
  identity: (catalog: IdentityCatalog, id: number) => IdentityResult | undefined;
}

// What one step of the read answers: the value, or a sentence saying why not, with the refusal of a
// value of a type that holds ids (`refused`)
type Read = { value: Normalized } | KeyProblem;

// Where a value of a type sits in the bytes of the value that holds it
type Place = { from: number; to: number } | { problem: string };

// The flags of a range's last byte (`rangetypes.h`): the range is empty, a bound is included, a
// bound is open, a bound is NULL. The two NULL flags are never stored, and read as open ones
const RANGE_FLAGS = {
  empty: 0x01,
  lowerInclusive: 0x02,
  upperInclusive: 0x04,
  lowerOpen: 0x08 | 0x20,
  upperOpen: 0x10 | 0x40
} as const;

// The bit of a multirange's item that says the item holds an offset, and the number the item's
// other bits are taken modulo to hold the offset or the length (`multirangetypes.h`)
const MULTIRANGE_ITEM = { offsetBit: 0x80000000, valueModulus: 0x40000000 } as const;

// The bit of a heap tuple's `infomask` that says some attribute is NULL, and the number
// `infomask2` is taken modulo to hold the number of attributes (`htup_details.h`)
const TUPLE = { hasNull: 0x0001, attributesModulus: 0x0800 } as const;

// Where the fields of the datum of a composite value sit, from its start (`HeapTupleHeaderData`):
// the type's id, the two 16-bit flags, the byte that holds the header's size and the null bitmap
const RECORD = { typeId: 8, infomask2: 18, infomask: 20, headerSize: 22, nullBitmap: 23 } as const;

// A problem as a read
function problem(sentence: string): { problem: string } {
  return { problem: sentence };
}

// A read refused on purpose: the sentence, with the facts of the type that holds the ids beside it
function refused(holder: IdHolder, sentence: string): KeyProblem {
  const { name, holds, byName } = holder;
  return { problem: sentence, refused: { type: name, holds, byName } };
}

// The unsigned number `size` bytes at `at` hold, as the byte order writes it, or undefined when
// the bytes run out
function numberAt(
  bytes: readonly number[],
  at: number,
  size: number,
  order: ByteOrder
): number | undefined {
  if (at < 0 || at + size > bytes.length) {
    return undefined;
  }
  let value = 0;
  for (let index = 0; index < size; index++) {
    const place = order === 'big' ? at + index : at + size - 1 - index;
    value = value * 256 + (bytes[place] ?? 0);
  }
  return value;
}

// The signed 32-bit number at `at`
function signedAt(bytes: readonly number[], at: number, order: ByteOrder): number | undefined {
  const value = numberAt(bytes, at, 4, order);
  return value === undefined || value < 0x80000000 ? value : value - 0x100000000;
}

// The offset `at` moved up to the next multiple of `alignment`
function aligned(at: number, alignment: number): number {
  return Math.ceil(at / alignment) * alignment;
}

// The bytes of a value passed by value, written as a little-endian server writes a number, least
// significant first: the first `length` bytes of the word on a little-endian server, the last
// `length` on a big-endian one, which are then reversed. A value inside an array or a record is
// `length` bytes already (`whole` false)
function byValueBytes(
  bytes: readonly number[],
  length: number,
  order: ByteOrder,
  whole: boolean
): number[] | undefined {
  // 1. The bytes the value sits in: the whole machine word of a constant, or the value alone
  if (whole && bytes.length !== 8) {
    return undefined;
  }
  const own =
    order === 'big'
      ? bytes.slice(whole ? 8 - length : 0, whole ? 8 : length)
      : bytes.slice(0, length);
  if (own.length !== length) {
    return undefined;
  }

  // 2. Least significant first, whichever byte order the server writes in
  return order === 'big' ? own.toReversed() : own;
}

// How long the value of variable length at `at` is and how long its header: a short header is one
// byte and any other four (`varatt.h`), written differently by the two byte orders. A compressed
// value or one kept outside the tree is refused
function varlenaAt(
  bytes: readonly number[],
  at: number,
  order: ByteOrder
): { size: number; header: number } | { problem: string } {
  // 1. The first byte says which header it is, or that the value is kept elsewhere
  const first = bytes[at];
  if (first === undefined) {
    return problem('a value of variable length starts past the end of its bytes');
  }
  if (order === 'big' ? first === 0x80 : first === 0x01) {
    return problem('a value kept outside the tree (an external varlena) cannot be read');
  }

  // 2. A short header: one byte, with the size in it
  const bounded = (
    size: number,
    header: number
  ): { size: number; header: number } | { problem: string } =>
    size < header || at + size > bytes.length
      ? problem('a value of variable length has a size its bytes do not hold')
      : { size, header };
  if (order === 'big' ? (first & 0x80) !== 0 : (first & 0x01) !== 0) {
    return bounded(order === 'big' ? first & 0x7f : first >> 1, 1);
  }

  // 3. A four-byte header, unless the value is compressed
  if (order === 'big' ? (first & 0xc0) === 0x40 : (first & 0x03) === 0x02) {
    return problem('a compressed value (a compressed varlena) cannot be read');
  }
  const word = numberAt(bytes, at, 4, order);
  if (word === undefined) {
    return problem('a value of variable length has a header its bytes do not hold');
  }
  return bounded(order === 'big' ? word % 0x40000000 : Math.floor(word / 4) % 0x40000000, 4);
}

// A value of variable length as its image with a four-byte header, the one every reader of an
// array, a tuple, a range or a multirange below expects (`pg_detoast_datum` makes it). A tuple, a
// range and a multirange hold a small value with a one-byte header (`heap_fill_tuple` and
// `datum_write` pack it so), the bytes after the header unchanged and every offset inside them
// still counted from where the four-byte header would start, so the image is the same bytes under a
// four-byte header that says three bytes more
function longImageOf(
  bytes: readonly number[],
  order: ByteOrder
): readonly number[] | { problem: string } {
  // 1. The header the value has, which also says how many bytes are its own
  const varlena = varlenaAt(bytes, 0, order);
  if ('problem' in varlena) {
    return varlena;
  }
  if (varlena.header === 4) {
    return bytes.slice(0, varlena.size);
  }

  // 2. A short one: the size written in a four-byte header, as the byte order writes it (shifted
  // left by two on a little-endian server), and the bytes after the short header as they are
  const word = order === 'big' ? varlena.size + 3 : (varlena.size + 3) * 4;
  const header = [0, 1, 2, 3].map((index) => {
    const place = order === 'big' ? 3 - index : index;
    return Math.floor(word / 256 ** place) % 256;
  });
  return [...header, ...bytes.slice(1, varlena.size)];
}

// Where a value of a type sits from `at` inside an array, a record or a range: moved up to the
// type's alignment first, except a value of variable length that starts with a short header in a
// container that holds its values like a tuple (`pointer`), which is never padded
// (`att_align_pointer`); an array pads by the alignment alone (`att_align_nominal`)
function placeOf(
  facts: { length: number; alignment: number },
  bytes: readonly number[],
  at: number,
  order: ByteOrder,
  pointer: boolean
): Place {
  // 1. Where the value starts
  const unpadded = pointer && facts.length === -1 && (bytes[at] ?? 0) !== 0;
  const from = unpadded ? at : aligned(at, facts.alignment);

  // 2. How far it goes: its length, its header's size, or up to the end of its text
  if (facts.length >= 0) {
    return from + facts.length <= bytes.length
      ? { from, to: from + facts.length }
      : problem('a value runs past the end of its bytes');
  }
  if (facts.length === -1) {
    const varlena = varlenaAt(bytes, from, order);
    return 'problem' in varlena ? varlena : { from, to: from + varlena.size };
  }
  const end = bytes.indexOf(0, from);
  return end === -1 ? problem('a C string has no end') : { from, to: end + 1 };
}

// The identity of an id, or why it has none
function identityOf(
  source: DatumSource,
  catalog: IdentityCatalog,
  id: number
): { identity: Identity } | { problem: string } {
  const found = source.identity(catalog, id);
  if (found === undefined) {
    return problem(`the ${catalog} ${id} was not read`);
  }
  return 'problem' in found
    ? problem(`the ${catalog} ${id} has no identity: ${found.problem}`)
    : found;
}

// What a type needs, or why it is not known
function factsOf(source: DatumSource, type: number): TypeFacts | { problem: string } {
  return source.type(type) ?? problem(`the type ${type} was not read`);
}

// Why no value of the type is read when its numbers are ids of the database that wrote them
// (`ID_HOLDING_TYPES`), as the refusal of the type that holds them (`refused`), or undefined: a
// type of those, a domain over one, an array of one, a range of one and a multirange of one,
// whatever the value, so an empty array of them is refused too
function refusalOf(source: DatumSource, type: number): KeyProblem | undefined {
  // 1. A type that holds ids
  const held = ID_HOLDING_TYPES.get(type);
  if (held !== undefined) {
    return refused(
      held,
      `a value of the type ${held.name} is not read: it holds ${held.holds}, which mean nothing in another database`
    );
  }

  // 2. A type made of another: the one under a domain, in an array, in a range or in a multirange
  const facts = source.type(type);
  if (facts === undefined) {
    return undefined;
  }
  const rangeFacts = facts.rangeType === null ? undefined : source.type(facts.rangeType);
  const inside = facts.baseType ?? facts.element ?? facts.subtype ?? rangeFacts?.subtype ?? null;
  return inside === null ? undefined : refusalOf(source, inside);
}

// A registered object's value: the identity of the object its id names, or null for the id 0,
// which names nothing
function registeredValue(source: DatumSource, catalog: IdentityCatalog, id: number): Read {
  if (id === 0) {
    return { value: { object: null } };
  }
  const found = identityOf(source, catalog, id);
  return 'problem' in found ? found : { value: { object: found.identity } };
}

// An enum's value: the text of the label its id names
function enumValue(source: DatumSource, id: number): Read {
  const found = identityOf(source, 'enum-label', id);
  if ('problem' in found) {
    return found;
  }
  return found.identity.kind === 'enum-label'
    ? { value: { label: found.identity.label } }
    : problem(`the enum label ${id} is named as something else`);
}

// The value of a type whose bytes are all there are of it: a value passed by value, a registered
// object and an enum label, and any other as the bytes it is
function readScalar(
  source: DatumSource,
  type: number,
  facts: TypeFacts,
  bytes: readonly number[],
  whole: boolean
): Read {
  // 1. A type passed by value: the value's bytes, whichever order the server writes them in
  if (facts.byValue) {
    const own = byValueBytes(bytes, facts.length, source.byteOrder, whole);
    if (own === undefined) {
      return problem(`a value of the type ${type} has bytes of another size than its type`);
    }

    // The ids held by value: a registered object's and an enum label's, named
    const catalog = REGISTERED_TYPES.get(type);
    if (catalog !== undefined || facts.kind === 'enum') {
      const id = numberAt(own.toReversed(), 0, own.length, 'big') ?? 0;
      return catalog === undefined ? enumValue(source, id) : registeredValue(source, catalog, id);
    }
    return { value: { bytes: own } };
  }

  // 2. Any other type: its bytes, a value of variable length without its header
  if (facts.length === -1) {
    const varlena = varlenaAt(bytes, 0, source.byteOrder);
    return 'problem' in varlena
      ? varlena
      : { value: { bytes: bytes.slice(varlena.header, varlena.size) } };
  }
  return { value: { bytes: facts.length === -2 ? bytes.slice(0, -1) : [...bytes] } };
}

// An array's dimensions and their lower bounds, from the header's fixed fields on, or why its bytes
// do not hold them
function readDimensions(
  type: number,
  bytes: readonly number[],
  dimensionCount: number,
  order: ByteOrder
): { dimensions: number[]; lowerBounds: number[] } | { problem: string } {
  // 1. A number of dimensions the bytes cannot hold, so a header made up never starts a long loop
  const held = `an array of the type ${type} has dimensions its bytes do not hold`;
  if (dimensionCount < 0 || 16 + 8 * dimensionCount > bytes.length) {
    return problem(held);
  }

  // 2. The size of each dimension and its lower bound, which sit in two runs after the header
  const dimensions: number[] = [];
  const lowerBounds: number[] = [];
  for (let dimension = 0; dimension < dimensionCount; dimension++) {
    const size = signedAt(bytes, 16 + 4 * dimension, order);
    const lower = signedAt(bytes, 16 + 4 * dimensionCount + 4 * dimension, order);
    if (size === undefined || lower === undefined || size < 0) {
      return problem(held);
    }
    dimensions.push(size);
    lowerBounds.push(lower);
  }
  return { dimensions, lowerBounds };
}

// The elements of an array: each from where the last ended, aligned by the element type's
// alignment; the null bitmap, there when the data does not start where the dimensions end, says
// which are NULL
function readElements(
  source: DatumSource,
  elementType: number,
  element: TypeFacts,
  bytes: readonly number[],
  layout: { count: number; dataOffset: number; bitmapAt: number }
): { elements: Normalized[] } | KeyProblem {
  const elements: Normalized[] = [];
  let at = layout.dataOffset === 0 ? aligned(layout.bitmapAt, 8) : layout.dataOffset;
  for (let index = 0; index < layout.count; index++) {
    // 1. A NULL holds no bytes
    const bit = (bytes[layout.bitmapAt + (index >> 3)] ?? 0) & (1 << (index & 7));
    if (layout.dataOffset !== 0 && bit === 0) {
      elements.push(null);
      continue;
    }

    // 2. Any other from where the last ended
    const place = placeOf(element, bytes, at, source.byteOrder, false);
    if ('problem' in place) {
      return place;
    }
    const read = readValue(source, elementType, bytes.slice(place.from, place.to), false);
    if ('problem' in read) {
      return read;
    }
    elements.push(read.value);
    at = place.to;
  }
  return { elements };
}

// An array's value: its element type, dimensions, lower bounds and each element, null where the
// null bitmap says so
function readArray(
  source: DatumSource,
  type: number,
  facts: TypeFacts,
  bytes: readonly number[]
): Read {
  const order = source.byteOrder;

  // 1. The header: the number of dimensions, where the data starts and the element type, which
  // must be the one the type says
  const dimensionCount = signedAt(bytes, 4, order);
  const dataOffset = signedAt(bytes, 8, order);
  const elementType = numberAt(bytes, 12, 4, order);
  if (dimensionCount === undefined || dataOffset === undefined || elementType === undefined) {
    return problem(`an array of the type ${type} has fewer bytes than its header`);
  }
  if (facts.element === null || elementType !== facts.element) {
    return problem(
      `an array of the type ${type} names the element type ${elementType}, which its type does not`
    );
  }

  // 2. What the element type is and its identity
  const element = factsOf(source, facts.element);
  const elementIdentity = identityOf(source, 'type', facts.element);
  if ('problem' in element) {
    return element;
  }
  if ('problem' in elementIdentity) {
    return elementIdentity;
  }

  // 3. The dimensions and their lower bounds, and from them how many elements there are
  const shape = readDimensions(type, bytes, dimensionCount, order);
  if ('problem' in shape) {
    return shape;
  }
  const count =
    dimensionCount === 0 ? 0 : shape.dimensions.reduce((product, size) => product * size, 1);

  // 4. The most elements the bytes can hold: each takes a byte of its own when there is no null
  // bitmap, and a bit of the bitmap when there is one, which a count made up must not outgrow
  const bitmapAt = 16 + 8 * dimensionCount;
  const room = dataOffset === 0 ? bytes.length : 8 * Math.max(dataOffset - bitmapAt, 0);
  if (dataOffset < 0 || count > room) {
    return problem(`an array of the type ${type} has more elements than its bytes can hold`);
  }

  // 5. The elements
  const read = readElements(source, facts.element, element, bytes, { count, dataOffset, bitmapAt });
  return 'problem' in read
    ? read
    : {
        value: {
          element: elementIdentity.identity,
          dimensions: shape.dimensions,
          lowerBounds: shape.lowerBounds,
          elements: read.elements
        }
      };
}

// The attributes of a composite type that a tuple holds a value for: those the null bitmap does
// not say are NULL, and only as many as the tuple has
function readRecord(
  source: DatumSource,
  type: number,
  facts: TypeFacts,
  bytes: readonly number[]
): Read {
  const order = source.byteOrder;

  // 1. The header's fields: the type's id, the flags and the size of the header
  const typeNamed = numberAt(bytes, RECORD.typeId, 4, order);
  const infomask2 = numberAt(bytes, RECORD.infomask2, 2, order);
  const infomask = numberAt(bytes, RECORD.infomask, 2, order);
  const headerSize = bytes[RECORD.headerSize];
  if (
    typeNamed === undefined ||
    infomask2 === undefined ||
    infomask === undefined ||
    headerSize === undefined
  ) {
    return problem(`a composite value of the type ${type} has fewer bytes than its header`);
  }

  // 2. The type it names must be the constant's own, and never the anonymous record
  if (typeNamed === ANONYMOUS_RECORD_TYPE) {
    return problem('an anonymous record means nothing in another database');
  }
  if (typeNamed !== type || facts.attributes === null) {
    return problem(`a composite value of the type ${type} names the type ${typeNamed}`);
  }

  // 3. How many attributes the tuple holds, and whether some are NULL, so the bitmap is there
  const count = infomask2 % TUPLE.attributesModulus;
  const hasNull = (infomask & TUPLE.hasNull) !== 0;

  // 4. Each attribute the tuple holds, from where the header ends, null where the bitmap says so;
  // an attribute dropped holds no field, so the others keep their names whatever their numbers
  const fields: { [name: string]: Normalized } = {};
  let at = headerSize;
  for (const [index, attribute] of facts.attributes.entries()) {
    // 4.1. Whether the tuple holds a value for it: it has the attribute, and the bitmap has it set
    const bit = (bytes[RECORD.nullBitmap + (index >> 3)] ?? 0) & (1 << (index & 7));
    if (index >= count || (hasNull && bit === 0)) {
      if (!attribute.dropped) {
        fields[attribute.name] = null;
      }
      continue;
    }

    // 4.2. A value: read where the last attribute ended
    const read = readAttribute(source, attribute, bytes, at);
    if ('problem' in read) {
      return read;
    }
    if (read.value !== undefined) {
      fields[attribute.name] = read.value;
    }
    at = read.end;
  }
  return { value: { fields } };
}

// One attribute of a tuple at `at`: its value, and where it ends. It is placed by the length and
// alignment `pg_attribute` keeps, which a dropped attribute keeps too: a tuple made before the
// attribute was dropped still holds its bytes, which are passed over and read as nothing
function readAttribute(
  source: DatumSource,
  attribute: CompositeAttribute,
  bytes: readonly number[],
  at: number
): { value: Normalized | undefined; end: number } | KeyProblem {
  // 1. Where the attribute's bytes are
  const place = placeOf(attribute, bytes, at, source.byteOrder, true);
  if ('problem' in place) {
    return place;
  }

  // 2. A dropped attribute holds no value
  if (attribute.dropped) {
    return { value: undefined, end: place.to };
  }

  // 3. A live one is read by its type
  const read = readValue(source, attribute.type, bytes.slice(place.from, place.to), false);
  return 'problem' in read ? read : { value: read.value, end: place.to };
}

// A range's bounds from `start` on, each by the subtype and placed as a tuple's attribute is, as
// the flags of the range say, and where they end
function readBounds(
  source: DatumSource,
  subtype: number,
  bytes: readonly number[],
  start: number,
  flags: number
): { read: Normalized; end: number } | KeyProblem {
  // 1. The empty range holds no bound
  if ((flags & RANGE_FLAGS.empty) !== 0) {
    return { read: { empty: true }, end: start };
  }

  // 2. What the subtype is
  const facts = factsOf(source, subtype);
  if ('problem' in facts) {
    return facts;
  }

  // 3. Each bound that is not open, one after the other, the lower first
  let at = start;
  const bounds: Normalized[] = [];
  for (const side of [
    { open: RANGE_FLAGS.lowerOpen, inclusive: RANGE_FLAGS.lowerInclusive },
    { open: RANGE_FLAGS.upperOpen, inclusive: RANGE_FLAGS.upperInclusive }
  ]) {
    // 3.1. An open bound is stored as nothing
    if ((flags & side.open) !== 0) {
      bounds.push(null);
      continue;
    }

    // 3.2. Any other is a value of the subtype, whether it is included from the flags
    const place = placeOf(facts, bytes, at, source.byteOrder, true);
    if ('problem' in place) {
      return place;
    }
    const read = readValue(source, subtype, bytes.slice(place.from, place.to), false);
    if ('problem' in read) {
      return read;
    }
    bounds.push({ inclusive: (flags & side.inclusive) !== 0, value: read.value });
    at = place.to;
  }
  return { read: { empty: false, lower: bounds[0] ?? null, upper: bounds[1] ?? null }, end: at };
}

// A range's value: its bounds, or that it is empty, read by its subtype
function readRange(
  source: DatumSource,
  type: number,
  facts: TypeFacts,
  bytes: readonly number[]
): Read {
  const typeNamed = numberAt(bytes, 4, 4, source.byteOrder);
  const flags = bytes.at(-1);
  if (typeNamed !== type || facts.subtype === null || flags === undefined) {
    return problem(`a range of the type ${type} names the type ${String(typeNamed)}`);
  }
  const bounds = readBounds(source, facts.subtype, bytes, 8, flags);
  return 'problem' in bounds ? bounds : { value: bounds.read };
}

// Where the bounds of the range `index` of a multirange start, from the start of all the bounds:
// the lengths of the ranges before it, added back to the nearest item that holds an offset
function multirangeOffset(items: readonly number[], index: number): number {
  let offset = 0;
  for (let item = index; item > 0; item--) {
    const word = items[item - 1] ?? 0;
    offset += word % MULTIRANGE_ITEM.valueModulus;
    if (word >= MULTIRANGE_ITEM.offsetBit) {
      break;
    }
  }
  return offset;
}

// A multirange's value: each of its ranges, their bounds read by the range type's subtype
function readMultirange(
  source: DatumSource,
  type: number,
  facts: TypeFacts,
  bytes: readonly number[]
): Read {
  const order = source.byteOrder;

  // 1. The header: the type it names and the number of ranges
  const typeNamed = numberAt(bytes, 4, 4, order);
  const count = numberAt(bytes, 8, 4, order);
  const rangeFacts = facts.rangeType === null ? undefined : source.type(facts.rangeType);
  const subtypeId = rangeFacts?.subtype ?? null;
  if (typeNamed !== type || count === undefined || subtypeId === null) {
    return problem(`a multirange of the type ${type} names the type ${String(typeNamed)}`);
  }

  // 2. The most ranges the bytes can hold: each takes a flags byte, and each but the first an
  // item of four bytes, which a count made up must not outgrow
  if (count > 0 && 12 + 4 * (count - 1) + count > bytes.length) {
    return problem(`a multirange of the type ${type} has more ranges than its bytes can hold`);
  }

  // 3. The range type's subtype
  const subtype = factsOf(source, subtypeId);
  if ('problem' in subtype) {
    return subtype;
  }

  // 4. The items (the length or the offset of each range but the first), the flags of each
  // range, and where the bounds start, aligned by the subtype's alignment
  const items: number[] = [];
  for (let item = 0; item < count - 1; item++) {
    items.push(numberAt(bytes, 12 + 4 * item, 4, order) ?? 0);
  }
  const flagsAt = 12 + 4 * Math.max(count - 1, 0);
  const boundsAt = aligned(flagsAt + count, subtype.alignment);

  // 5. Each range's bounds from its offset
  const ranges: Normalized[] = [];
  for (let index = 0; index < count; index++) {
    // 5.1. The flags of the range
    const flags = bytes[flagsAt + index];
    if (flags === undefined) {
      return problem(`a multirange of the type ${type} has fewer flags than ranges`);
    }

    // 5.2. Its bounds, from where the items put them
    const at = boundsAt + multirangeOffset(items, index);
    const bounds = readBounds(source, subtypeId, bytes, at, flags);
    if ('problem' in bounds) {
      return bounds;
    }
    ranges.push(bounds.read);
  }
  return { value: { ranges } };
}

// How the value of a type made of other types is read (an array, a composite, a range or a
// multirange), or undefined for any other type
function readerOf(
  facts: TypeFacts
):
  | ((source: DatumSource, type: number, facts: TypeFacts, bytes: readonly number[]) => Read)
  | undefined {
  if (facts.element !== null) {
    return readArray;
  }
  if (facts.kind === 'composite') {
    return readRecord;
  }
  if (facts.kind === 'range') {
    return readRange;
  }
  return facts.kind === 'multirange' ? readMultirange : undefined;
}

// A value of a type from its bytes: a domain as its base type, then by what the type is made of.
// `whole` is whether a value passed by value sits in the whole machine word, as a constant's does
function readValue(
  source: DatumSource,
  type: number,
  bytes: readonly number[],
  whole: boolean
): Read {
  // 1. What the type is, and a domain as the type under it
  const facts = factsOf(source, type);
  if ('problem' in facts) {
    return facts;
  }
  if (facts.kind === 'domain') {
    return facts.baseType === null
      ? problem(`the domain ${type} has no base type`)
      : readValue(source, facts.baseType, bytes, whole);
  }

  // 2. The types no value of which is read. An `aclitem` holds the ids of roles, so it is refused
  // on purpose, as the types that hold ids are. The anonymous record is not: it holds no id of a
  // database's own, and what is missing is that no catalog names its attributes, so it is told as
  // a gap in what is read
  if (type === ACL_ITEM_TYPE) {
    return refused(ACL_ITEM_HOLDER, 'a constant of the type aclitem cannot be read');
  }
  if (type === ANONYMOUS_RECORD_TYPE) {
    return problem('an anonymous record means nothing in another database');
  }
  const refusal = refusalOf(source, type);
  if (refusal !== undefined) {
    return refusal;
  }

  // 3. Any type not made of other types, as itself
  const reader = readerOf(facts);
  if (reader === undefined) {
    return readScalar(source, type, facts, bytes, whole);
  }

  // 4. A type made of others, read from its image with a four-byte header, whichever header the
  // bytes were held with
  const image = longImageOf(bytes, source.byteOrder);
  return 'problem' in image ? image : reader(source, type, facts, image);
}

/**
 * Reads a constant as the value it holds, with every id in it named, so two databases that wrote
 * the same constant with other ids compare equal (as of 2026-12-10).
 *
 * The result is `{ type, value }`: the constant's type as an identity, and its value, by what the
 * type is:
 *
 * | The constant is                  | `value` is                                                      |
 * | -------------------------------- | --------------------------------------------------------------- |
 * | NULL                             | `null`                                                          |
 * | Of a type passed by value        | `{ bytes }`: the value's own bytes, least significant first, whichever byte order the server writes them in: a boolean, an `int4`, an `int8`, a `float8`, a date |
 * | A registered object (`regclass`) | `{ object }`: the object's identity, `null` for the id 0        |
 * | An enum                          | `{ label }`: the label's text                                   |
 * | An array                         | `{ element, dimensions, lowerBounds, elements }`: the element type's identity, each dimension's size and lower bound, and each element read by the element type, `null` where the null bitmap says so |
 * | A composite                      | `{ fields }`: each attribute by its name, `null` where it is NULL; a dropped attribute is no field and shifts none |
 * | A range                          | `{ empty: true }` or `{ empty: false, lower, upper }`, each bound `null` when open or `{ inclusive, value }` |
 * | A multirange                     | `{ ranges }`: each range as above                               |
 * | A domain                         | its base type's value; `type` stays the domain's identity       |
 * | Any other type                   | `{ bytes }`: the bytes as they are, a value of variable length without its header, whichever size (one byte or four) it had |
 *
 * A type held by reference whose bytes hold numbers wider than a byte (`numeric`, `interval`,
 * `jsonb`) reads as its bytes in the server's own order: two servers of one byte order read it
 * the same.
 *
 * A value of variable length held with a one-byte header, which a tuple, a range and a multirange
 * pack a small value with, is read as the same bytes under a four-byte header whenever it is an
 * array, a composite, a range or a multirange, wherever it sits (in a tuple, a range's bound or
 * an array's element), so the same value reads the same however it was held.
 *
 * **Layout assumptions**, those of PostgreSQL 15 to 18 on a 64-bit platform, measured on a server
 * of each of the four majors on a 64-bit Linux (as of 2026-12-10):
 *
 * - A constant's `Datum` is 8 bytes, and a type passed by value sits in the whole word. A word of
 *   any other length is refused (`a value … has bytes of another size than its type`), so on a
 *   32-bit server (a 4-byte `Datum`) every constant of a type passed by value comes back as a
 *   problem, never as a wrong value.
 * - `MAXALIGN` is 8, and so is the alignment of a `double`: an array's data and a tuple's header
 *   are rounded up to a multiple of 8, and a type of alignment `d` sits on a multiple of 8. This
 *   is not told by the server: a 32-bit server, where both are 4 (`MAXIMUM_ALIGNOF`), is read
 *   with the 64-bit rules for the values it holds by reference, so an array or a tuple that holds
 *   an 8-byte element could be read from the wrong place or refused, and no check catches it. A
 *   release is built for 64-bit machines, and a 32-bit server has no spec.
 * - A composite value is a `HeapTupleHeaderData`: its type's id at byte 8, the two flag words at
 *   18 and 20, the header's size at byte 22 and the null bitmap from byte 23. An array's header
 *   holds the number of dimensions, the data's offset and the element type's id at bytes 4, 8
 *   and 12 (`array.h`).
 *
 * **Problems** (never thrown): each is `{ problem }`, the sentence. A value of a type that holds
 * ids, refused on purpose, also carries `refused` (`KeyRefusal`): the type that holds the ids,
 * what they are, whether a name can replace them, and the constant's own type. The rest are a
 * limit of what is read and have none.
 *
 * | When                                                                                     |
 * | ---------------------------------------------------------------------------------------- |
 * | The byte order is unknown                                                                |
 * | The type, or a type or an id inside the bytes, was not read or has no identity            |
 * | The constant is of the type `aclitem`, or is made of one (`refused`)                      |
 * | The constant is of a type that holds ids, or an array, a domain or a range of one (`ID_HOLDING_TYPES`; `refused`) |
 * | A value of variable length is compressed or kept outside the tree                        |
 * | The constant is an anonymous record (the type 2249), or a record that names another type |
 * | The bytes hold fewer than their headers and sizes say, an array names another element, or an array or a multirange claims more elements or ranges than its bytes can hold |
 *
 * @param part - The constant's type, length and bytes (`DatumPart`).
 * @param source - The byte order and what the snapshot knows of the ids.
 * @returns The value, or why it cannot be read.
 */
export function decodeDatum(part: DatumPart, source: DatumSource): KeyResult {
  // 1. Nothing is read without knowing how the server writes a number
  if (source.byteOrder === 'unknown') {
    return problem('the byte order of the server is unknown');
  }

  // 2. The constant's type, as an identity
  const identity = identityOf(source, 'type', part.type);
  if ('problem' in identity) {
    return identity;
  }

  // 3. NULL has no bytes
  if (part.isNull) {
    return { normalized: { type: identity.identity, value: null } };
  }

  // 4. The value, by its type
  const read = readValue(source, part.type, part.bytes, true);
  if (!('problem' in read)) {
    return { normalized: { type: identity.identity, value: read.value } };
  }

  // 5. A refusal of a type that holds ids says the constant's own type too, which only here is
  // known: the type that holds the ids may be inside it
  return read.refused === undefined
    ? read
    : { ...read, refused: { ...read.refused, valueType: identity.identity } };
}
