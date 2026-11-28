// A drift check: `manual/cli/how-it-works.md` says the words of the eleven kinds of reference, and
// `manual/cli/json.md` their `kind` values, as `REFERENCE_KINDS` does, in its order, so a kind
// added, renamed or reworded in the code is caught here (as of 2026-11-28)

import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REFERENCE_KINDS } from '../snapshot/constants.ts';

// A page's path in the repository's manual
function pagePath(name: string): string {
  return join(import.meta.dirname, '../../../../manual/cli', name);
}

// The first cells of the header of how-it-works.md's table of the words
const WORDS_HEADER = ['The words', 'What refers, and how'];

// The first cells of the header of json.md's table of the `kind` values: json.md has other tables
// with a `kind` column
const KINDS_HEADER = ['kind', 'The words'];

// How-it-works.md, read once the suite starts, so a missing page fails with its path
let howItWorks = '';

// Json.md, read once the suite starts
let json = '';

// The cells of a table's line, each trimmed and with the backticks around it taken off
function cellsOf(line: string): string[] {
  return line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim().replace(/^`(.*)`$/, '$1'));
}

// The rows of the table whose header's first cells are the ones given, each as its cells: the
// lines after the header's rule, up to the first line that is no row
function rowsOf(page: string, header: readonly string[]): string[][] {
  const lines = page.split('\n');
  const first = lines.findIndex(
    (line) => line.startsWith('|') && header.every((cell, index) => cellsOf(line)[index] === cell)
  );
  if (first === -1) throw new Error(`The page has no table headed ${header.join(' | ')}.`);
  const rows: string[][] = [];
  for (const line of lines.slice(first + 2)) {
    if (!line.startsWith('|')) break;
    rows.push(cellsOf(line));
  }
  return rows;
}

// A kind's words as the manual writes them: the name of the constraint or index at the end, as
// `<name>`, for a kind that has one
function writtenWords(words: string, named: boolean): string {
  return named ? `${words} <name>` : words;
}

beforeAll(() => {
  howItWorks = readFileSync(pagePath('how-it-works.md'), 'utf8');
  json = readFileSync(pagePath('json.md'), 'utf8');
});

describe('the manual’s table of the references’ words (how-it-works.md)', () => {
  test('lists the words of every kind, in the code’s order, `<name>` where the words end with a name', () => {
    const words = rowsOf(howItWorks, WORDS_HEADER).map((row) => row[0]);

    expect(words).toEqual(REFERENCE_KINDS.map((row) => writtenWords(row.words, row.named)));
  });

  test('says what each kind is, in a cell of its own', () => {
    const rows = rowsOf(howItWorks, WORDS_HEADER);

    expect(rows.every((row) => (row[1] ?? '').length > 0)).toBe(true);
  });

  test('says in its prose that there are as many kinds as the code has', () => {
    expect(howItWorks).toContain('in one of eleven kinds');
    expect(REFERENCE_KINDS).toHaveLength(11);
  });
});

describe('the manual’s table of the `kind` values (json.md)', () => {
  test('lists the value of every kind, in the code’s order', () => {
    const kinds = rowsOf(json, KINDS_HEADER).map((row) => row[0]);

    expect(kinds).toEqual(REFERENCE_KINDS.map((row) => row.kind));
  });

  test('gives each value the words the text says it in, as how-it-works.md writes them', () => {
    const words = rowsOf(json, KINDS_HEADER).map((row) => row[1]);

    expect(words).toEqual(REFERENCE_KINDS.map((row) => writtenWords(row.words, row.named)));
  });
});
