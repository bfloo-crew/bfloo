// The review area's named settings: the record's format version, how long a definition a finding's
// sentence shows, the page a finding links to, and which severities fail the check (as of
// 2026-11-23, what only shows a record is `report/constants.ts`'s)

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
 * The severities that fail the check. The owner decides later whether a warning fails it too: that
 * is this one list (as of 2026-11-12).
 */
export const FAILING_SEVERITIES: FindingSeverity[] = ['danger'];
