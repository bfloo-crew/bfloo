// The review area's named settings: the record's format version, the comment's marker and size
// budget, the order severities are told in, which severities fail the check, and how many
// left-out tables the terminal lists

import type { FindingSeverity } from '../findings/types.ts';
import { MANUAL_FOLDER } from '../output/constants.ts';

/**
 * The version of the review record's format; a change to the record's shape raises it. The JSON's
 * keys are snake_case at version 1 (as of 2026-11-19); no record was published with camelCase.
 */
export const FORMAT_VERSION = 1;

/**
 * The first line of the pull request comment, an HTML comment GitHub does not show. A later run
 * finds the comment by it and edits that one instead of adding another.
 */
export const COMMENT_MARKER = '<!-- bfloo:review -->';

/**
 * The most characters the comment's body may hold. GitHub refuses a comment body over 65,536
 * characters, so the comment stops listing findings and changes here and says how many more there
 * are; the rest of the room is slack for what is counted by hand (as of 2026-11-12).
 */
export const COMMENT_MAX_CHARS = 60000;

/**
 * The characters kept back for each collapsed block (its tags, summary and intro line), so a list
 * cut to the budget still has room for the block around it.
 */
export const BLOCK_RESERVE_CHARS = 250;

/**
 * The most characters of a constraint's or index's definition a finding's sentence shows; a longer
 * one is cut and ends with an ellipsis, so one sentence cannot fill the record's sentence or a
 * partition row of the comment (as of 2026-11-22). The finding's facts and the review record keep
 * the whole definition.
 */
export const DEFINITION_MAX_CHARS = 300;

/**
 * The most left-out tables the terminal text of `review` and of `gate` lists, the same cut for
 * both though each words its lines its own way; the rest are counted, and all are in the record.
 */
export const SHOWN_LEFT_OUT = 20;

/**
 * The page that tells every finding code and the safe way to write each step, as it is on GitHub
 * until the manual has a site (as of 2026-11-21, built from `MANUAL_FOLDER`). A finding's own link
 * is this page and its code as the anchor (`findingDocs`).
 */
export const FINDINGS_DOCS = `${MANUAL_FOLDER}findings.md`;

/** The severities from the gravest to the lightest: the order the comment tells findings in. */
export const SEVERITIES: FindingSeverity[] = ['danger', 'warning', 'note'];

/**
 * The severities that fail the check. The owner decides later whether a warning fails it too: that
 * is this one list (as of 2026-11-12).
 */
export const FAILING_SEVERITIES: FindingSeverity[] = ['danger'];
