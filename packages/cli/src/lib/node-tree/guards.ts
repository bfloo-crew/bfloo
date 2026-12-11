// What a normalized value is, told at run time: a list or an object with named keys (as of
// 2026-12-11)

import type { Normalized, NormalizedRecord } from './types.ts';

/**
 * Whether a normalized value is a list.
 *
 * @param value - A normalized value, or `undefined` for a key it lacks.
 * @returns `true` for a list, which narrows the value to one.
 */
export function isList(value: Normalized | undefined): value is readonly Normalized[] {
  return Array.isArray(value);
}

/**
 * Whether a normalized value is an object with named keys (a node's `{ tag, fields }`, an
 * identity), neither a list nor `null`.
 *
 * @param value - A normalized value, or `undefined` for a key it lacks.
 * @returns `true` for an object, which narrows the value to one.
 */
export function isRecord(value: Normalized | undefined): value is NormalizedRecord {
  return typeof value === 'object' && value !== null && !isList(value);
}
