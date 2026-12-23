// A drift check: every hand-written copy of the snapshot's two lists (`SNAPSHOT_CHECKED` and
// `SNAPSHOT_NOT_CHECKED`) in the user manual, in each page of `manual/cli/`, is held to the code:
// the `Checked:` and `Not checked:` lines of a terminal example, the `#### Checked` and `####
// Not checked` lists of a comment example, the `checked` and `not_checked` arrays of a record,
// and the table of `how-it-works.md`. A kind of thing added to, moved in or removed from a list
// is caught here, and a failure names the page and the line

import { beforeAll, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { plain } from '@bfloo/words';

import { MANUAL_PAGES } from '../manual/constants.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import type { SnapshotScopeItem } from '../snapshot/types.ts';
import { MANUAL_NOT_CHECKED_ANCHOR } from './constants.ts';
import { checkedWords, notCheckedWords, replayedWords } from './scope-words.ts';

// The folder of the manual's pages
const MANUAL_DIR = join(import.meta.dirname, '../../../../manual/cli');

// The page that holds the table of both lists
const TABLE_PAGE = 'how-it-works.md';

// One page of the manual: its file name and its lines
interface Page {
  name: string;
  lines: string[];
}

// What a check found in the pages: how many copies it read, and what is wrong with them, each as
// `page:line: what`
interface Found {
  copies: number;
  problems: string[];
}

// Every page of the manual, read once the suite starts, so a page added later is held too
let pages: Page[] = [];

// The text of the page that holds the table
let tablePageText = '';

// Reads every page of the manual, by file name
function readPages(): Page[] {
  return readdirSync(MANUAL_DIR)
    .filter((file) => file.endsWith('.md'))
    .sort()
    .map((file) => ({
      name: file,
      lines: readFileSync(join(MANUAL_DIR, file), 'utf8').split('\n')
    }));
}

// A place in a page, as `page:line` (the line counts from 1)
function place(page: Page, index: number): string {
  return `${page.name}:${index + 1}`;
}

// The expected lines of a list's bullets, as the comment says them: `- tables: plain and ...`
function bulletLines(items: readonly SnapshotScopeItem[]): string[] {
  return items.map((item) => `- ${item.word}: ${item.covers}`);
}

// Compares what a copy lists with what the code lists, in order; a difference is one problem told
// with its place
function differences(at: string, label: string, found: string[], expected: string[]): string[] {
  // 1. The same items in the same order are no problem
  if (found.join('\n') === expected.join('\n')) return [];

  // 2. Otherwise one problem that says what is missing, what is extra, or that the order differs
  const missing = expected.filter((item) => !found.includes(item));
  const extra = found.filter((item) => !expected.includes(item));
  const how =
    missing.length === 0 && extra.length === 0
      ? 'the same items in another order'
      : `missing [${missing.join(' | ')}], extra [${extra.join(' | ')}]`;
  return [`${at}: ${label} differs from the code: ${how}`];
}

// Whether a terminal example's line is the code's `Not checked:` words and then the link to the
// manual's section of them, in the manual of any version (as of 2026-12-23)
function endsWithTheLink(line: string, words: string): boolean {
  return (
    line.startsWith(`${words} https://github.com/bfloo-crew/bfloo/blob/`) &&
    line.endsWith(`/manual/cli/${MANUAL_PAGES.howItWorks}#${MANUAL_NOT_CHECKED_ANCHOR}`)
  );
}

// The `Checked:` or `Not checked:` lines of terminal examples, each held to the code's line; the
// words of a `Not checked:` line may be followed by the link the footer ends it with
function terminalLines(label: 'Checked' | 'Not checked', expected: string): Found {
  const found: Found = { copies: 0, problems: [] };
  for (const page of pages) {
    page.lines.forEach((line, index) => {
      // 1. A copy is a line that starts with the label and a colon, as the footer's does
      if (!line.trim().startsWith(`${label}: `)) return;
      found.copies += 1;

      // 2. It holds the code's line, word for word
      if (
        line.trim() !== expected &&
        !(label === 'Not checked' && endsWithTheLink(line.trim(), expected))
      ) {
        found.problems.push(
          `${place(page, index)}: the "${label}:" line is not the code's line (${expected})`
        );
      }
    });
  }
  return found;
}

// The lists of bullets under a title of a comment example (`#### Checked`), each up to the first
// line that is no bullet, with the line of its title
function bulletsUnder(page: Page, title: string): { at: number; bullets: string[] }[] {
  const lists: { at: number; bullets: string[] }[] = [];
  page.lines.forEach((line, index) => {
    // 1. The title, exactly
    if (line !== title) return;

    // 2. The bullets after it, past the blank line the heading leaves
    const bullets: string[] = [];
    for (const next of page.lines.slice(index + 1)) {
      if (next === '' && bullets.length === 0) continue;
      if (!next.startsWith('- ')) break;
      bullets.push(next);
    }
    lists.push({ at: index, bullets });
  });
  return lists;
}

// The `#### Checked` or `#### Not checked` lists of comment examples, each held to the code's
function commentLists(title: string, items: readonly SnapshotScopeItem[]): Found {
  const found: Found = { copies: 0, problems: [] };
  for (const page of pages) {
    for (const list of bulletsUnder(page, title)) {
      found.copies += 1;
      found.problems.push(
        ...differences(
          place(page, list.at),
          `the "${title}" list`,
          list.bullets,
          bulletLines(items)
        )
      );
    }
  }
  return found;
}

// The names a record's array holds, from the text between its brackets; null when it is not a
// list of strings
function namesIn(inside: string): string[] | null {
  const parsed: unknown = JSON.parse(`[${inside}]`);
  if (!Array.isArray(parsed)) return null;
  const names: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') return null;
    names.push(item);
  }
  return names;
}

// The `"checked": [...]` or `"not_checked": [...]` arrays of record examples, each held to the
// names of the code's list
function recordArrays(key: 'checked' | 'not_checked', items: readonly SnapshotScopeItem[]): Found {
  const found: Found = { copies: 0, problems: [] };
  const expected = items.map((item) => item.name);
  for (const page of pages) {
    const text = page.lines.join('\n');
    for (const match of text.matchAll(new RegExp(`"${key}": \\[([^\\]]*)\\]`, 'g'))) {
      found.copies += 1;

      // 1. Where it starts, as a line of the page
      const at = text.slice(0, match.index).split('\n').length - 1;

      // 2. Its names, read as JSON, against the code's
      const names = namesIn(match[1] ?? '');
      if (names === null) {
        found.problems.push(`${place(page, at)}: the "${key}" array is not a list of strings`);
        continue;
      }
      found.problems.push(...differences(place(page, at), `the "${key}" array`, names, expected));
    }
  }
  return found;
}

// The rows of the table that follows a heading, as their cells, past the header and its rule, with
// the line the table starts on; null when the page has no such heading or no table after it
function tableUnder(page: Page, heading: string): { at: number; rows: string[][] } | null {
  // 1. The heading, and the first line of the table after it
  const headingAt = page.lines.indexOf(heading);
  if (headingAt === -1) return null;
  const start = page.lines.findIndex((line, index) => index > headingAt && line.startsWith('|'));
  if (start === -1) return null;

  // 2. Every row of the table, up to the first line that is no row, split into trimmed cells
  const rows: string[][] = [];
  for (const line of page.lines.slice(start + 2)) {
    if (!line.startsWith('|')) break;
    rows.push(
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim())
    );
  }
  return { at: start, rows };
}

// The table of `how-it-works.md` under a heading: its names, in order, and what each covers,
// held to the code's list
function tableOf(heading: string, items: readonly SnapshotScopeItem[]): Found {
  const found: Found = { copies: 0, problems: [] };
  for (const page of pages.filter((candidate) => candidate.name === TABLE_PAGE)) {
    const table = tableUnder(page, heading);
    if (table === null) continue;
    found.copies += 1;

    // 1. The names, in the code's order
    const at = place(page, table.at);
    found.problems.push(
      ...differences(
        at,
        `the table under "${heading}", its names`,
        table.rows.map((row) => row[0] ?? ''),
        items.map((item) => item.word)
      )
    );

    // 2. What each name covers, word for word
    for (const item of items) {
      const row = table.rows.find((candidate) => candidate[0] === item.word);
      if (row !== undefined && row[1] !== item.covers) {
        found.problems.push(
          `${at}: the table under "${heading}" says "${row[1] ?? ''}" for ${item.word}, not "${item.covers}"`
        );
      }
    }
  }
  return found;
}

// Each kind of copy: its title, and what reads it in the pages and holds it to the code
const COPY_KINDS: [string, () => Found][] = [
  ['the "Checked:" lines', () => terminalLines('Checked', plain(checkedWords()))],
  ['the "Not checked:" lines', () => terminalLines('Not checked', plain(notCheckedWords()))],
  ['the "#### Checked" lists', () => commentLists('#### Checked', SNAPSHOT_CHECKED)],
  ['the "#### Not checked" lists', () => commentLists('#### Not checked', SNAPSHOT_NOT_CHECKED)],
  ['the "checked" arrays', () => recordArrays('checked', SNAPSHOT_CHECKED)],
  ['the "not_checked" arrays', () => recordArrays('not_checked', SNAPSHOT_NOT_CHECKED)],
  ['the table of what is checked', () => tableOf('### Checked', SNAPSHOT_CHECKED)],
  ['the table of what is not checked', () => tableOf('### Not checked', SNAPSHOT_NOT_CHECKED)]
];

beforeAll(() => {
  pages = readPages();
  tablePageText = readFileSync(join(MANUAL_DIR, TABLE_PAGE), 'utf8');
});

describe('manual/cli/*.md', () => {
  test.each(COPY_KINDS)('%s match the code', (_title, read) => {
    expect(read().problems).toEqual([]);
  });

  test.each(COPY_KINDS)('has at least one of %s', (_title, read) => {
    expect(read().copies).toBeGreaterThan(0);
  });
});

describe('manual/cli/how-it-works.md', () => {
  test('says that anything not under Checked is not checked, whether a name lists it or not', () => {
    expect(tablePageText).toContain(
      'Anything that is not under `Checked` is not checked, whether a name lists it or not.'
    );
  });

  test('shows the line that names the PostgreSQL the migrations were replayed on, as the code words it, before them, a blank line apart', () => {
    const replayed = plain(replayedWords('16.16'));

    expect(tablePageText).toContain(`\n${replayed}\n\n${plain(checkedWords())}\n`);
    expect(tablePageText).toMatch(/`engine_version`/);
  });

  test('says the report states both lists, and where the record holds them', () => {
    expect(tablePageText).toMatch(/states both lists[\s\S]*`checked` and `not_checked`/);
  });

  test('says a name keeps its meaning and moves to checked when the whole kind is read', () => {
    expect(tablePageText).toMatch(
      /A name keeps its meaning, and\s+moves\s+from\s+`not_checked` to `checked`/
    );
  });
});
