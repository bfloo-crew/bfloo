// A drift check: every link the CLI can give leads to a file and an anchor of the manual that exist
// at this commit: each page of `MANUAL_PAGES`, the page of each command, the anchor of each finding
// code in the findings page, the anchor of the first-migrations error, the anchor of the footer's
// `Not checked:` line (as of 2026-12-23) and the anchor of the steps for a changed Bun (as of
// 2026-12-28). A release links its own tag, where a page missing stays missing for good, so a page
// or a heading renamed fails here

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { COMMANDS } from '../commands/registry.ts';
import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import type { FindingCode } from '../findings/types.ts';
import { CHANGED_BUN_DOCS } from '../licences/constants.ts';
import { FIRST_MIGRATIONS_DOCS } from '../pipeline/constants.ts';
import { MANUAL_NOT_CHECKED_ANCHOR } from '../report/constants.ts';
import { findingDocs } from '../review/finding-docs.ts';
import { MANUAL_DIR, manualAnchors } from '../test/manual.fixtures.ts';
import { MANUAL_PAGES } from './constants.ts';

describe('the manual’s links', () => {
  test.each(Object.entries(MANUAL_PAGES).map(([name, page]) => ({ name, page })))(
    'reach a page that exists for the $name page',
    ({ page }) => {
      expect(existsSync(join(MANUAL_DIR, page))).toBe(true);
    }
  );

  test.each([...COMMANDS.keys()].map((name) => ({ name })))(
    'reach a page that exists for the command $name',
    ({ name }) => {
      expect(existsSync(join(MANUAL_DIR, `${name}.md`))).toBe(true);
    }
  );

  test('reach a section of the findings page for every finding code', () => {
    const anchors = manualAnchors(MANUAL_PAGES.findings);
    const anchorOfCode = (code: FindingCode): string =>
      findingDocs(code, '0.1.0').split('#')[1] ?? '';

    expect(FINDING_CODES.length).toBeGreaterThan(0);
    expect(FINDING_CODES.filter((code) => !anchors.includes(anchorOfCode(code)))).toEqual([]);
  });

  test('reach the section of the first-migrations error in the migrate command page', () => {
    const anchor = FIRST_MIGRATIONS_DOCS.split('#')[1] ?? '';

    expect(anchor).not.toBe('');
    expect(manualAnchors(MANUAL_PAGES.migrateCommand)).toContain(anchor);
  });

  test('reach the section of the how-it-works page that lists what is not checked', () => {
    expect(manualAnchors(MANUAL_PAGES.howItWorks)).toContain(MANUAL_NOT_CHECKED_ANCHOR);
  });

  test('reach the section of the licenses page on running bfloo with a changed Bun', () => {
    const anchor = CHANGED_BUN_DOCS.split('#')[1] ?? '';

    expect(anchor).not.toBe('');
    expect(manualAnchors(MANUAL_PAGES.licenses)).toContain(anchor);
  });
});
