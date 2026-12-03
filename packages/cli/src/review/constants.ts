// The review area's named settings: the record's format version, how long a definition a finding's
// sentence shows, the page a finding links to, which severities fail the check (as of
// 2026-11-23, what only shows a record is `report/constants.ts`'s), and what the SQL of the changes
// is ordered and worded by (as of 2026-11-30)

import type { FindingSeverity } from '../findings/types.ts';
import { MANUAL_FOLDER } from '../manual/constants.ts';

/**
 * The version of the review record's format; a change to the record's shape raises it. The JSON's
 * keys are snake_case at version 1 (as of 2026-11-19); no record was published with camelCase.
 */
export const FORMAT_VERSION = 1;

/**
 * The most characters of a constraint's or index's definition a finding's sentence shows; a longer
 * one is cut and ends with an ellipsis, so one sentence cannot fill the record's sentence or a
 * partition row of the comment (as of 2026-11-22). The finding's facts and the review record keep
 * the whole definition.
 */
export const DEFINITION_MAX_CHARS = 300;

/**
 * The page that tells every finding code and the safe way to write each step, as it is on GitHub
 * until the manual has a site (as of 2026-11-21, built from `MANUAL_FOLDER`). A finding's own link
 * is this page and its code as the anchor (`findingDocs`).
 */
export const FINDINGS_DOCS = `${MANUAL_FOLDER}findings.md`;

/**
 * The severities that fail the check. A maintainer decides later whether a warning fails it too:
 * that is this one list (as of 2026-11-12).
 */
export const FAILING_SEVERITIES: FindingSeverity[] = ['danger'];

/**
 * What a comment line says before the reason, where a change cannot be written as SQL: such a
 * change gets this line and no statement, never a wrong one (as of 2026-11-30).
 */
export const CANNOT_WRITE = '-- the Bfloo CLI cannot write this change as SQL: ';

/**
 * The comment line of a column change on a partition that stays attached to its parent: the
 * parent's change of the column makes it there too, so a statement of its own would fail (as of
 * 2026-11-30).
 */
export const INHERITED_COLUMN =
  "-- no statement: the column is the partitioned table's, and the change of the partitioned table makes it on this partition too";

/**
 * The comment line of a constraint change on a partition that stays attached to its parent: the
 * constraint is the parent's (a check, which a partition receives from it), so the parent's change
 * makes it there too and a statement of its own would fail (as of 2026-11-30).
 */
export const INHERITED_CONSTRAINT =
  "-- no statement: the constraint is the partitioned table's, and the change of the partitioned table makes it on this partition too";

/**
 * The PostgreSQL major the SQL is written for when the replay's version names none, the oldest the
 * Bfloo CLI supports, so every statement it writes runs on every supported major (as of
 * 2026-11-30).
 */
export const SQL_FALLBACK_MAJOR = 15;

/**
 * The first PostgreSQL major with `ALTER COLUMN ... SET EXPRESSION AS`, which changes a stored
 * generated column's expression in place; before it the column is dropped and added again (as of
 * 2026-11-30).
 */
export const SET_EXPRESSION_MAJOR = 17;

/**
 * The rank of a foreign key dropped within its phase (`SQL_PHASES.dropConstraint`): before every
 * other constraint and index, which a foreign key can depend on (as of 2026-11-30).
 */
export const FOREIGN_KEY_DROP_RANK = 0;

/**
 * The rank of any other constraint or index dropped, after the foreign keys (as of 2026-11-30).
 */
export const KEY_DROP_RANK = 1;

/**
 * The phases the statements of the changes run in, lowest first (as of 2026-11-30): what PostgreSQL
 * needs before what comes next. A rename comes before everything that names the object by its later
 * name; a constraint or an index is dropped before the table or column it covers and the table that
 * is referred to; an enum type is made before a column uses it and dropped after the last that did;
 * a table is made before the keys that point at it, and a foreign key last, after every table,
 * column and key it needs. The writers (`table-sql.ts`, `column-sql.ts`, `constraint-sql.ts` and
 * `enum-sql.ts`) give each statement its phase, and `sql-script.ts` sorts by it.
 */
export const SQL_PHASES = {
  /** An enum type renamed or moved to another schema. */
  renameType: 1,
  /** A table renamed or moved to another schema. */
  renameTable: 2,
  /** A column, a constraint or an index renamed. */
  renameObject: 3,
  /** A partition detached from its parent. */
  detach: 4,
  /** A constraint or an index dropped. */
  dropConstraint: 5,
  /** A table dropped. */
  dropTable: 6,
  /** An enum type made, or a label added to one or renamed. */
  createType: 7,
  /** An enum type made again, as PostgreSQL has no way to drop a label or reorder them. */
  rebuildType: 8,
  /** A table made. */
  createTable: 9,
  /** A column added, dropped or changed. */
  alterColumn: 10,
  /** A table attached as a partition. */
  attach: 11,
  /** A constraint or an index added or changed, but a foreign key. */
  addConstraint: 12,
  /** A foreign key added or changed. */
  addForeignKey: 13,
  /** An enum type dropped, or the old type of one made again, after the columns that used it. */
  dropType: 14
} as const;
