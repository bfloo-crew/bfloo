// The link from a finding to its section of the findings page

import type { FindingCode } from '../findings/types.ts';
import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';

/**
 * The link to the section of the findings page that tells one finding code. The page's headings
 * are the codes, so the anchor is the code itself. The page is the manual's at the version that
 * made the record, so a record keeps opening the page of the release that wrote it (as of
 * 2026-12-07).
 *
 * @param code - The finding's code.
 * @param version - The version of bfloo that made the record (`ReviewRecord.bflooVersion`).
 * @returns The page's URL and `#` and the code, such as
 * `.../blob/v0.1.0/manual/cli/findings.md#column-dropped`.
 */
export function findingDocs(code: FindingCode, version: string): string {
  return manualPage(version, MANUAL_PAGES.findings, code);
}
