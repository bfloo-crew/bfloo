// The link a report gives to the page that tells how to accept a danger

import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { urlLink } from '../output/links.ts';
import type { Line } from '../output/types.ts';

/**
 * The line saying where accepting a danger is told (as of 2026-11-24): `How to accept a danger:
 * <the page's URL>`, the URL a link. The terminal's next step for dangers no entry accepts gives it
 * under the entries; the pull request comment has its own Markdown link to the same page.
 *
 * @returns The line.
 */
export function acceptedDangersLink(): Line {
  return ['How to accept a danger: ', urlLink(ACCEPTED_DANGERS_DOCS)];
}
