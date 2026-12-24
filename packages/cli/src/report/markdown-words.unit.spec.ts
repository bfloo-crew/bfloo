// `markdownWords`, `markdownText` and `codeFence`: a sentence of marked words written as Markdown,
// every marked word in a code span; a person's text made inert; lines as a fenced block

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, asVariable, say } from '@bfloo/words';

import { yamlScalar } from '../lib/yaml/write.ts';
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

  test('writes a bidirectional or control character as its code, as the JSON output does', () => {
    expect(codeFence(['DROP TABLE "a\u202eb";', 'x\u0085y\x7fz'], 'sql')).toEqual([
      '```sql',
      'DROP TABLE "a\\u202eb";',
      'x\\u0085y\\u007fz',
      '```'
    ]);
  });

  test('writes a line break inside a line as a code, so it cannot start a line of its own', () => {
    expect(codeFence(['ALTER TABLE "a\nb";'], 'sql')).toEqual([
      '```sql',
      'ALTER TABLE "a\\u000ab";',
      '```'
    ]);
  });

  // The entry a comment offers to copy into the accepted dangers
  test.each(['a\u200bb', 'a\u202eb', 'a\u00adb', 'a\u2028b', 'a\u0085b', 'a\u{e0041}b'])(
    'shows a name written by yamlScalar as it is, so a copied entry names the same thing: %j',
    (name) => {
      const line = `table: ${yamlScalar(name)}`;

      expect(codeFence([line], 'yaml')).toEqual(['```yaml', line, '```']);
    }
  );

  test('writes an invisible formatting character and a line separator as its code', () => {
    expect(codeFence(['a\u200bb\u2028c\u2029d\u{e0001}e'], 'sql')).toEqual([
      '```sql',
      'a\\u200bb\\u2028c\\u2029d\\u{e0001}e',
      '```'
    ]);
  });

  test('leaves a tab, and text in any script or an emoji, as it is', () => {
    expect(codeFence(['a\tb', 'テーブル "é" 🙂'], 'sql')).toEqual([
      '```sql',
      'a\tb',
      'テーブル "é" 🙂',
      '```'
    ]);
  });
});
