// What PostgreSQL does when a column's type changes: whether it rewrites the table, and whether it
// can fail on, or alter, a row that exists. Only the cases measured against PostgreSQL 15 to 18 are
// known (as of 2026-11-25: the spec holds each on all four; 16 alone before); any other pair is
// unknown

/** What `ALTER COLUMN … TYPE` does for one pair of types; `null` for what is not known. */
export interface TypeChangeFacts {
  /** Whether the table is rewritten, under an ACCESS EXCLUSIVE lock held for every row. */
  rewrites: boolean | null;
  /** Whether a row can make the statement fail, or come out as another value (a rounded one). */
  canLoseData: boolean | null;
}

// A character type as `format_type` writes it: its length, or null for no limit (`text` too)
interface Characters {
  limit: number | null;
}

// A numeric type: its precision and scale, or null for `numeric` with neither
interface Numeric {
  precision: number;
  scale: number;
}

// What a type's printed text says it is, for the parametric rules
type Parsed = { kind: 'characters'; of: Characters } | { kind: 'numeric'; of: Numeric | null };

// The fixed pairs, by `before>after`. Each rests on a fact measured in
// `type-changes.integration.spec.ts`: a wider integer type rewrites and fits every value; a
// narrower one rewrites and fails on a value out of range (22003); an integer made text rewrites
// and fits; text made an integer rewrites and fails on text that is no number (22P02); `real` made
// `double precision` rewrites and fits. A numeric type made an integer type is not in this table:
// its loss depends on the digits (`numericToIntegerLoss`)
const FIXED = new Map<string, TypeChangeFacts>([
  ['smallint>integer', { rewrites: true, canLoseData: false }],
  ['smallint>bigint', { rewrites: true, canLoseData: false }],
  ['integer>bigint', { rewrites: true, canLoseData: false }],
  ['integer>smallint', { rewrites: true, canLoseData: true }],
  ['bigint>smallint', { rewrites: true, canLoseData: true }],
  ['bigint>integer', { rewrites: true, canLoseData: true }],
  ['integer>text', { rewrites: true, canLoseData: false }],
  ['text>integer', { rewrites: true, canLoseData: true }],
  ['real>double precision', { rewrites: true, canLoseData: false }]
]);

// The whole-number digits that every value of an integer type holds, so a numeric column with no
// more whole digits than this always fits it: 4 for `smallint` (up to 32767), 9 for `integer` (up
// to 2147483647) and 18 for `bigint` (up to 9223372036854775807)
const INTEGER_DIGITS = new Map<string, number>([
  ['smallint', 4],
  ['integer', 9],
  ['bigint', 18]
]);

/**
 * What a change from a `numeric` type to `smallint`, `integer` or `bigint` can do to a value
 * (measured against PostgreSQL 15 to 18, which always rewrite the table for it, as of 2026-11-25):
 * it rounds a value that has decimals, and fails (22003) on a value out of the integer type's range. A `NaN`, which any
 * numeric column can hold, is not counted, nor `Infinity` and `-Infinity`, which only a `numeric`
 * with no precision can hold: PostgreSQL refuses to make any of them an integer, so the change
 * fails on a row that holds one (as of 2026-12-05; `findings.md` says so).
 *
 * @param before - The type before, as `format_type` writes it.
 * @param after - The type after, the same way.
 * @returns Whether a value is rounded and whether one can fail to fit, or `null` when the pair is
 * not a numeric type changed to one of the three integer types.
 */
export function numericToIntegerLoss(
  before: string,
  after: string
): { rounds: boolean; overflows: boolean } | null {
  // 1. The pair: a numeric type, and an integer type with a known number of digits
  const fits = INTEGER_DIGITS.get(after);
  const from = parse(before);
  if (fits === undefined || from?.kind !== 'numeric') return null;

  // 2. A bare `numeric` holds any value, so a row can have decimals and be out of range; with a
  // precision, decimals are the scale and the whole digits are what is left of it
  if (from.of === null) return { rounds: true, overflows: true };
  return {
    rounds: from.of.scale > 0,
    overflows: from.of.precision - from.of.scale > fits
  };
}

// A number from a regular expression's group, or null when the group did not match
function numberOf(text: string | undefined): number | null {
  return text === undefined ? null : Number(text);
}

// What a printed type is, when the parametric rules cover it
function parse(type: string): Parsed | null {
  // 1. `text` and `character varying`, with or without a length
  if (type === 'text') return { kind: 'characters', of: { limit: null } };
  const varying = /^character varying(?:\((\d+)\))?$/.exec(type);
  if (varying !== null) {
    return { kind: 'characters', of: { limit: numberOf(varying[1]) } };
  }

  // 2. `numeric`, bare or with a precision and a scale (`numeric(5)` is printed with scale 0)
  const numeric = /^numeric(?:\((\d+),(\d+)\))?$/.exec(type);
  if (numeric === null) return null;
  const precision = numberOf(numeric[1]);
  const scale = numberOf(numeric[2]);
  return {
    kind: 'numeric',
    of: precision === null || scale === null ? null : { precision, scale }
  };
}

// A character type changed: a limit that is no lower than the old one (or none) keeps the stored
// values and skips the rewrite; a lower one, or one set where there was none, rewrites the table
// and fails on a longer value (22001)
function charactersChange(before: Characters, after: Characters): TypeChangeFacts {
  const fits = after.limit === null || (before.limit !== null && after.limit >= before.limit);
  return { rewrites: !fits, canLoseData: !fits };
}

// A numeric type changed. Only a larger precision at the same scale (or no limits at all) keeps
// the stored values as they are and so skips the rewrite. Fewer integer digits (precision minus
// scale) fail on a large value (22003), and a lower scale rounds the digits away
function numericChange(before: Numeric | null, after: Numeric | null): TypeChangeFacts {
  if (after === null) return { rewrites: false, canLoseData: false };
  if (before === null) return { rewrites: true, canLoseData: true };
  if (after.scale === before.scale && after.precision >= before.precision) {
    return { rewrites: false, canLoseData: false };
  }
  const shrinks =
    after.scale < before.scale || after.precision - after.scale < before.precision - before.scale;
  return { rewrites: true, canLoseData: shrinks };
}

/**
 * What PostgreSQL does when a column's type changes from one printed type to another.
 *
 * @param before - The type before, as `format_type` writes it.
 * @param after - The type after, the same way.
 * @returns The facts for a pair that was measured (`rewrites` and `canLoseData` are booleans), or
 * both `null` when bfloo can't say what the change does.
 */
export function typeChangeFacts(before: string, after: string): TypeChangeFacts {
  // 1. A pair measured one by one
  const fixed = FIXED.get(`${before}>${after}`);
  if (fixed !== undefined) return fixed;

  // 2. A pair of the same family, whose parameters decide
  const from = parse(before);
  const to = parse(after);
  if (from?.kind === 'characters' && to?.kind === 'characters') {
    return charactersChange(from.of, to.of);
  }
  if (from?.kind === 'numeric' && to?.kind === 'numeric') {
    return numericChange(from.of, to.of);
  }

  // 3. A numeric type made an integer type: always a rewrite, and a loss by `numericToIntegerLoss`
  const loss = numericToIntegerLoss(before, after);
  if (loss !== null) return { rewrites: true, canLoseData: loss.rounds || loss.overflows };

  // 4. Anything else is not known
  return { rewrites: null, canLoseData: null };
}
