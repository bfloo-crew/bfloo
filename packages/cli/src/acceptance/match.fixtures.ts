// Test only: the danger findings and the entries the matcher's, the entry text's and the accepting
// specs match to each other (`match.unit.spec.ts`, `entry-text.unit.spec.ts`,
// `report/accepting.unit.spec.ts`)

import type { Finding } from '../findings/types.ts';
import { found, foundEnum } from '../review/review.fixtures.ts';
import { DANGER_KEYS } from './constants.ts';
import type { AcceptedDanger, DangerCode } from './types.ts';

/**
 * One danger finding of every code a file can name, about `public.users`, with the facts the
 * rules give: the columns `nickname`, `age` and `id`, a type change from `integer` to `bigint`
 * (as a danger), and an enum type `status` that lost `ARCHIVED`.
 */
export const DANGERS: Record<DangerCode, Finding> = {
  'table-dropped': found('table-dropped', 'danger', null, { kind: 'table' }),
  'column-dropped': found('column-dropped', 'danger', 'nickname', { type: 'text' }),
  'column-replaced': found('column-replaced', 'danger', 'nickname', {
    before: 'text',
    after: 'text'
  }),
  'not-null-added': found('not-null-added', 'danger', 'age'),
  'type-changed': found('type-changed', 'danger', 'id', {
    before: 'integer',
    after: 'bigint',
    rewrites: true,
    canLoseData: true
  }),
  'type-changed-unknown': found('type-changed-unknown', 'danger', 'score', {
    before: 'point',
    after: 'box',
    rewrites: null,
    canLoseData: null
  }),
  'enum-label-removed': foundEnum('enum-label-removed', 'danger', { label: 'ARCHIVED' })
};

/**
 * The keys of an entry that accepts each of {@link DANGERS}, as the file writes them, in the order
 * of `DANGER_KEYS`.
 */
export const DANGER_VALUES: Record<DangerCode, Record<string, string>> = {
  'table-dropped': { schema: 'public', table: 'users' },
  'column-dropped': { schema: 'public', table: 'users', column: 'nickname' },
  'column-replaced': { schema: 'public', table: 'users', column: 'nickname' },
  'not-null-added': { schema: 'public', table: 'users', column: 'age' },
  'type-changed': {
    schema: 'public',
    table: 'users',
    column: 'id',
    from: 'integer',
    to: 'bigint'
  },
  'type-changed-unknown': {
    schema: 'public',
    table: 'users',
    column: 'score',
    from: 'point',
    to: 'box'
  },
  'enum-label-removed': { schema: 'public', enum: 'status', label: 'ARCHIVED' }
};

/**
 * Makes an entry of the file: the keys of its code as {@link DANGER_VALUES} gives them, changed by
 * `keys`, at a line, with a reason, and a database when given.
 *
 * @param code - The danger's code.
 * @param parts - What differs from the usual entry for the code.
 * @param parts.keys - Keys to replace; a key set to `undefined` is left out.
 * @param parts.database - The entry's `database`; left out: none.
 * @param parts.line - The entry's line; left out: 5.
 * @returns The entry.
 */
export function entryFor(
  code: DangerCode,
  parts: { keys?: Record<string, string | undefined>; database?: string; line?: number } = {}
): AcceptedDanger {
  const keys: Record<string, string> = {};
  const merged = { ...DANGER_VALUES[code], ...parts.keys };
  for (const key of DANGER_KEYS[code]) {
    const value = merged[key];
    if (value !== undefined) keys[key] = value;
  }
  return {
    code,
    keys,
    reason: 'Unused.',
    line: parts.line ?? 5,
    ...(parts.database === undefined ? {} : { database: parts.database })
  };
}
