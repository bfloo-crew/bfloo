// `paint`, `paintLine` and `paintWrapped`: text in its look as a stream of so many colours shows
// it, purple the 256 colours' shade where there are 256 and magenta where there are 16, a line's
// text made safe before it is painted, and before it is measured where it is wrapped

import { describe, expect, test } from 'bun:test';

import { HANG, VERBATIM } from './constants.ts';
import { continuation } from './layout.ts';
import { paint, paintLine, paintWrapped } from './paint.ts';
import { printableLine } from './printable.ts';

// A mark in its look, as a report's line starts with one
const FAIL = { text: '✗', look: 'red' } as const;

describe('paint', () => {
  test.each([
    { look: 'bold', painted: '\x1b[1mx\x1b[22m' },
    { look: 'cyan', painted: '\x1b[36mx\x1b[39m' },
    { look: 'purple', painted: '\x1b[35mx\x1b[39m' },
    { look: 'green', painted: '\x1b[32mx\x1b[39m' },
    { look: 'yellow', painted: '\x1b[33mx\x1b[39m' },
    { look: 'red', painted: '\x1b[31mx\x1b[39m' },
    { look: 'gray', painted: '\x1b[90mx\x1b[39m' }
  ] as const)('paints $look in 16 colours', ({ look, painted }) => {
    expect(paint('x', look, 16)).toBe(painted);
  });

  // The looks added with the design: each has its code at 16 and at 256, and none at 0
  test.each([
    { look: 'dim', painted: '\x1b[2mx\x1b[22m' },
    { look: 'underline', painted: '\x1b[4mx\x1b[24m' },
    { look: 'blue', painted: '\x1b[34mx\x1b[39m' }
  ] as const)('paints $look as its code in 16 and in 256 colours, and plain in none', (row) => {
    expect(paint('x', row.look, 16)).toBe(row.painted);
    expect(paint('x', row.look, 256)).toBe(row.painted);
    expect(paint('x', row.look, 0)).toBe('x');
  });

  test.each([
    { look: 'badgeRed', painted: '\x1b[1m\x1b[37m\x1b[41mx\x1b[49m\x1b[39m\x1b[22m' },
    { look: 'badgeGreen', painted: '\x1b[1m\x1b[30m\x1b[42mx\x1b[49m\x1b[39m\x1b[22m' },
    { look: 'badgeYellow', painted: '\x1b[1m\x1b[30m\x1b[43mx\x1b[49m\x1b[39m\x1b[22m' }
  ] as const)('paints $look as bold text on a background', (row) => {
    expect(paint('x', row.look, 16)).toBe(row.painted);
    expect(paint('x', row.look, 256)).toBe(row.painted);
    expect(paint('x', row.look, 0)).toBe('x');
  });

  test('paints several looks at once, the first outermost', () => {
    expect(paint('x', ['bold', 'red'], 16)).toBe('\x1b[1m\x1b[31mx\x1b[39m\x1b[22m');
    expect(paint('x', ['underline', 'blue'], 16)).toBe('\x1b[4m\x1b[34mx\x1b[39m\x1b[24m');
  });

  test('paints several looks with the 256 colours shade of one that has it', () => {
    expect(paint('x', ['bold', 'purple'], 256)).toBe('\x1b[1m\x1b[38;5;135mx\x1b[39m\x1b[22m');
  });

  test('paints several looks as plain text with no colours, and no text as none', () => {
    expect(paint('x', ['bold', 'red'], 0)).toBe('x');
    expect(paint('', ['bold', 'red'], 16)).toBe('');
  });

  test('paints purple as shade 135 of the 256 colours where there are 256', () => {
    expect(paint('x', 'purple', 256)).toBe('\x1b[38;5;135mx\x1b[39m');
  });

  test('paints a look without a shade as in 16 colours where there are 256', () => {
    expect(paint('x', 'cyan', 256)).toBe('\x1b[36mx\x1b[39m');
  });

  test('leaves text plain where there are no colours', () => {
    expect(paint('x', 'purple', 0)).toBe('x');
  });

  test.each([16, 256] as const)('writes no codes around no text, in %d colours', (colours) => {
    expect(paint('', 'purple', colours)).toBe('');
  });
});

describe('paintLine', () => {
  test('paints each span in its look, plain text as it is', () => {
    expect(paintLine(['Set ', { text: 'DATABASE_URL', look: 'purple' }, ' in .env'], 256)).toBe(
      'Set \x1b[38;5;135mDATABASE_URL\x1b[39m in .env'
    );
  });

  test('shows a control as its code, in a plain span and in a painted one', () => {
    expect(paintLine(['a\rb ', { text: 'c\x1bd', look: 'cyan' }], 16)).toBe(
      'a\\u000db \x1b[36mc\\u001bd\x1b[39m'
    );
  });

  test('makes each span safe as it is told, a tab as a space for a counted line', () => {
    expect(paintLine(['a\tb'], 0, printableLine)).toBe('a b');
  });

  test('writes nothing for a blank line', () => {
    expect(paintLine([], 256)).toBe('');
  });

  test('writes nothing for a layout mark', () => {
    expect(paintLine(['a', HANG, 'b', VERBATIM], 16)).toBe('ab');
  });

  test('paints a span of several looks as one', () => {
    expect(paintLine([{ text: 'x', look: ['bold', 'red'] }], 16)).toBe(
      '\x1b[1m\x1b[31mx\x1b[39m\x1b[22m'
    );
  });
});

describe('paintLine, labels', () => {
  test.each([
    { tone: 'red', badge: '\x1b[1m\x1b[37m\x1b[41m failed \x1b[49m\x1b[39m\x1b[22m' },
    { tone: 'green', badge: '\x1b[1m\x1b[30m\x1b[42m failed \x1b[49m\x1b[39m\x1b[22m' },
    { tone: 'yellow', badge: '\x1b[1m\x1b[30m\x1b[43m failed \x1b[49m\x1b[39m\x1b[22m' }
  ] as const)('paints a $tone label as its word between spaces on a background', (row) => {
    expect(paintLine([{ label: 'failed', tone: row.tone }], 16)).toBe(row.badge);
    expect(paintLine([{ label: 'failed', tone: row.tone }], 256)).toBe(row.badge);
  });

  test.each([{ tone: 'red' }, { tone: 'green' }, { tone: 'yellow' }] as const)(
    'writes a $tone label as its word between two middle dots with no colours',
    ({ tone }) => {
      expect(paintLine(['bfloo review ', { label: 'failed', tone }], 0)).toBe(
        'bfloo review · failed ·'
      );
    }
  );

  test('shows a control in a label as its code', () => {
    expect(paintLine([{ label: 'a\x1bb', tone: 'red' }], 0)).toBe('· a\\u001bb ·');
  });
});

describe('paintLine, links', () => {
  // The hyperlink around text, as a terminal that shows links is written: ends with ESC \
  const OPEN = '\x1b]8;;https://example.com/a\x1b\\';
  const CLOSE = '\x1b]8;;\x1b\\';
  const LINK = { link: 'https://example.com/a', href: 'https://example.com/a' };

  test('paints a link as underlined accent text in a hyperlink where the stream shows links', () => {
    expect(paintLine(['See ', LINK], 16, undefined, true)).toBe(
      `See ${OPEN}\x1b[4m\x1b[34mhttps://example.com/a\x1b[39m\x1b[24m${CLOSE}`
    );
  });

  test('shows the text of a link that differs from its URL, the URL only in the sequence', () => {
    expect(
      paintLine([{ link: 'the manual', href: 'https://example.com/a' }], 256, undefined, true)
    ).toBe(`${OPEN}\x1b[4m\x1b[34mthe manual\x1b[39m\x1b[24m${CLOSE}`);
  });

  test('paints a link in its look, with no hyperlink, where the stream has colour but shows no links', () => {
    expect(paintLine(['See ', LINK], 16)).toBe(
      'See \x1b[4m\x1b[34mhttps://example.com/a\x1b[39m\x1b[24m'
    );
    expect(paintLine(['See ', LINK], 256, undefined, false)).not.toContain('\x1b]8');
  });

  test('writes only the visible text, plain, where the stream has no colour', () => {
    expect(paintLine(['See ', LINK], 0, undefined, false)).toBe('See https://example.com/a');
  });

  test('writes only the visible text, plain, where links are asked for but colour is off', () => {
    expect(paintLine(['See ', LINK], 0, undefined, true)).toBe('See https://example.com/a');
  });

  test('paints the visible text in the link look, not clickable, where colour is forced into a stream that shows no links', () => {
    expect(paintLine([LINK], 16, undefined, false)).toBe(
      '\x1b[4m\x1b[34mhttps://example.com/a\x1b[39m\x1b[24m'
    );
  });

  test.each([
    { why: 'another scheme', href: 'javascript:alert(1)' },
    { why: 'ftp', href: 'ftp://example.com/a' },
    { why: 'a file', href: 'file:///etc/passwd' },
    { why: 'no scheme', href: 'example.com/a' },
    { why: 'a space', href: 'https://example.com/a b' },
    { why: 'a newline', href: 'https://example.com/a\nb' },
    { why: 'an escape that would end the sequence', href: 'https://example.com/\x1b\\\x1b[2J' },
    { why: 'a bell', href: 'https://example.com/\x07' },
    { why: 'a C1 control', href: 'https://example.com/\u009c' },
    { why: 'a bidi control', href: 'https://example.com/‮' },
    { why: 'a line separator', href: 'https://example.com/ ' },
    { why: 'nothing after the scheme', href: 'https://' }
  ])('puts a URL with $why in no escape sequence, the text painted as a link', ({ href }) => {
    const shown = paintLine([{ link: 'the page', href }], 16, undefined, true);

    expect(shown).toBe('\x1b[4m\x1b[34mthe page\x1b[39m\x1b[24m');
    expect(paintLine([{ link: 'the page', href }], 0, undefined, true)).toBe('the page');
  });

  test('puts an uppercase scheme of http or https in a hyperlink', () => {
    expect(paintLine([{ link: 'x', href: 'HTTPS://example.com' }], 16, undefined, true)).toContain(
      '\x1b]8;;HTTPS://example.com\x1b\\'
    );
  });

  test('shows a control in the visible text as its code, with or without links', () => {
    const risky = { link: 'a\x1b[2Jb', href: 'https://example.com/a' };

    expect(paintLine([risky], 0)).toBe('a\\u001b[2Jb');
    expect(paintLine([risky], 16, undefined, true)).toBe(
      `${OPEN}\x1b[4m\x1b[34ma\\u001b[2Jb\x1b[39m\x1b[24m${CLOSE}`
    );
  });
});

describe('paintWrapped', () => {
  test('makes each span safe before measuring it, then paints each line', () => {
    expect(paintWrapped([FAIL, ' ', HANG, 'bell \u0007 here'], 16, 10)).toEqual([
      '\u001b[31m✗\u001b[39m bell',
      '  \\u0007',
      '  here'
    ]);
  });

  test('measures a tab as the space it is drawn as, where the width has a limit', () => {
    expect(paintWrapped(['a\tb c'], 0, 4)).toEqual(['a b', 'c']);
  });

  test('writes a line whole and plain where the stream has no limit and no colour', () => {
    expect(paintWrapped([FAIL, ' ', HANG, 'a\tb'], 0, Infinity)).toEqual(['✗ a\tb']);
  });

  test('makes text safe the way given', () => {
    expect(paintWrapped(['a\tb'], 0, Infinity, printableLine)).toEqual(['a b']);
  });

  test('never breaks a label, and measures it as a badge in colour and as dots without', () => {
    const label = { label: 'failed', tone: 'red' } as const;

    // Coloured: ` failed ` is 8 columns, so `bfloo` and it don't fit in 12 together with a space
    expect(paintWrapped(['bfloo ', label], 16, 12)).toEqual([
      'bfloo',
      '\x1b[1m\x1b[37m\x1b[41m failed \x1b[49m\x1b[39m\x1b[22m'
    ]);
    // Plain: `· failed ·` is 10 columns, and `bfloo ` makes 16
    expect(paintWrapped(['bfloo ', label], 0, 12)).toEqual(['bfloo', '· failed ·']);
    expect(paintWrapped(['bfloo ', label], 0, 16)).toEqual(['bfloo · failed ·']);
  });

  test('makes a link text safe, wraps it as text and paints it as a hyperlink where it can be', () => {
    const link = { link: 'https://example.com/a', href: 'https://example.com/a' };

    expect(paintWrapped(['See ', link], 16, 10, undefined, true)).toEqual([
      'See',
      '\x1b]8;;https://example.com/a\x1b\\\x1b[4m\x1b[34mhttps://example.com/a\x1b[39m\x1b[24m\x1b]8;;\x1b\\'
    ]);
    expect(paintWrapped(['See ', link], 0, 10)).toEqual(['See', 'https://example.com/a']);
  });

  test('makes the continuation prefix safe, and paints it dim in colour', () => {
    expect(
      paintWrapped(['├─────── ', continuation('│\u0007 '), HANG, 'aaaaa bbbbb'], 16, 16)
    ).toEqual(['├─────── aaaaa', '\x1b[2m│\\u0007 \x1b[22m bbbbb']);
  });
});
