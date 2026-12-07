// The link a report gives to the page that tells every finding

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { urlLink } from '../output/links.ts';
import type { Line } from '../output/types.ts';

/**
 * The line saying where each finding is told: `What each finding means: <the page's URL>`, the URL
 * a link, to the page of the manual at the record's own version (as of 2026-12-07).
 *
 * @param version - The version of bfloo that made the record (`ReviewRecord.bflooVersion`).
 * @returns The line.
 */
export function findingsLink(version: string): Line {
  return ['What each finding means: ', urlLink(manualPage(version, MANUAL_PAGES.findings))];
}
