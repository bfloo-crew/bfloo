// The cut of a report of failures: kept whole when it fits, otherwise cut between failures, never
// inside one, with the failures it leaves out named one line each, at most 30, then counted

import { describe, expect, test } from 'bun:test';

import { cutPieces, joinPieces, MAX_NAMED, type Piece } from './failure-cut.ts';

// A failure of `size` lines, named `name`
const failure = (name: string, size: number): Piece => ({
  lines: [
    `✗ ${name}`,
    ...Array.from({ length: size - 1 }, (_, index) => `  ${name} line ${index}`)
  ],
  blank: true,
  summary: `✗ ${name}  place`
});

// A heading of one line
const heading = (text: string): Piece => ({ lines: [text], blank: true });

describe('joinPieces', () => {
  test('sets the pieces that ask for it apart by a blank line, never the first', () => {
    const text = joinPieces([heading('a'), { lines: ['b'], blank: false }, heading('c')]);

    expect(text).toBe('a\nb\n\nc');
  });

  test('is empty for no pieces', () => {
    expect(joinPieces([])).toBe('');
  });
});

describe('cutPieces', () => {
  test('keeps a report that fits in the limit as it is', () => {
    const pieces = [heading('pkg'), failure('one', 10), failure('two', 10)];

    expect(cutPieces(pieces, 23)).toBe(joinPieces(pieces));
  });

  test('cuts between failures: the whole ones that fit, the rest named', () => {
    const pieces = [heading('pkg'), failure('one', 10), failure('two', 10), failure('three', 10)];

    const cut = cutPieces(pieces, 25);

    expect(cut.split('\n').length).toBeLessThanOrEqual(25);
    expect(cut).toContain('  one line 8');
    expect(cut).not.toContain('two line');
    expect(cut).toEndWith('\n\n2 more failures, one line each:\n✗ two  place\n✗ three  place');
  });

  test('never cuts inside a failure, though it would fit more of its lines', () => {
    const pieces = [heading('pkg'), failure('one', 10), failure('two', 10)];

    const cut = cutPieces(pieces, 20);

    expect(cut).toContain('  one line 8');
    expect(cut).not.toContain('two line');
    expect(cut).toContain('1 more failure, one line each:\n✗ two  place');
  });

  test('shows the first failure whole whatever its length, with the rest named', () => {
    const pieces = [heading('pkg'), failure('huge', 400), failure('two', 3)];

    const cut = cutPieces(pieces, 50);

    expect(cut).toContain('  huge line 398');
    expect(cut).toEndWith('1 more failure, one line each:\n✗ two  place');
  });

  test('names at most 30 of the failures it leaves out, then counts the rest', () => {
    const pieces = [
      failure('first', 100),
      ...Array.from({ length: 45 }, (_, index) => failure(`f${index}`, 10))
    ];

    const cut = cutPieces(pieces, 150).split('\n');

    // The first failure and the next fit with the lines that name the rest; 44 are left out
    expect(cut.length).toBeLessThanOrEqual(150);
    expect(cut.filter((line) => line.endsWith('  place'))).toHaveLength(MAX_NAMED);
    expect(cut).toContain('44 more failures, one line each:');
    expect(cut).toContain('✗ f1  place');
    expect(cut).toContain('✗ f30  place');
    expect(cut).not.toContain('✗ f31  place');
    expect(cut.at(-1)).toBe('… and 14 more');
  });

  test('counts every failure left out: the named, then the rest', () => {
    const pieces = [
      failure('first', 140),
      ...Array.from({ length: 50 }, (_, index) => failure(`f${index}`, 3))
    ];

    const cut = cutPieces(pieces, 150).split('\n');

    expect(cut.filter((line) => line.endsWith('  place'))).toHaveLength(MAX_NAMED);
    expect(cut.at(-1)).toBe('… and 20 more');
    expect(cut).toContain('50 more failures, one line each:');
  });

  test('leaves a heading with the failures it heads, and none after the last failure shown', () => {
    const pieces = [
      heading('one'),
      failure('a', 100),
      heading('two'),
      failure('b', 100),
      { lines: ['• a note'], blank: true }
    ];

    const cut = cutPieces(pieces, 120);

    expect(cut).not.toContain('• a note');
    expect(cut).not.toContain('\ntwo\n');
    expect(cut).toContain('1 more failure, one line each:\n✗ b  place');
  });

  test('keeps a note after the last failure shown, with the rest named', () => {
    const note: Piece = { lines: ['• a note'], blank: true, note: true };
    const pieces = [failure('a', 100), note, failure('b', 100)];

    const cut = cutPieces(pieces, 120);

    expect(cut).toContain('  a line 98\n\n• a note\n\n1 more failure, one line each:\n✗ b  place');
  });

  test('keeps every note when no failure is left out, though the report is over the limit', () => {
    const note: Piece = { lines: ['• a note'], blank: true, note: true };
    const pieces = [failure('a', 10), note];

    expect(cutPieces(pieces, 10)).toBe(joinPieces(pieces));
  });

  test('is the whole report when nothing in it is a failure', () => {
    const pieces = [heading('a'), heading('b')];

    expect(cutPieces(pieces, 1)).toBe('a\n\nb');
  });
});
