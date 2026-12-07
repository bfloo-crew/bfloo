// The link a report gives to the page that tells how to accept a danger

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { urlLink } from '../output/links.ts';
import type { Line } from '../output/types.ts';

/**
 * The line saying where accepting a danger is told (as of 2026-11-24): `How to accept a danger:
 * <the page's URL>`, the URL a link, to the page of the manual at the record's own version (as of
 * 2026-12-07). The terminal's next step for dangers no entry accepts gives it under the entries;
 * the pull request comment has its own Markdown link to the same page.
 *
 * @param version - The version of bfloo that made the record (`ReviewRecord.bflooVersion`).
 * @returns The line.
 */
export function acceptedDangersLink(version: string): Line {
  return ['How to accept a danger: ', urlLink(manualPage(version, MANUAL_PAGES.acceptedDangers))];
}
