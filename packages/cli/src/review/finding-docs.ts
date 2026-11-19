// The link from a finding to its section of the findings page

import type { FindingCode } from '../findings/types.ts';
import { FINDINGS_DOCS } from './constants.ts';

/**
 * The link to the section of the findings page that tells one finding code. The page's headings
 * are the codes, so the anchor is the code itself.
 *
 * @param code - The finding's code.
 * @returns The page's URL and `#` and the code, such as `.../manual/cli/findings.md#column-dropped`.
 */
export function findingDocs(code: FindingCode): string {
  return `${FINDINGS_DOCS}#${code}`;
}
