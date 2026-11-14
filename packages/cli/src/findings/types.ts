// The shape of a finding: one destructive or risky step of a pull request's migrations, told from
// the diff's changes. Plain data only (strings, numbers, booleans, null, arrays and objects), as
// findings go into a review record; the words that tell a person about one are the output's job

import type { Change, EnumName, TableName } from '../diff/types.ts';

/**
 * What a finding about a table or a column is about, as a stable kebab-case code. A code never
 * changes meaning, so a record of past findings stays readable.
 */
export type TableFindingCode =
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
  | 'default-removed'
  | 'partition-detached'
  | 'partition-attached'
  | 'partition-bound-changed';

/** What a finding about an enum type is about, as a stable kebab-case code. */
export type EnumFindingCode =
  | 'enum-renamed'
  | 'enum-moved'
  | 'enum-label-removed'
  | 'enum-label-renamed'
  | 'enum-labels-reordered';

/** What a finding about a constraint is about, as a stable kebab-case code. */
export type ConstraintFindingCode =
  | 'constraint-added'
  | 'constraint-added-on-new-columns'
  | 'constraint-added-not-valid'
  | 'constraint-validated'
  | 'constraint-not-valid'
  | 'constraint-replaced'
  | 'constraint-retyped'
  | 'constraint-deferral-changed'
  | 'constraint-made-again'
  | 'constraint-removed';

/** What a finding about an index is about, as a stable kebab-case code. */
export type IndexFindingCode =
  | 'unique-index-added'
  | 'index-added'
  | 'index-invalid'
  | 'unique-index-removed'
  | 'index-removed'
  | 'index-replaced';

/**
 * What a finding is about: a code of a finding about a table, an enum type, a constraint or an
 * index.
 */
export type FindingCode =
  TableFindingCode | EnumFindingCode | ConstraintFindingCode | IndexFindingCode;

/**
 * How much a finding matters: `danger` when data is lost or the deploy can fail, `warning` when
 * the step can lock a table or break code that is still running, `note` when it is worth a look.
 */
export type FindingSeverity = 'danger' | 'warning' | 'note';

/** The facts behind a finding, each a plain value; which keys a code has is in `rules.ts`. */
export type FindingFacts = Record<string, string | number | boolean | null>;

/** What every finding has, whatever it is about. */
interface FindingBase {
  /** How much it matters. */
  severity: FindingSeverity;
  /** The changes it comes from, in the diff's order: one, or two for a replaced column. */
  changes: Change[];
  /** The facts behind it, such as the type before and after. */
  facts: FindingFacts;
}

/** One destructive or risky step of a pull request's migrations, about a table or a column. */
export interface TableFinding extends FindingBase {
  /** What the finding is about. */
  code: TableFindingCode;
  /** The table, by its later name (its earlier for a dropped one). */
  table: TableName;
  /** The column it is about; `null` for a finding about the table itself. */
  column: string | null;
}

/**
 * One risky step of a pull request's migrations, about an enum type or one of its labels (the
 * label is in the facts). It has an `enumType` and no `table`.
 */
export interface EnumFinding extends FindingBase {
  /** What the finding is about. */
  code: EnumFindingCode;
  /** The enum type, by its later name. */
  enumType: EnumName;
}

/**
 * One risky step of a pull request's migrations, about a constraint of a table kept in both
 * snapshots. It has a `table` and a `constraint`, and no `column`.
 */
export interface ConstraintFinding extends FindingBase {
  /** What the finding is about. */
  code: ConstraintFindingCode;
  /** The table, by its later name. */
  table: TableName;
  /**
   * The constraint's name (its later name for one renamed, made again or changed, its earlier if
   * removed).
   */
  constraint: string;
}

/**
 * One risky step of a pull request's migrations, about an index of a table kept in both
 * snapshots. It has a `table` and an `index`, and no `column`.
 */
export interface IndexFinding extends FindingBase {
  /** What the finding is about. */
  code: IndexFindingCode;
  /** The table, by its later name. */
  table: TableName;
  /** The index's name (its later name for one changed, its earlier if removed). */
  index: string;
}

/**
 * One destructive or risky step of a pull request's migrations: a `TableFinding` (it has a `table`
 * and a `column`; a partition's has a `null` column), an `EnumFinding` (it has an `enumType` and
 * no `table`), a `ConstraintFinding` (a `table` and a `constraint`) or an `IndexFinding` (a
 * `table` and an `index`), told apart by `'enumType' in finding`, `'constraint' in finding` and
 * `'index' in finding`.
 */
export type Finding = TableFinding | EnumFinding | ConstraintFinding | IndexFinding;
