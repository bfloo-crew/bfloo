// Text's width in a terminal's columns, a wide character two and a combining one none, and text
// padded by it

import { describe, expect, test } from 'bun:test';

import { displayWidth, padTo } from './width.ts';

describe('displayWidth', () => {
  test.each([
    { text: 'plain letters', given: 'main', columns: 4 },
    { text: 'wide characters', given: '日本', columns: 4 },
    { text: 'a combining accent', given: 'é', columns: 1 }
  ])('counts $text by the columns they take', ({ given, columns }) => {
    expect(displayWidth(given)).toBe(columns);
  });
});

describe('padTo', () => {
  test.each([
    { text: 'plain letters', given: 'main', padded: 'main  ' },
    { text: 'wide characters', given: '日本', padded: '日本  ' },
    { text: 'text already as wide', given: 'analytics', padded: 'analytics' }
  ])('pads $text to six columns', ({ given, padded }) => {
    expect(padTo(given, 6)).toBe(padded);
  });
});
