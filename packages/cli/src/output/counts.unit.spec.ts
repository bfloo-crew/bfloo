// `countsLine`: counted things with their words and marks, three spaces apart, a zero dim

import { describe, expect, test } from 'bun:test';

import { countsLine } from './counts.ts';
import { render } from './terminal.ts';

describe('countsLine', () => {
  test('counts with and without a mark, three spaces apart', () => {
    const line = countsLine([
      { count: 2, singular: 'change' },
      { mark: 'fail', count: 3, singular: 'danger' },
      { mark: 'warn', count: 2, singular: 'warning' },
      { mark: 'note', count: 5, singular: 'note' }
    ]);

    expect(render([line], 0)).toBe('2 changes   ✗ 3 dangers   ⚠ 2 warnings   • 5 notes\n');
  });

  test('says the singular for exactly one', () => {
    const line = countsLine([{ mark: 'fail', count: 1, singular: 'danger' }]);

    expect(render([line], 0)).toBe('✗ 1 danger\n');
  });

  test('says the plural for zero, and the plural given where it is not the singular and an s', () => {
    const line = countsLine([
      { mark: 'warn', count: 0, singular: 'warning' },
      { count: 0, singular: 'difference' },
      { count: 2, singular: 'index', plural: 'indexes' }
    ]);

    expect(render([line], 0)).toBe('⚠ 0 warnings   0 differences   2 indexes\n');
  });

  test('shows a count with its mark in the mark’s colour, in 16 colours', () => {
    const line = countsLine([
      { count: 2, singular: 'change' },
      { mark: 'fail', count: 1, singular: 'danger' }
    ]);

    expect(render([line], 16)).toBe('2 changes   \x1b[31m✗\x1b[39m 1 danger\n');
  });

  test('shows a zero dim, its mark too', () => {
    const line = countsLine([
      { mark: 'warn', count: 0, singular: 'warning' },
      { count: 0, singular: 'change' }
    ]);

    expect(render([line], 16)).toBe('\x1b[2m⚠ 0 warnings\x1b[22m   \x1b[2m0 changes\x1b[22m\n');
  });

  test('is a blank line for no counts', () => {
    expect(countsLine([])).toEqual([]);
  });
});
