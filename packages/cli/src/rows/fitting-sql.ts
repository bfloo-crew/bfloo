// The two tests of a value a narrower type does not fit (as of 2026-12-20): the one that fails the
// migration, and the one that changes the value without failing. Pure. Each was held against the
// real `ALTER TABLE … ALTER COLUMN … TYPE` on PostgreSQL 15 to 18 (`count.integration.spec.ts`),
// and is written for a read that runs under the pinned search path (`PIN_SEARCH_PATH`), so every
// function resolves in `pg_catalog`

import type { Narrowing } from '../findings/type-changes.ts';
import { quoteIdent } from '../lib/sql-names.ts';

// The exact value 10^`exponent` as a decimal literal: `1` and zeros, or `0.` and zeros before `1`
// for a negative power (a scale above the precision). Never `10 ^ n`, which is double precision and
// itself fails from `numeric(309,0)` up
function powerOfTen(exponent: number): string {
  if (exponent >= 0) return `1${'0'.repeat(exponent)}`;
  return `0.${'0'.repeat(-exponent - 1)}1`;
}

/**
 * Says whether a pair of types can change a value without failing on it, which `changesTest` then
 * tests (as of 2026-12-20): a `numeric` value rounded to a whole number or to fewer decimals, and
 * trailing spaces cut. An integer type made narrower and text made an integer change nothing.
 *
 * @param narrowing - What the pair narrows to.
 * @returns `true` when a row can change without failing.
 */
export function canChange(narrowing: Narrowing): boolean {
  if (narrowing.kind === 'range') return narrowing.rounds;
  return narrowing.kind !== 'text';
}

/**
 * Writes the test of the rows whose value the new type cannot hold, on which the migration fails:
 *
 * | The pair                      | The test                                                         |
 * | ----------------------------- | ---------------------------------------------------------------- |
 * | an integer type to a narrower | `v NOT BETWEEN <min> AND <max>`                                  |
 * | `numeric` to an integer type  | `round(v) NOT BETWEEN <min> AND <max>`                           |
 * | `text` to `integer`           | `NOT pg_input_is_valid(v, 'integer')`                            |
 * | a shorter length              | `char_length(rtrim(v, ' ')) > <limit>`                           |
 * | `numeric(p,s)`                | `v <> 'NaN' AND abs(round(v, s)) >= <10 to the power p - s>`     |
 *
 * A `NaN` and the infinities sort outside any range, so the test of a `numeric` made an integer
 * type fails on them. A length cuts plain trailing spaces only, never a tab or a no-break space, so
 * only the spaces are trimmed before the length is measured. A `NaN` fits a `numeric(p,s)` and fits
 * none of the integer types. A NULL passes none of them: the test is NULL for it.
 *
 * @param narrowing - What the pair narrows to.
 * @param column - The column by the name the target has, unquoted.
 * @returns A boolean expression of the column, without a closing `;`.
 */
export function failsTest(narrowing: Narrowing, column: string): string {
  const value = quoteIdent(column);

  // 1. An integer type: the value, rounded first when it is a numeric one, outside the range
  if (narrowing.kind === 'range') {
    const rounded = narrowing.rounds ? `round(${value})` : value;
    return `${rounded} NOT BETWEEN ${narrowing.min} AND ${narrowing.max}`;
  }

  // 2. A text made an integer, and a length: the text the server cannot read, the one too long
  if (narrowing.kind === 'text') return `NOT pg_input_is_valid(${value}, 'integer')`;
  if (narrowing.kind === 'length') return `char_length(rtrim(${value}, ' ')) > ${narrowing.limit}`;

  // 3. Fewer digits: the rounded value reaches the bound, which a NaN never does
  const bound = powerOfTen(narrowing.precision - narrowing.scale);
  return `${value} <> 'NaN' AND abs(round(${value}, ${narrowing.scale})) >= ${bound}`;
}

/**
 * Writes the test of the rows the migration changes without failing on them (rounded, or with
 * trailing spaces cut), and never one that fails (`failsTest`):
 *
 * | The pair                     | The test                                              |
 * | ---------------------------- | ----------------------------------------------------- |
 * | `numeric` to an integer type | `v <> round(v)`                                       |
 * | a shorter length             | `char_length(v) > <limit>`                            |
 * | `numeric(p,s)`               | `v <> round(v, s)`                                    |
 *
 * @param narrowing - What the pair narrows to.
 * @param column - The column by the name the target has, unquoted.
 * @returns A boolean expression of the column, without a closing `;`; `null` for a pair that
 * changes nothing (`canChange`).
 */
export function changesTest(narrowing: Narrowing, column: string): string | null {
  // 1. A pair that changes no value has no test
  if (!canChange(narrowing)) return null;

  // 2. The rows the value of which the migration alters, unless it fails on them
  const value = quoteIdent(column);
  let changed = `${value} <> round(${value})`;
  if (narrowing.kind === 'length') changed = `char_length(${value}) > ${narrowing.limit}`;
  if (narrowing.kind === 'digits') changed = `${value} <> round(${value}, ${narrowing.scale})`;
  return `(${changed}) AND NOT (${failsTest(narrowing, column)})`;
}
