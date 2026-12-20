// `typeChangeFacts` on printed types: every fixed pair, each rule of the character and numeric
// families, and the pairs it can't say anything of; and `narrowingOf`, which says what a pair that
// can lose data narrows to (as of 2026-12-20)

import { describe, expect, test } from 'bun:test';

import {
  type Narrowing,
  narrowingOf,
  numericToIntegerLoss,
  typeChangeFacts
} from './type-changes.ts';

// What a change is found to do: `rewrites` and `canLoseData`, each a boolean or null for unknown
type Expected = [rewrites: boolean | null, canLoseData: boolean | null];

// Printed type pairs, as `format_type` writes them, each with the facts it must give. The first
// nine are the fixed pairs; the rest are the character rules, the numeric rules (a numeric type
// made an integer type included, at the edges of 4, 9 and 18 whole digits) and the unknown
const CASES: [before: string, after: string, expected: Expected][] = [
  ['smallint', 'integer', [true, false]],
  ['smallint', 'bigint', [true, false]],
  ['integer', 'bigint', [true, false]],
  ['integer', 'smallint', [true, true]],
  ['bigint', 'smallint', [true, true]],
  ['bigint', 'integer', [true, true]],
  ['integer', 'text', [true, false]],
  ['text', 'integer', [true, true]],
  ['real', 'double precision', [true, false]],
  ['character varying(10)', 'character varying(20)', [false, false]],
  ['character varying(20)', 'character varying(10)', [true, true]],
  ['character varying(10)', 'character varying', [false, false]],
  ['character varying', 'character varying(10)', [true, true]],
  ['character varying(10)', 'text', [false, false]],
  ['text', 'character varying', [false, false]],
  ['text', 'character varying(5)', [true, true]],
  ['numeric(10,2)', 'numeric(12,2)', [false, false]],
  ['numeric(10,2)', 'numeric', [false, false]],
  ['numeric', 'numeric(10,2)', [true, true]],
  ['numeric(10,2)', 'numeric(12,4)', [true, false]],
  ['numeric(10,2)', 'numeric(10,4)', [true, true]],
  ['numeric(10,2)', 'numeric(12,1)', [true, true]],
  ['numeric(10,2)', 'numeric(8,2)', [true, true]],
  ['text', 'date', [null, null]],
  ['integer', 'character varying(5)', [null, null]],
  ['numeric(10,2)', 'integer', [true, true]],
  ['numeric(10,2)', 'smallint', [true, true]],
  ['numeric(10,2)', 'bigint', [true, true]],
  ['numeric', 'integer', [true, true]],
  ['numeric', 'bigint', [true, true]],
  ['numeric(4,0)', 'smallint', [true, false]],
  ['numeric(5,0)', 'smallint', [true, true]],
  ['numeric(9,0)', 'integer', [true, false]],
  ['numeric(10,0)', 'integer', [true, true]],
  ['numeric(18,0)', 'bigint', [true, false]],
  ['numeric(19,0)', 'bigint', [true, true]],
  ['numeric(5,0)', 'bigint', [true, false]],
  ['numeric(6,2)', 'smallint', [true, true]],
  ['numeric(4,1)', 'integer', [true, true]],
  ['integer', 'numeric(10,2)', [null, null]],
  ['smallint', 'text', [null, null]],
  ['date', 'timestamp without time zone', [null, null]]
];

describe('typeChangeFacts', () => {
  test.each(CASES)('says what a change from %s to %s does', (before, after, expected) => {
    const [rewrites, canLoseData] = expected;

    expect(typeChangeFacts(before, after)).toEqual({ rewrites, canLoseData });
  });
});

// Printed type pairs for `numericToIntegerLoss` called directly, each with what it must give: a
// value rounded and a value out of range, or null when the pair is not numeric made an integer
const LOSS_CASES: [
  before: string,
  after: string,
  expected: { rounds: boolean; overflows: boolean } | null
][] = [
  ['numeric(10,2)', 'integer', { rounds: true, overflows: false }],
  ['numeric(5,0)', 'smallint', { rounds: false, overflows: true }],
  ['numeric(10,2)', 'smallint', { rounds: true, overflows: true }],
  ['numeric(5,0)', 'bigint', { rounds: false, overflows: false }],
  ['numeric', 'bigint', { rounds: true, overflows: true }],
  ['integer', 'bigint', null],
  ['numeric(10,2)', 'text', null]
];

describe('numericToIntegerLoss', () => {
  test.each(LOSS_CASES)(
    'says what a change from %s to %s does to a value',
    (before, after, expected) => {
      expect(numericToIntegerLoss(before, after)).toEqual(expected);
    }
  );
});

// The range of smallint, written as `narrowingOf` writes it
const SMALLINT = { type: 'smallint', min: '-32768', max: '32767' } as const;

// The range of integer, written as `narrowingOf` writes it
const INTEGER = { type: 'integer', min: '-2147483648', max: '2147483647' } as const;

// The range of bigint, written as `narrowingOf` writes it
const BIGINT = {
  type: 'bigint',
  min: '-9223372036854775808',
  max: '9223372036854775807'
} as const;

// Printed type pairs for `narrowingOf`, each with what it must give: a narrowing of each of its
// four kinds, `null` for a pair that only widens or that is not known, and a numeric type made an
// integer type whose digits always fit, which a `NaN` still fails
const NARROWING_CASES: [before: string, after: string, expected: Narrowing | null][] = [
  ['integer', 'smallint', { kind: 'range', ...SMALLINT, rounds: false }],
  ['bigint', 'smallint', { kind: 'range', ...SMALLINT, rounds: false }],
  ['bigint', 'integer', { kind: 'range', ...INTEGER, rounds: false }],
  ['smallint', 'integer', null],
  ['integer', 'bigint', null],
  ['text', 'integer', { kind: 'text', type: 'integer' }],
  ['integer', 'text', null],
  ['numeric(10,2)', 'smallint', { kind: 'range', ...SMALLINT, rounds: true }],
  ['numeric(10,2)', 'integer', { kind: 'range', ...INTEGER, rounds: true }],
  ['numeric', 'bigint', { kind: 'range', ...BIGINT, rounds: true }],
  ['numeric(4,0)', 'smallint', { kind: 'range', ...SMALLINT, rounds: true }],
  ['numeric(18,0)', 'bigint', { kind: 'range', ...BIGINT, rounds: true }],
  ['character varying(20)', 'character varying(10)', { kind: 'length', limit: 10 }],
  ['character varying', 'character varying(10)', { kind: 'length', limit: 10 }],
  ['text', 'character varying(5)', { kind: 'length', limit: 5 }],
  ['character varying(10)', 'character varying(20)', null],
  ['character varying(10)', 'character varying', null],
  ['character varying(10)', 'text', null],
  ['numeric', 'numeric(10,2)', { kind: 'digits', precision: 10, scale: 2 }],
  ['numeric(10,2)', 'numeric(8,2)', { kind: 'digits', precision: 8, scale: 2 }],
  ['numeric(10,2)', 'numeric(10,4)', { kind: 'digits', precision: 10, scale: 4 }],
  ['numeric(10,2)', 'numeric(12,1)', { kind: 'digits', precision: 12, scale: 1 }],
  ['numeric(10,2)', 'numeric(12,2)', null],
  ['numeric(10,2)', 'numeric(12,4)', null],
  ['numeric(10,2)', 'numeric', null],
  ['text', 'date', null],
  ['integer', 'numeric(10,2)', null],
  ['date', 'timestamp without time zone', null]
];

// The pairs the facts' own spec lists whose facts say a value can fail or change
const LOSING_PAIRS = CASES.filter(([, , [, canLoseData]]) => canLoseData === true).map(
  ([before, after]) => [before, after] as const
);

// The pairs that cannot lose data, none of them a narrowing but a numeric type made an integer
// type, which fails on a NaN whatever its digits
const KEEPING_PAIRS = CASES.filter(
  ([before, after, [, canLoseData]]) =>
    canLoseData !== true && numericToIntegerLoss(before, after) === null
).map(([before, after]) => [before, after] as const);

describe('narrowingOf', () => {
  test.each(NARROWING_CASES)(
    'says what a change from %s to %s narrows to',
    (before, after, expected) => {
      expect(narrowingOf(before, after)).toEqual(expected);
    }
  );

  test("has the facts' own spec list more than ten pairs that can lose data", () => {
    expect(LOSING_PAIRS.length).toBeGreaterThan(10);
  });

  test.each(LOSING_PAIRS)(
    'has a narrowing for %s to %s, which typeChangeFacts says can lose data',
    (before, after) => {
      expect(narrowingOf(before, after)).not.toBeNull();
    }
  );

  test.each(KEEPING_PAIRS)(
    'has no narrowing for %s to %s, which cannot lose data',
    (before, after) => {
      expect(narrowingOf(before, after)).toBeNull();
    }
  );
});
