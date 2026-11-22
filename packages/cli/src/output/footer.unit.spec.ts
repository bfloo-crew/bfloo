// `footerLines`: secondary facts, one line each, their plain text dim

import { describe, expect, test } from 'bun:test';

import { asPath } from '@bfloo/words';

import { footerLines } from './footer.ts';
import { render } from './terminal.ts';

describe('footerLines', () => {
  test('gives each fact its own line, as the facts are in a pipe', () => {
    const lines = footerLines([['Not compared: a table'], ['Wrote x.md']]);

    expect(render(lines, 0)).toBe('Not compared: a table\nWrote x.md\n');
  });

  test('shows the plain text dim, in 16 colours', () => {
    expect(render(footerLines([['Wrote x.md']]), 16)).toBe('\x1b[2mWrote x.md\x1b[22m\n');
  });

  test('leaves a marked word its own look', () => {
    const lines = footerLines([['Wrote ', asPath('x.md'), ' in full']]);

    expect(render(lines, 16)).toBe(
      '\x1b[2mWrote \x1b[22m\x1b[36mx.md\x1b[39m\x1b[2m in full\x1b[22m\n'
    );
  });

  test('is no lines for no facts', () => {
    expect(footerLines([])).toEqual([]);
  });

  test('wraps a long fact on a terminal, under its start', () => {
    expect(render(footerLines([['one two three']]), 0, 8)).toBe('one two\nthree\n');
  });
});
