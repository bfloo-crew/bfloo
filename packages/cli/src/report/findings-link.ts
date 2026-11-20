// The link a report gives to the page that tells every finding

import { urlLink } from '../output/links.ts';
import type { Line } from '../output/types.ts';
import { FINDINGS_DOCS } from '../review/constants.ts';

/**
 * The line saying where each finding is told: `What each finding means: <the page's URL>`, the URL
 * a link.
 *
 * @returns The line.
 */
export function findingsLink(): Line {
  return ['What each finding means: ', urlLink(FINDINGS_DOCS)];
}
