// A drift check: `manual/cli/how-it-works.md` names what a snapshot reads and what it does not
// read as the code's two lists do (`SNAPSHOT_CHECKED` and `SNAPSHOT_NOT_CHECKED`), and holds the two
// lines every report ends with, so a kind of thing added to or removed from a list is caught here

import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { plain } from '@bfloo/words';

import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import { checkedWords, notCheckedWords, replayedWords } from './scope-words.ts';

// The page's path in the repository
const PAGE_PATH = join(import.meta.dirname, '../../../../manual/cli/how-it-works.md');

// The page, read once the suite starts, so a missing page fails with its path
let page = '';

// The bullets of the list of what a snapshot reads, as one text
let reads = '';

// The bullets of the list of what a snapshot does not read, as one text
let doesNotRead = '';

// The bullets of the list that starts at a line, up to the first line that is no bullet or the
// bullet's continuation
function bulletsAfter(text: string, start: string): string {
  const lines = text.split('\n');
  const first = lines.findIndex((line) => line === start);
  if (first === -1) throw new Error(`The page has no line ${start}.`);
  const bullets: string[] = [];
  for (const line of lines.slice(first + 1)) {
    if (line === '' && bullets.length === 0) continue;
    if (!line.startsWith('- ') && !line.startsWith('  ')) break;
    bullets.push(line);
  }
  return bullets.join('\n');
}

// What the page also lists as unread, though the report's words leave it out: schemas, and the
// objects an extension created (a snapshot leaves both out by design)
const ALSO_LEFT_OUT = ['schemas', 'extension'];

// The singular of each word of the code's list whose page text may say it so
const SINGULAR: Record<string, string> = { indexes: 'index' };

// A regular expression's source that matches a word as the page may say it, plural or singular
function wordPattern(word: string): string {
  const singular = SINGULAR[word];
  return singular === undefined ? word : `${word}|${singular}`;
}

// Whether a text holds a word as a whole word, in any case
function names(text: string, word: string): boolean {
  return new RegExp(`\\b(?:${word})\\b`, 'i').test(text);
}

// The bullets of a list that name no kind of thing the code lists as unread, nor one it also
// leaves out, so an unrelated bullet is caught
function unknownBullets(list: string): string[] {
  const known = [...SNAPSHOT_NOT_CHECKED.map((item) => item.word), ...ALSO_LEFT_OUT];
  return list
    .split(/\n(?=- )/)
    .filter((bullet) => !known.some((word) => names(bullet, wordPattern(word))));
}

beforeAll(() => {
  page = readFileSync(PAGE_PATH, 'utf8');
  reads = bulletsAfter(
    page,
    "A snapshot is the structure of a database, read from PostgreSQL's catalogs, in memory:"
  );
  doesNotRead = bulletsAfter(page, 'A snapshot does not read:');
});

describe('manual/cli/how-it-works.md', () => {
  test.each(SNAPSHOT_CHECKED.map((item) => ({ word: item.word })))(
    'names $word among what a snapshot reads',
    ({ word }) => {
      expect(names(reads, wordPattern(word))).toBe(true);
    }
  );

  test.each(SNAPSHOT_NOT_CHECKED.map((item) => ({ word: item.word })))(
    'does not name $word among what a snapshot reads',
    ({ word }) => {
      expect(names(reads, word)).toBe(false);
    }
  );

  test.each(SNAPSHOT_NOT_CHECKED.map((item) => ({ word: item.word })))(
    'names $word among what a snapshot does not read',
    ({ word }) => {
      expect(names(doesNotRead, word)).toBe(true);
    }
  );

  test.each(SNAPSHOT_CHECKED.map((item) => ({ word: item.word })))(
    'does not name $word among what a snapshot does not read',
    ({ word }) => {
      expect(names(doesNotRead, word)).toBe(false);
    }
  );

  test('lists nothing as unread that the code does not, apart from what it also leaves out', () => {
    expect(unknownBullets(doesNotRead)).toEqual([]);
  });

  test('holds the two lines every report ends with, as the code words them', () => {
    expect(page).toContain(`\n${plain(checkedWords())}\n`);
    expect(page).toContain(`\n${plain(notCheckedWords())}\n`);
  });

  test('shows the line that names the PostgreSQL the migrations were replayed on, as the code words it, before them, a blank line apart', () => {
    const replayed = plain(replayedWords('16.16'));

    expect(page).toContain(`\n${replayed}\n\n${plain(checkedWords())}\n`);
    expect(page).toMatch(/`engine_version`/);
  });

  test('says the report states both lists, and where the record holds them', () => {
    expect(page).toMatch(/states both lists[\s\S]*`checked` and `not_checked`/);
  });
});
