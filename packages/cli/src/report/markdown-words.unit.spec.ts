// `markdownWords`, `markdownText` and `codeFence`: a sentence of marked words written as Markdown,
// every marked word in a code span; a person's text made inert; lines as a fenced block

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, asVariable, say } from '@bfloo/words';

import { codeFence, markdownText, markdownWords } from './markdown-words.ts';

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

describe('markdownText', () => {
  test('writes plain words as they are', () => {
    expect(markdownText('Unused since the March release.')).toBe('Unused since the March release.');
  });

  test('puts every kind of whitespace, a line break and a paragraph separator among it, on one line', () => {
    expect(markdownText('  one\n\ntwo\r\n\tthree four  ')).toBe('one two three four');
  });

  test.each([
    ['a tag', '<img src=x>', '\\<img src=x\\>'],
    ['a code span', 'a `b` c', 'a \\`b\\` c'],
    ['a table cell', 'a | b', 'a \\| b'],
    ['emphasis', '*a* _b_ ~c~', '\\*a\\* \\_b\\_ \\~c\\~'],
    ['a link’s brackets', '[a]', '\\[a\\]'],
    ['an entity', 'a &amp; b', 'a \\&amp; b'],
    ['an image', '!x', '\\!x'],
    ['a backslash', 'a\\b', 'a\\\\b']
  ])('escapes what could open %s', (_what, text, written) => {
    expect(markdownText(text)).toBe(written);
  });

  test.each([
    ['a mention', '@octocat', '`@octocat`'],
    ['a team mention', '@org/team', '`@org/team`'],
    ['an e-mail address', 'a@b.example', '`a@b.example`'],
    ['an issue link', '#12', '`#12`'],
    ['a pull request link', 'org/repo#12', '`org/repo#12`'],
    ['a web address', 'https://x.example/a_b', '`https://x.example/a_b`'],
    ['an address starting with www', 'www.x.example', '`www.x.example`'],
    ['an address with www in brackets', 'see (www.x.com) now', 'see `(www.x.com)` now'],
    ['an address with www among emphasis marks', '_www.x.com_', '`_www.x.com_`']
  ])('puts %s in a code span, so it links to nothing and pings no one', (_what, text, written) => {
    expect(markdownText(text)).toBe(written);
  });

  test('keeps the punctuation that ends a sentence outside the code span', () => {
    expect(markdownText('ask @octocat, then (see #12).')).toBe('ask `@octocat`, then (see `#12`).');
  });

  test('keeps a parenthesis the address itself closes inside its span, and the next outside', () => {
    expect(markdownText('https://x.example/a_(b))')).toBe('`https://x.example/a_(b)`)');
  });

  test('writes out a control or invisible character, escaping its backslash', () => {
    expect(markdownText(`a${String.fromCodePoint(0x202e)}b`)).toBe('a\\\\u{202e}b');
  });

  test('is empty for text of whitespace only', () => {
    expect(markdownText(' \n\t ')).toBe('');
  });
});

describe('codeFence', () => {
  test('puts the lines between three backticks and the language', () => {
    expect(codeFence(['- code: x', '  reason: y'], 'yaml')).toEqual([
      '```yaml',
      '- code: x',
      '  reason: y',
      '```'
    ]);
  });

  test('makes the fence longer than the longest run of backticks inside', () => {
    expect(codeFence(['a ``` b', 'c ` d'], 'yaml')).toEqual([
      '````yaml',
      'a ``` b',
      'c ` d',
      '````'
    ]);
  });

  test('keeps three backticks when the lines hold at most two in a row', () => {
    expect(codeFence(['a `` b'], 'yaml')[0]).toBe('```yaml');
  });

  test('is an empty block for no lines', () => {
    expect(codeFence([], 'yaml')).toEqual(['```yaml', '```']);
  });
});
