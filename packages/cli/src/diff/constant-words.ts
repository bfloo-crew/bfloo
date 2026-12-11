// A stored constant as the words a person reads, from what a walk of the stored tree made of it
// (`decodeDatum`: its type's identity and its value): numbers as PostgreSQL prints them, text as a
// quoted literal, booleans, enum labels, dates, times and timestamps in ISO style, and a `reg*`
// value as the object it names. Any other constant has no words, never its bytes (as of
// 2026-12-10)

import { isList } from '../lib/node-tree/guards.ts';
import type { Normalized } from '../lib/node-tree/types.ts';
import { literal } from '../lib/sql-names.ts';
import { builtinTypeName, objectWords, typeWords } from './difference-words.ts';
import type { DifferenceKind, Said } from './types.ts';

/**
 * What the two servers a constant is read from agree on (as of 2026-12-11): how the bytes of a
 * value are to be read.
 */
export interface ConstantReading {
  /**
   * Whether both servers write the bytes of a value held by reference (a `numeric`) least
   * significant byte first (`Snapshot.byteOrder`); such a constant has no words otherwise.
   */
  littleEndian: boolean;
  /**
   * How the bytes of a text are read: `utf8` when both servers' encoding is `UTF8`, else `ascii`,
   * under which a byte of 128 or more has no words (the same bytes are another text in another
   * encoding).
   */
  text: 'utf8' | 'ascii';
}

// What a constant is told as, with its words
interface Constant {
  kind: DifferenceKind;
  words: string;
}

// The bytes of a value of a type that is passed by value, or of a value of variable length
type Bytes = readonly number[];

// The bytes a value holds, or undefined for a value that holds no list of bytes
function bytesOf(value: Normalized | undefined): Bytes | undefined {
  if (typeof value !== 'object' || value === null || isList(value)) return undefined;
  const bytes = value['bytes'];
  if (!isList(bytes) || !bytes.every((byte) => typeof byte === 'number')) return undefined;
  return bytes.filter((byte) => typeof byte === 'number');
}

// The number `bytes` hold, least significant byte first, as a signed whole number of that many
// bytes (two's complement)
function signedOf(bytes: Bytes): bigint {
  const unsigned = bytes.reduceRight((value, byte) => value * 256n + BigInt(byte), 0n);
  const size = BigInt(bytes.length * 8);
  return unsigned >= 1n << (size - 1n) ? unsigned - (1n << size) : unsigned;
}

// The whole number a type of that length holds, as text; nothing for bytes of another length
function integerWords(bytes: Bytes, length: number): string | undefined {
  return bytes.length === length ? String(signedOf(bytes)) : undefined;
}

// The floating-point number `bytes` hold, little-endian, as the 4 or 8 bytes of a `float4` or a
// `float8`
function floatOf(bytes: Bytes, single: boolean): number | undefined {
  const size = single ? 4 : 8;
  if (bytes.length !== size) return undefined;
  const view = new DataView(new ArrayBuffer(size));
  bytes.forEach((byte, at) => view.setUint8(at, byte));
  return single ? view.getFloat32(0, true) : view.getFloat64(0, true);
}

// The shortest digits that read back as the same float4: as many as the value needs, from one to
// nine, as `toPrecision` gives them
function singleDigits(value: number): string {
  for (let precision = 1; precision < 9; precision++) {
    if (Math.fround(Number(value.toPrecision(precision))) === value) {
      return value.toExponential(precision - 1);
    }
  }
  return value.toExponential(8);
}

// A float written as PostgreSQL writes it: the shortest digits that read back as the same number,
// as a plain decimal from `0.0001` up to a number of fifteen digits (six for a `float4`) and in
// exponent form (`1e+20`, `1.5e-05`, at least two digits of exponent) beyond
function floatWords(value: number, single: boolean): string {
  // 1. The numbers that are no digits
  if (Number.isNaN(value)) return "'NaN'";
  if (!Number.isFinite(value)) return value > 0 ? "'Infinity'" : "'-Infinity'";
  if (value === 0) return Object.is(value, -0) ? '-0' : '0';

  // 2. The shortest digits and their exponent, from the exponent form `d.ddde±x`
  const written = single ? singleDigits(value) : value.toExponential();
  const [mantissa = '', exponentText = '0'] = written.split('e');
  const exponent = Number(exponentText);
  if (exponent < -4 || exponent >= (single ? 6 : 15)) {
    const sign = exponent < 0 ? '-' : '+';
    return `${mantissa}e${sign}${String(Math.abs(exponent)).padStart(2, '0')}`;
  }
  return String(Number(written));
}

// A `numeric` as PostgreSQL prints it, from its bytes without the varlena header: the sign and
// the number of digits after the point in the first two bytes (or, in the long form, the first four
// with the weight), then the digits in base 10000, each two bytes. NaN and the infinities have no
// words
function numericWords(bytes: Bytes): string | undefined {
  // 1. The header: short form (bit 15 set) or long, and what each says
  if (bytes.length < 2) return undefined;
  const header = (bytes[0] ?? 0) + (bytes[1] ?? 0) * 256;
  const short = (header & 0x8000) !== 0;
  if ((header & 0xc000) === 0xc000) return undefined;
  let negative: boolean;
  let scale: number;
  let weight: number;
  let from: number;
  if (short) {
    negative = (header & 0x2000) !== 0;
    scale = (header & 0x1f80) >> 7;
    weight = (header & 0x003f) | ((header & 0x0040) === 0 ? 0 : -0x40);
    from = 2;
  } else {
    if (bytes.length < 4) return undefined;
    negative = (header & 0xc000) === 0x4000;
    scale = header & 0x3fff;
    const raw = (bytes[2] ?? 0) + (bytes[3] ?? 0) * 256;
    weight = raw >= 0x8000 ? raw - 0x10000 : raw;
    from = 4;
  }

  // 2. The digits, each a base 10000 digit of two bytes
  if ((bytes.length - from) % 2 !== 0) return undefined;
  const digits: number[] = [];
  for (let at = from; at < bytes.length; at += 2) {
    digits.push((bytes[at] ?? 0) + (bytes[at + 1] ?? 0) * 256);
  }

  // 3. The whole part from the digits of weight 0 and above, the fraction from the digits below
  let whole = '';
  for (let power = weight; power >= 0; power--) {
    const digit = digits[weight - power] ?? 0;
    whole += whole === '' ? String(digit) : String(digit).padStart(4, '0');
  }
  const fraction = fractionOf(digits, weight, scale);
  const sign = negative && /[1-9]/.test(whole + fraction) ? '-' : '';
  return `${sign}${whole === '' ? '0' : whole}${fraction === '' ? '' : `.${fraction}`}`;
}

// The digits after the point of a numeric, `scale` of them: each base 10000 digit below weight 0
// gives four, a weight below -1 puts four zeros for each missing power first
function fractionOf(digits: readonly number[], weight: number, scale: number): string {
  let text = '';
  // The digits that hold the fraction start at the power -1: the one at `weight - index` for the
  // index that gives it
  const first = weight < 0 ? 0 : weight + 1;
  if (weight < -1) text += '0000'.repeat(-weight - 1);
  for (let at = first; at < digits.length; at++) {
    text += String(digits[at] ?? 0).padStart(4, '0');
  }
  return text.padEnd(scale, '0').slice(0, scale);
}

// Text as a quoted literal: the bytes read in the encoding both servers share (UTF-8, or ASCII for
// any other, where a byte of 128 or more is no text), a quote doubled; nothing for bytes that are
// no text or hold a character a person cannot read in one line
function quotedWords(
  bytes: Bytes,
  fixed: boolean,
  text: ConstantReading['text']
): string | undefined {
  // 1. A `name` is padded with NULs to its fixed length
  const own = fixed && bytes.includes(0) ? bytes.slice(0, bytes.indexOf(0)) : bytes;

  // 2. Under ASCII a byte beyond 127 is a character of an encoding this comparison cannot read
  if (text === 'ascii' && own.some((byte) => byte >= 128)) return undefined;

  // 3. The text, which must be valid with no control character
  let read: string;
  try {
    read = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(own));
  } catch {
    return undefined;
  }
  if (/\p{Cc}/u.test(read)) return undefined;
  return literal(read);
}

// Two digits at least
function twoDigits(value: number | bigint): string {
  return String(value).padStart(2, '0');
}

// The day a number of days after 2000-01-01 is, as `YYYY-MM-DD`; nothing outside the years 1 to
// 9999 (the infinities, and what is before the common era)
function dayWords(days: number): string | undefined {
  const date = new Date(Date.UTC(2000, 0, 1) + days * 86_400_000);
  // A day JavaScript cannot hold (the infinities are far beyond it) has no words, and `toISOString`
  // throws for it
  if (Number.isNaN(date.getTime())) return undefined;
  const written = date.toISOString();
  return /^\d{4}-/.test(written) && date.getUTCFullYear() >= 1 ? written.slice(0, 10) : undefined;
}

// The time of day a number of microseconds after midnight is, as `HH:MM:SS` with the microseconds
// after a point when it has some, trailing zeros left off
function timeWords(microseconds: bigint): string | undefined {
  if (microseconds < 0n || microseconds > 86_400_000_000n) return undefined;
  const hours = microseconds / 3_600_000_000n;
  const minutes = (microseconds / 60_000_000n) % 60n;
  const seconds = (microseconds / 1_000_000n) % 60n;
  const fraction = String(microseconds % 1_000_000n)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(seconds)}${fraction === '' ? '' : `.${fraction}`}`;
}

// The moment a number of microseconds after 2000-01-01 00:00 is, as `YYYY-MM-DD HH:MM:SS`: nothing
// for the infinities and the years outside 1 to 9999
function timestampWords(microseconds: bigint): string | undefined {
  const day = 86_400_000_000n;
  let days = microseconds / day;
  let inDay = microseconds % day;
  if (inDay < 0n) {
    inDay += day;
    days -= 1n;
  }
  const date = dayWords(Number(days));
  const time = timeWords(inDay);
  return date === undefined || time === undefined ? undefined : `${date} ${time}`;
}

// The words of a constant of a type of `pg_catalog`, by the type's name, from the bytes of its value
function builtinWords(name: string, bytes: Bytes, reading: ConstantReading): string | undefined {
  switch (name) {
    case 'int2':
      return integerWords(bytes, 2);
    case 'int4':
      return integerWords(bytes, 4);
    case 'int8':
      return integerWords(bytes, 8);
    case 'float4':
    case 'float8': {
      const value = floatOf(bytes, name === 'float4');
      return value === undefined ? undefined : floatWords(value, name === 'float4');
    }
    case 'numeric':
      // Its header and digits are numbers wider than a byte, which a server of the other byte
      // order writes the other way round: no words for one
      return reading.littleEndian ? numericWords(bytes) : undefined;
    case 'bool':
      return bytes.length === 1 ? String((bytes[0] ?? 0) !== 0) : undefined;
    case 'text':
    case 'varchar':
    case 'bpchar':
      return quotedWords(bytes, false, reading.text);
    case 'name':
      return quotedWords(bytes, true, reading.text);
    case 'date': {
      const days = bytes.length === 4 ? Number(signedOf(bytes)) : undefined;
      const day = days === undefined ? undefined : dayWords(days);
      return day === undefined ? undefined : `'${day}'`;
    }
    case 'time': {
      const time = bytes.length === 8 ? timeWords(signedOf(bytes)) : undefined;
      return time === undefined ? undefined : `'${time}'`;
    }
    case 'timestamp':
    case 'timestamptz': {
      const stamp = bytes.length === 8 ? timestampWords(signedOf(bytes)) : undefined;
      if (stamp === undefined) return undefined;
      // The read pins the session's time zone to UTC, so a moment with a zone is written at +00
      return name === 'timestamptz' ? `'${stamp}+00'` : `'${stamp}'`;
    }
    default:
      return undefined;
  }
}

// The constant a normalized datum is, `{ type, value }` as `decodeDatum` makes it, as words
function describeConstant(datum: Normalized, reading: ConstantReading): Constant | undefined {
  // 1. The shape: a type and a value
  if (typeof datum !== 'object' || datum === null || isList(datum)) return undefined;
  const type = datum['type'];
  const value = datum['value'];
  if (value === undefined) return undefined;

  // 2. NULL
  if (value === null) return { kind: 'constant', words: 'NULL' };
  if (typeof value !== 'object' || isList(value)) return undefined;

  // 3. A value that names an object (`regclass` and its kin), told as the object
  const object = value['object'];
  if (object !== undefined) {
    return object === null ? undefined : objectWords(object);
  }

  // 4. An enum's label, with its type
  const label = value['label'];
  if (typeof label === 'string') {
    const named = typeWords(type);
    return named === undefined
      ? undefined
      : { kind: 'constant', words: `${literal(label)} of ${named}` };
  }

  // 5. A value of a type of `pg_catalog` that is told by its bytes; any other has no words
  const name = builtinTypeName(type);
  const bytes = bytesOf(value);
  if (name === undefined || bytes === undefined) return undefined;
  const words = builtinWords(name, bytes, reading);
  return words === undefined ? undefined : { kind: 'constant', words };
}

/**
 * Says the two sides of a constant that differs: its value on each side, as PostgreSQL prints it.
 *
 * | The constant is                                | Said as                                      |
 * | ---------------------------------------------- | -------------------------------------------- |
 * | `int2`, `int4`, `int8`, `numeric`              | The number                                   |
 * | `float4`, `float8`                             | The shortest digits that read back, in exponent form from six digits (`float4`) or fifteen (`float8`) |
 * | `text`, `varchar`, `bpchar`, `name`            | A quoted literal, `'eu'`; none for a byte of 128 or more unless both servers are UTF8 |
 * | `bool`                                         | `true` or `false`                            |
 * | An enum's value                                | The label quoted, `of` the type: `'active' of public.status` |
 * | `date`, `time`, `timestamp`, `timestamptz`     | A quoted literal in ISO style, `'2026-12-10'`; a moment with a zone at `+00` |
 * | `regclass`, `regproc`, `regtype`, `regoper`, `regcollation` | The object, told as that kind |
 * | NULL                                           | `NULL`                                       |
 *
 * Any other constant has no words, never its bytes: the part is then told by its shape.
 *
 * @param before - The constant in the earlier database, as `decodeDatum` normalized it.
 * @param after - The constant in the later database.
 * @param reading - How the bytes of both servers' values are read: their byte order and the
 * encoding of their text.
 * @returns The kind and the two sides; `alike` when both have words and they read the same (two
 * types that hold one number, which the type's own field tells); `undefined` when either has no
 * words or they are told as two kinds.
 */
export function constantSides(
  before: Normalized,
  after: Normalized,
  reading: ConstantReading
): Said | 'alike' | undefined {
  const was = describeConstant(before, reading);
  const is = describeConstant(after, reading);
  if (was === undefined || is === undefined || was.kind !== is.kind) return undefined;
  if (was.words === is.words) return 'alike';
  return { kind: was.kind, before: was.words, after: is.words };
}
