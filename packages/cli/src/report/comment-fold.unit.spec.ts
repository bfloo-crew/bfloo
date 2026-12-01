// `foldLines` and `htmlText`: a closed dropdown with a blank line after its summary, and the escape
// of what stands in a summary

import { describe, expect, test } from 'bun:test';

import { foldLines, htmlText } from './comment-fold.ts';

describe('foldLines', () => {
  test('wraps lines in a closed dropdown with a blank line after the summary', () => {
    expect(foldLines('Equivalent SQL', ['- a', ''])).toEqual([
      '<details>',
      '<summary>Equivalent SQL</summary>',
      '',
      '- a',
      '',
      '</details>',
      ''
    ]);
  });

  test('is never open', () => {
    expect(foldLines('x', []).join('\n')).not.toContain('open');
  });
});

describe('htmlText', () => {
  test('writes the three characters a tag is made of as entities, the ampersand first', () => {
    expect(htmlText('<a href="x">&amp;</a>')).toBe('&lt;a href="x"&gt;&amp;amp;&lt;/a&gt;');
  });

  test('leaves other text as it is', () => {
    expect(htmlText('16.11')).toBe('16.11');
  });
});
