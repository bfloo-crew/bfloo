// A drift check: the link a failed command's error gives when the base has no migrations yet
// (`FIRST_MIGRATIONS_DOCS`) goes to the page `MIGRATE_COMMAND_DOCS` names and to an anchor that is
// a heading of `manual/cli/migrate-command.md`, so a heading renamed or removed fails here (as of
// 2026-12-04)

import { describe, expect, test } from 'bun:test';

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualAnchors } from '../test/manual.fixtures.ts';
import { FIRST_MIGRATIONS_DOCS, MIGRATE_COMMAND_DOCS } from './constants.ts';

describe('FIRST_MIGRATIONS_DOCS', () => {
  test('goes to the migrate command page, at an anchor', () => {
    expect(FIRST_MIGRATIONS_DOCS.startsWith(`${MIGRATE_COMMAND_DOCS}#`)).toBe(true);
  });

  test('has an anchor that is the heading of a section of the page', () => {
    expect(manualAnchors(MANUAL_PAGES.migrateCommand)).toContain(
      FIRST_MIGRATIONS_DOCS.slice(MIGRATE_COMMAND_DOCS.length + 1)
    );
  });
});
