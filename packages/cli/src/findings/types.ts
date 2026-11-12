// The shape of a finding: one destructive or risky step of a pull request's migrations, told from
// the diff's changes. Plain data only (strings, numbers, booleans, null, arrays and objects), as
// findings go into a review record; the words that tell a person about one are the output's job

import type { Change, TableName } from '../diff/types.ts';

/**
 * What a finding is about, as a stable kebab-case code. A code never changes meaning, so a record
 * of past findings stays readable.
 */
export type FindingCode =
  | 'table-dropped'
  | 'column-dropped'
  | 'column-replaced'
  | 'not-null-added'
  | 'type-changed'
  | 'type-changed-unknown'
  | 'table-renamed'
  | 'table-moved'
  | 'column-renamed'
  | 'identity-added'
  | 'identity-removed'
  | 'generated-added'
  | 'generated-removed'
  | 'default-removed';

/**
 * How much a finding matters: `danger` when data is lost or the deploy can fail, `warning` when
 * the step can lock a table or break code that is still running, `note` when it is worth a look.
 */
export type FindingSeverity = 'danger' | 'warning' | 'note';

/** The facts behind a finding, each a plain value; which keys a code has is in `rules.ts`. */
export type FindingFacts = Record<string, string | number | boolean | null>;

/** One destructive or risky step of a pull request's migrations. */
export interface Finding {
  /** What the finding is about. */
  code: FindingCode;
  /** How much it matters. */
  severity: FindingSeverity;
  /** The table, by its later name (its earlier for a dropped one). */
  table: TableName;
  /** The column it is about; `null` for a finding about the table itself. */
  column: string | null;
  /** The changes it comes from, in the diff's order: one, or two for a replaced column. */
  changes: Change[];
  /** The facts behind it, such as the type before and after. */
  facts: FindingFacts;
}
