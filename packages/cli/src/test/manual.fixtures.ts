// Test only: the manual as the specs read it, the address of the findings page as this build links
// it, which the specs of the reports, the records and the commands expect in a development build's
// text, the footer's `Not checked:` line with its link (as of 2026-12-23), and the anchors of a
// page's headings, which `manual/links-docs.unit.spec.ts` and
// `pipeline/first-migrations-docs.unit.spec.ts` hold the CLI's links to (as of 2026-12-07)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { MANUAL_NOT_CHECKED_ANCHOR } from '../report/constants.ts';
import { VERSION } from '../version/version.ts';

/**
 * The findings page of the manual, at the ref of the version the specs run as, `0.0.0-dev`: the
 * address a development build's text and records link a finding's section from.
 */
export const FINDINGS_DOCS = manualPage(VERSION, MANUAL_PAGES.findings);

/**
 * The section of the how-it-works page that lists what is not checked, at the ref of the version
 * the specs run as, `0.0.0-dev` (as of 2026-12-23): the address the terminal's footer ends its
 * `Not checked:` line with.
 */
export const NOT_CHECKED_DOCS = manualPage(
  VERSION,
  MANUAL_PAGES.howItWorks,
  MANUAL_NOT_CHECKED_ANCHOR
);

/**
 * The footer's `Not checked:` line as a development build says it (as of 2026-12-23): four kinds
 * named, the other 25 counted, and the link to the section that lists them all.
 */
export const NOT_CHECKED_LINE = `Not checked: functions, triggers, views, grants and 25 other kinds: ${NOT_CHECKED_DOCS}`;

/** The manual's folder in the repository, `manual/cli`, as a path on disk. */
export const MANUAL_DIR = join(import.meta.dirname, '../../../../manual/cli');

// The anchor GitHub gives a heading: its text as it reads rendered (no code span's backticks, no
// emphasis marks, a link's text without its target), lower case, the punctuation taken out and a
// hyphen for each space. The manual check of `packages/verify` reads anchors the same way
function anchorOf(heading: string): string {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('`', '')
    .replace(/[*~]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replaceAll(' ', '-');
}

/**
 * The anchors of a page's headings, as GitHub makes them, read from its file in the manual's
 * folder. A line in a fenced code block is never a heading, so a `# comment` there gives none.
 *
 * @param page - The page's file name, such as `findings.md`.
 * @returns The anchors, one for each heading, in the page's order.
 */
export function manualAnchors(page: string): string[] {
  const headings: string[] = [];
  let fenced = false;
  for (const line of readFileSync(join(MANUAL_DIR, page), 'utf8').split('\n')) {
    // 1. A fence opens or closes a code block, whose lines are skipped
    if (/^ {0,3}(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;

    // 2. A heading's text, without a closing run of `#`
    const heading = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line)?.[1];
    if (heading !== undefined) headings.push(heading);
  }
  return headings.map(anchorOf);
}
