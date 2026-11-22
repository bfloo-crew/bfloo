// `wrapLine`: a line broken at spaces to a width, its continuation lines at its hang, a word
// never cut, the spaces after its last word kept, and a verbatim line or one with no limit whole;
// a continuation prefix, whole spans, labels, links, and the right part

import { describe, expect, test } from 'bun:test';

import { HANG, RIGHT, VERBATIM } from './constants.ts';
import { continuation } from './layout.ts';
import { wrapLine } from './wrap.ts';

// A mark in its look, as a report's line starts with one
const FAIL = { text: '✗', look: 'red' } as const;

describe('wrapLine', () => {
  test('leaves a line that fits as it is, its marks taken out', () => {
    expect(wrapLine([FAIL, ' ', HANG, 'It failed.'], 20)).toEqual([[FAIL, ' It failed.']]);
  });

  test('breaks at spaces, which it drops, each line as full as fits', () => {
    expect(wrapLine(['one two three four five'], 9)).toEqual([
      ['one two'],
      ['three'],
      ['four five']
    ]);
  });

  test('starts continuation lines under the text after the leading spaces', () => {
    expect(wrapLine(['    A list is never closed.'], 16)).toEqual([
      ['    A list is'],
      ['    never'],
      ['    closed.']
    ]);
  });

  test('starts continuation lines at the hang, what comes before it kept on the first line', () => {
    expect(wrapLine(['  main  ', FAIL, ' ', HANG, 'The server refused the password.'], 26)).toEqual(
      [['  main  ', FAIL, ' The server'], ['          refused the'], ['          password.']]
    );
  });

  test('never cuts a word, whatever looks its pieces are in', () => {
    expect(
      wrapLine(["Unknown key '", { text: 'colour', look: 'bold' }, "': did you mean"], 16)
    ).toEqual([['Unknown key'], ["'", { text: 'colour', look: 'bold' }, "': did"], ['you mean']]);
  });

  test('puts a word wider than the room on a line of its own, past the edge', () => {
    expect(wrapLine(['see /a/very/long/path/to/a/file here'], 10)).toEqual([
      ['see'],
      ['/a/very/long/path/to/a/file'],
      ['here']
    ]);
  });

  test('keeps a span one span where no break falls inside it', () => {
    expect(wrapLine(['run ', { text: 'bfloo check', look: 'bold' }, ' then'], 16)).toEqual([
      ['run ', { text: 'bfloo check', look: 'bold' }],
      ['then']
    ]);
  });

  test('keeps the look of a span a break falls inside, on each line', () => {
    expect(wrapLine(['go ', { text: 'bfloo check', look: 'bold' }], 9)).toEqual([
      ['go ', { text: 'bfloo', look: 'bold' }],
      [{ text: 'check', look: 'bold' }]
    ]);
  });

  test('measures text in columns, a wide character two', () => {
    expect(wrapLine(['表 表 表'], 4)).toEqual([['表'], ['表'], ['表']]);
  });

  test('keeps the spaces after the last word, as a question is answered after one', () => {
    expect(wrapLine(['? ', HANG, 'Database name? '], 40)).toEqual([['? Database name? ']]);
  });

  test('moves the last word on where the spaces after it would pass the edge', () => {
    expect(wrapLine(['? ', HANG, 'ab cd '], 7)).toEqual([['? ab'], ['  cd ']]);
  });

  test('keeps what comes before the hang in its looks, on the first line alone', () => {
    expect(wrapLine([FAIL, ' ', HANG, 'aa bb'], 4)).toEqual([[FAIL, ' aa'], ['  bb']]);
  });

  test('gives way to no hang where the hang leaves no room, so no line starts past the edge', () => {
    expect(wrapLine(['xxxxxxxxxx ', HANG, 'aa bb cc'], 5)).toEqual([['xxxxxxxxxx aa'], ['bb cc']]);
  });

  test('leaves a verbatim line whole, wherever its mark is', () => {
    expect(wrapLine(['    password: { env: DB_PASSWORD }', VERBATIM], 10)).toEqual([
      ['    password: { env: DB_PASSWORD }']
    ]);
  });

  test('leaves every line whole where the width has no limit', () => {
    expect(wrapLine(['one two three four five'], Infinity)).toEqual([['one two three four five']]);
  });

  test('gives a blank line as one blank line', () => {
    expect(wrapLine([], 10)).toEqual([[]]);
  });
});

describe('wrapLine, continuation prefix', () => {
  // A tree's branch, its text after a hang of three columns
  const BRANCH = ['├─ ', continuation('│  '), HANG] as const;

  test('starts each continuation line with the prefix dim, then up to the hang', () => {
    expect(wrapLine([...BRANCH, 'aa bb cc dd'], 8)).toEqual([
      ['├─ aa bb'],
      [{ text: '│  ', look: 'dim' }, 'cc dd']
    ]);
  });

  test('pads the prefix with spaces up to a hang further than it', () => {
    expect(wrapLine(['├─ ✗ ', continuation('│  '), HANG, 'aa bb cc'], 8)).toEqual([
      ['├─ ✗ aa'],
      [{ text: '│  ', look: 'dim' }, '  bb'],
      [{ text: '│  ', look: 'dim' }, '  cc']
    ]);
  });

  test('measures a wide character in the prefix and the text by its columns', () => {
    expect(wrapLine(['表 ', continuation('│ '), HANG, '表表 表表 表表'], 8)).toEqual([
      ['表 表表'],
      [{ text: '│ ', look: 'dim' }, ' 表表'],
      [{ text: '│ ', look: 'dim' }, ' 表表']
    ]);
  });

  test('leaves the first line without it, and a line that fits whole', () => {
    expect(wrapLine([...BRANCH, 'aa bb'], 20)).toEqual([['├─ aa bb']]);
  });

  test('keeps each look of a word, a continuation line after it as on any line', () => {
    expect(wrapLine([...BRANCH, 'aa ', { text: 'bold word', look: 'bold' }], 8)).toEqual([
      ['├─ aa'],
      [
        { text: '│  ', look: 'dim' },
        { text: 'bold', look: 'bold' }
      ],
      [
        { text: '│  ', look: 'dim' },
        { text: 'word', look: 'bold' }
      ]
    ]);
  });

  test('gives way to none where it leaves no room, as a hang does', () => {
    expect(wrapLine([continuation('│       '), 'aa bb cc'], 5)).toEqual([['aa bb'], ['cc']]);
  });

  test('is left out where it is wider than the hang, the text still under the first line text', () => {
    expect(wrapLine(['├─ ', continuation('│     '), HANG, 'aa bb cc'], 8)).toEqual([
      ['├─ aa bb'],
      ['   cc']
    ]);
  });

  test('is left out where the line has no hang, however narrow the prefix', () => {
    expect(wrapLine([continuation('│'), 'aa bb cc'], 5)).toEqual([['aa bb'], ['cc']]);
  });

  test('leaves a line without the mark with spaces only, as before', () => {
    expect(wrapLine(['├─ ', HANG, 'aa bb cc dd'], 8)).toEqual([['├─ aa bb'], ['   cc dd']]);
  });
});

describe('wrapLine, whole spans', () => {
  const COMMAND = { text: 'bfloo env --env x', look: 'bold', whole: true } as const;

  test('moves a whole span to the next line, as one word, where it would break', () => {
    expect(wrapLine(['Please run ', COMMAND, ' now'], 22)).toEqual([
      ['Please run'],
      [{ text: 'bfloo env --env x', look: 'bold' }, ' now']
    ]);
  });

  test('keeps a whole span at the end of a line from breaking', () => {
    expect(wrapLine(['Next: ', COMMAND], 20)).toEqual([
      ['Next:'],
      [{ text: 'bfloo env --env x', look: 'bold' }]
    ]);
  });

  test('keeps a whole span on the line where it fits', () => {
    expect(wrapLine(['Next: ', COMMAND], 30)).toEqual([
      ['Next: ', { text: 'bfloo env --env x', look: 'bold' }]
    ]);
  });

  test('joins a whole span to the text touching it, as one word', () => {
    expect(wrapLine(['run (', COMMAND, '), ok'], 22)).toEqual([
      ['run'],
      ['(', { text: 'bfloo env --env x', look: 'bold' }, '),'],
      ['ok']
    ]);
  });

  test('breaks a whole span that alone is wider than the line, at its spaces as today', () => {
    expect(wrapLine(['Run ', COMMAND], 9)).toEqual([
      ['Run ', { text: 'bfloo', look: 'bold' }],
      [{ text: 'env --env', look: 'bold' }],
      [{ text: 'x', look: 'bold' }]
    ]);
  });

  test('breaks a span not marked whole at its spaces, as before', () => {
    expect(wrapLine(['Next: ', { text: 'bfloo env --env x', look: 'bold' }], 20)).toEqual([
      ['Next: ', { text: 'bfloo env', look: 'bold' }],
      [{ text: '--env x', look: 'bold' }]
    ]);
  });
});

describe('wrapLine, labels', () => {
  const FAILED = { label: 'failed', tone: 'red' } as const;

  test('measures a label as a badge in colour, a space each side', () => {
    expect(wrapLine(['bfloo ', FAILED], 14, 16)).toEqual([['bfloo ', FAILED]]);
    expect(wrapLine(['bfloo ', FAILED], 13, 16)).toEqual([['bfloo'], [FAILED]]);
  });

  test('measures a label as dots without colour', () => {
    expect(wrapLine(['bfloo ', FAILED], 16, 0)).toEqual([['bfloo ', FAILED]]);
    expect(wrapLine(['bfloo ', FAILED], 15, 0)).toEqual([['bfloo'], [FAILED]]);
  });

  test('never breaks a label, even one wider than the line', () => {
    expect(wrapLine([{ label: 'done with a warning', tone: 'yellow' }, ' ok'], 8, 16)).toEqual([
      [{ label: 'done with a warning', tone: 'yellow' }],
      ['ok']
    ]);
  });
});

describe('wrapLine, links', () => {
  test('keeps a link a link on the line it lands on, and its text unbroken', () => {
    const link = { link: 'https://example.com/a', href: 'https://example.com/a' };

    expect(wrapLine(['See ', link, ' now'], 12)).toEqual([['See'], [link], ['now']]);
  });

  test('breaks a link of several words at its spaces, each part keeping its URL', () => {
    expect(wrapLine([{ link: 'the long manual', href: 'https://example.com/a' }], 9)).toEqual([
      [{ link: 'the long', href: 'https://example.com/a' }],
      [{ link: 'manual', href: 'https://example.com/a' }]
    ]);
  });
});

describe('wrapLine, right part', () => {
  test('puts the right part at the right edge of a wide line', () => {
    expect(wrapLine(['column dropped', RIGHT, 'column-dropped'], 40)).toEqual([
      ['column dropped', ' '.repeat(12), 'column-dropped']
    ]);
  });

  test('ends the line at the width exactly', () => {
    expect(wrapLine(['  ✗ nickname', RIGHT, { text: 'code', look: 'dim' }], 30)).toEqual([
      ['  ✗ nickname', ' '.repeat(14), { text: 'code', look: 'dim' }]
    ]);
  });

  test('puts it at the right edge of the last line of text that wraps', () => {
    expect(wrapLine(['aa bb cc dd', RIGHT, 'code'], 8)).toEqual([
      ['aa bb cc'],
      ['dd', '  ', 'code']
    ]);
  });

  test('puts it after the rest, two spaces between, where the line is too narrow', () => {
    expect(wrapLine(['column dropped', RIGHT, 'column-dropped'], 30)).toEqual([
      ['column dropped', '  ', 'column-dropped']
    ]);
  });

  test('wraps the rest and the right part together where the right part does not fit', () => {
    expect(wrapLine(['column dropped', RIGHT, 'column-dropped'], 20)).toEqual([
      ['column dropped'],
      ['column-dropped']
    ]);
  });

  test('puts it after the rest, two spaces between, where the width has no limit, as a pipe', () => {
    expect(wrapLine(['column dropped', RIGHT, 'column-dropped'], Infinity)).toEqual([
      ['column dropped', '  ', 'column-dropped']
    ]);
  });

  test('aligns it where exactly two columns are spare', () => {
    expect(wrapLine(['aa', RIGHT, 'bbbb'], 8)).toEqual([['aa', '  ', 'bbbb']]);
  });

  test('wraps it with the rest where only one column is spare', () => {
    expect(wrapLine(['aa', RIGHT, 'bbbb'], 7)).toEqual([['aa'], ['bbbb']]);
  });

  test('puts it at the edge when the text has wide characters, measured in columns', () => {
    expect(wrapLine(['表表', RIGHT, 'ab'], 10)).toEqual([['表表', ' '.repeat(4), 'ab']]);
  });

  test('never loses it, whatever the rest', () => {
    expect(wrapLine([RIGHT, 'code'], 10)).toEqual([[' '.repeat(6), 'code']]);
    expect(wrapLine(['xxxxxxxxxxxx', RIGHT, 'code'], 10)).toEqual([['xxxxxxxxxxxx'], ['code']]);
  });

  test('keeps its looks, and the left part its hang', () => {
    expect(wrapLine(['- ', HANG, 'aa bb cc dd', RIGHT, { text: 'code', look: 'dim' }], 12)).toEqual(
      [['- aa bb cc'], ['  dd', '    ', { text: 'code', look: 'dim' }]]
    );
  });
});
