// `mergedMigrationsLines` and `mergedMigrationsClause`: the block and the verdict's clause of the
// merged migrations a head removed or edited, for one, several and more than are shown, in a review
// and in a gate (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { mergedMigrationsClause, mergedMigrationsLines } from './merged-migrations.ts';

// The two lists of a run, each empty when left out
function touched(migrationsRemoved: string[], migrationsEdited: string[] = []) {
  return { migrationsRemoved, migrationsEdited };
}

// The paths of this many migrations
function paths(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `db/migrations/${index + 10}_step.sql`);
}

// The block as a pipe shows it, line by line
function shown(...args: Parameters<typeof mergedMigrationsLines>): string[] {
  return render(mergedMigrationsLines(...args), 0)
    .trimEnd()
    .split('\n');
}

describe('mergedMigrationsLines', () => {
  test('says nothing when no merged migration was removed or edited', () => {
    expect(mergedMigrationsLines(touched([]), 'main', 'review')).toEqual([]);
  });

  test('names one removed, says what a database keeps and how to undo it', () => {
    expect(
      shown(touched(['db/migrations/20260105120000_drop_phone.sql']), 'main', 'review')
    ).toEqual([
      '⚠ 1 migration that main has is removed here',
      '    db/migrations/20260105120000_drop_phone.sql',
      '  A database that ran it keeps what it did. To undo it, add a new migration.'
    ]);
  });

  test('names several edited in the plural', () => {
    expect(shown(touched([], paths(2)), 'main', 'review')).toEqual([
      '⚠ 2 migrations that main has are edited here',
      '    db/migrations/10_step.sql',
      '    db/migrations/11_step.sql',
      '  A database that ran them does not run them again. To change what one did, add a new migration.'
    ]);
  });

  test('ends a gate’s warning with what the next gate can say, in each of its two blocks', () => {
    expect(shown(touched(paths(1), paths(1)), 'deployed-production', 'gate')).toEqual([
      '⚠ 1 migration that deployed-production has is removed here',
      '    db/migrations/10_step.sql',
      '  A database that ran it keeps what it did. To undo it, add a new migration. The next gate can then report drift.',
      '',
      '⚠ 1 migration that deployed-production has is edited here',
      '    db/migrations/10_step.sql',
      '  A database that ran it does not run it again. To change what it did, add a new migration. The next gate can then report drift.'
    ]);
  });

  test('lists ten whole, and of more the first ten with how many are left', () => {
    const ten = shown(touched(paths(10)), 'main', 'review');
    const many = shown(touched(paths(24)), 'main', 'review');

    expect(ten).toHaveLength(12);
    expect(many).toHaveLength(13);
    expect(many.slice(10, 12)).toEqual(['    db/migrations/19_step.sql', '    and 14 more']);
  });

  test('keeps a path with a line break in it on one line', () => {
    expect(shown(touched(['migrations/001_a\nb.sql']), 'main', 'review')).toHaveLength(3);
  });
});

describe('mergedMigrationsClause', () => {
  test.each([
    { removed: 0, edited: 0, clause: '' },
    { removed: 1, edited: 0, clause: '; 1 merged migration removed' },
    { removed: 0, edited: 3, clause: '; 3 merged migrations edited' },
    { removed: 1, edited: 2, clause: '; 1 merged migration removed and 2 edited' }
  ])('says $removed removed and $edited edited as "$clause"', ({ removed, edited, clause }) => {
    expect(mergedMigrationsClause(touched(paths(removed), paths(edited)))).toBe(clause);
  });
});
