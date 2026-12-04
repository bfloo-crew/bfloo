// A drift check: the link a failed command's error gives when the base has no migrations yet
// (`FIRST_MIGRATIONS_DOCS`) goes to the page `MIGRATE_COMMAND_DOCS` names and to an anchor that is
// a heading of `manual/cli/migrate-command.md`, so a heading renamed or removed fails here (as of
// 2026-12-04)

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIRST_MIGRATIONS_DOCS, MIGRATE_COMMAND_DOCS } from './constants.ts';

// The page's path in the repository
const PAGE_PATH = join(import.meta.dirname, '../../../../manual/cli/migrate-command.md');

// The anchor GitHub gives a heading: its text in lower case with the punctuation taken out, a
// hyphen for each space
function anchorOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replaceAll(' ', '-');
}

describe('FIRST_MIGRATIONS_DOCS', () => {
  test('goes to the migrate command page, at an anchor', () => {
    expect(FIRST_MIGRATIONS_DOCS.startsWith(`${MIGRATE_COMMAND_DOCS}#`)).toBe(true);
  });

  test('has an anchor that is the heading of a section of the page', () => {
    const page = readFileSync(PAGE_PATH, 'utf8');
    const anchors = page
      .split('\n')
      .map((line) => /^#{1,6} (.+)$/.exec(line)?.[1])
      .filter((heading) => heading !== undefined)
      .map(anchorOf);

    expect(anchors).toContain(FIRST_MIGRATIONS_DOCS.slice(MIGRATE_COMMAND_DOCS.length + 1));
  });
});
