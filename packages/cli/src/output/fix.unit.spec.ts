// `fixLines`: a fix shown as `Fix:` and its lines behind a dim edge, never wrapped

import { describe, expect, test } from 'bun:test';

import { fixLines } from './fix.ts';
import { render } from './terminal.ts';

describe('fixLines', () => {
  test('writes Fix: and each line behind the edge', () => {
    expect(render(fixLines(['env_files:', '  - .env']), 0)).toBe(
      ['Fix:', '│ env_files:', '│   - .env', ''].join('\n')
    );
  });

  test('keeps a line whole, past the width, as it is copied', () => {
    const long = `url: { env: ${'A'.repeat(120)} }`;

    expect(render(fixLines([long]), 0, 40)).toBe(['Fix:', `│ ${long}`, ''].join('\n'));
  });

  test('writes nothing for no text', () => {
    expect(fixLines([])).toEqual([]);
  });
});
