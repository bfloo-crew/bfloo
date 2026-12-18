// The shape of a finding: one destructive or risky step of a pull request's migrations, told from
// the diff's changes. Plain data only (strings, numbers, booleans, null, arrays and objects), as
// findings go into a review record; the words that tell a person about one are the output's job

import type { Change, EnumName, TableName } from '../diff/types.ts';
import type { FINDINGS } from './registry.ts';

/**
 * How much a finding matters: `danger` when data is lost or the deploy can fail, `warning` when
 * the step can lock a table or break code that is still running, `note` when it is worth a look.
 */
export type FindingSeverity = 'danger' | 'warning' | 'note';

/** One row of the table of findings (`registry.ts`): what a code is about and how much it is. */
export interface FindingRow {
  /** What the finding is about: a table or column, an enum type, a constraint or an index. */
  about: 'table' | 'enum' | 'constraint' | 'index';
  /**
   * Its severity whatever its facts; `depends` where the facts decide, by a function of
   * `severity.ts`.
   */
  severity: FindingSeverity | 'depends';
  /** Whether it is a danger, or can be: a file of accepted dangers can name only these. */
  danger: boolean;
}

// The table of findings, as the one source of the codes and what is true of each
type Findings = typeof FINDINGS;

// The codes of the table whose row says `about`, so each group of codes is read from it
type CodesAbout<About extends FindingRow['about']> = {
  [Code in keyof Findings]: Findings[Code]['about'] extends About ? Code : never;
}[keyof Findings];

/**
 * What a finding is about: a code of a finding about a table, an enum type, a constraint or an
 * index, read from the table of `registry.ts` (`FINDINGS`), as a stable kebab-case code. A code
 * never changes meaning, so a record of past findings stays readable.
 */
export type FindingCode = keyof Findings;

/** What a finding about a table or a column is about, as a stable kebab-case code. */
export type TableFindingCode = CodesAbout<'table'>;

/** What a finding about an enum type is about, as a stable kebab-case code. */
export type EnumFindingCode = CodesAbout<'enum'>;

/** What a finding about a constraint is about, as a stable kebab-case code. */
export type ConstraintFindingCode = CodesAbout<'constraint'>;

/** What a finding about an index is about, as a stable kebab-case code. */
export type IndexFindingCode = CodesAbout<'index'>;

/**
 * The finding codes that are dangers, or can be, the only ones a file of accepted dangers can
 * name: the codes of `registry.ts` whose row says `danger: true`. `acceptance/constants.ts` holds
 * the keys each one takes, and is typed by this, so a danger added to the table without its keys
 * does not compile.
 */
export type DangerCode = {
  [Code in keyof Findings]: Findings[Code]['danger'] extends true ? Code : never;
}[keyof Findings];

/**
 * The finding codes whose severity depends on the facts (`severity: 'depends'` in the table),
 * each decided by a function of `severity.ts`.
 */
export type DependentCode = {
  [Code in keyof Findings]: Findings[Code]['severity'] extends 'depends' ? Code : never;
}[keyof Findings];

/** The facts behind a finding, each a plain value; which keys a code has is in `rules.ts`. */
export type FindingFacts = Record<string, string | number | boolean | null>;

/** What every finding has, whatever it is about. */
interface FindingBase {
  /** How much it matters. */
  severity: FindingSeverity;
  /**
   * The changes it comes from, in the diff's order: one, or two for a replaced column. A table
   * or column dropped also holds the constraint and index removals PostgreSQL makes with the drop
   * (`isDroppedWith`), which tell no finding of their own (as of 2026-11-30).
   */
  changes: Change[];
  /** The facts behind it, such as the type before and after. */
  facts: FindingFacts;
  /**
   * The partitions whose findings only repeat this one and were folded into it (`foldPartitions`,
   * as of 2026-12-18), at any depth, ordered by schema then name in byte order; empty for a
   * finding that covers none.
   */
  partitions: TableName[];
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
