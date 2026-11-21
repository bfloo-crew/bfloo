// `markdownWords`: a sentence of marked words written as Markdown, every marked word in a code span

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, asVariable, say } from '@bfloo/words';

import { markdownWords } from './markdown-words.ts';

describe('markdownWords', () => {
  test('writes plain text as it is', () => {
    expect(markdownWords(['fix the danger.'])).toBe('fix the danger.');
  });

  test('puts each marked word in a code span, whatever it is marked as', () => {
    expect(
      markdownWords(
        say`run ${asCommand('bfloo env')} on ${asPath('.env')} for ${asVariable('DB_URL')} in ${asName('main')}`
      )
    ).toBe('run `bfloo env` on `.env` for `DB_URL` in `main`');
  });

  test('shows a marked word that holds a backtick or a newline as inlineCode does', () => {
    expect(markdownWords([asName('a`b\nc')])).toBe('``a`b\\nc``');
  });

  test('is empty for no words', () => {
    expect(markdownWords([])).toBe('');
  });
});
