// `typeChangeFacts` on printed types: every fixed pair, each rule of the character and numeric
// families, and the pairs it can't say anything of

import { describe, expect, test } from 'bun:test';

import { numericToIntegerLoss, typeChangeFacts } from './type-changes.ts';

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
