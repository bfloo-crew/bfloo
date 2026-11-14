// `inlineCode` on plain and hostile text: fences, padding, and what is written out

import { describe, expect, test } from 'bun:test';

import { inlineCode } from './inline-code.ts';

describe('inlineCode', () => {
  test('wraps plain text in one backtick either side', () => {
    expect(inlineCode('users.email')).toBe('`users.email`');
  });

  test('leaves a pipe, a tag, a mention and Markdown as they are, inside the span', () => {
    expect(inlineCode('a|b')).toBe('`a|b`');
    expect(inlineCode('<img src=x onerror=1>')).toBe('`<img src=x onerror=1>`');
    expect(inlineCode('@octocat')).toBe('`@octocat`');
    expect(inlineCode('# **bold** [x](y)')).toBe('`# **bold** [x](y)`');
    expect(inlineCode('</details>')).toBe('`</details>`');
  });

  test('uses a fence longer than the longest run of backticks inside', () => {
    expect(inlineCode('a`b')).toBe('``a`b``');
    expect(inlineCode('a``b`c')).toBe('```a``b`c```');
  });

  test('pads with a space where a backtick would touch the fence', () => {
    expect(inlineCode('`a')).toBe('`` `a ``');
    expect(inlineCode('a`')).toBe('`` a` ``');
    expect(inlineCode('`')).toBe('`` ` ``');
  });

  test('pads text that starts and ends with a space, which a span would trim', () => {
    expect(inlineCode(' a ')).toBe('`  a  `');
    expect(inlineCode(' a')).toBe('` a`');
  });

  test('writes a newline, a carriage return and a tab out, so the span stays on one line', () => {
    expect(inlineCode('a\nb\r\nc\td')).toBe('`a\\nb\\r\\nc\\td`');
  });

  test('writes other controls and invisible formatting characters out in hex', () => {
    // Built from code points, so this file holds none of them as they are
    const at = (point: number) => `a${String.fromCodePoint(point)}b`;

    expect(inlineCode(at(0))).toBe('`a\\u{0}b`');
    expect(inlineCode(at(0x202e))).toBe('`a\\u{202e}b`');
    expect(inlineCode(at(0x2028))).toBe('`a\\u{2028}b`');
    expect(inlineCode(at(0x2029))).toBe('`a\\u{2029}b`');
  });

  test('shows empty text as two quotes', () => {
    expect(inlineCode('')).toBe('`""`');
  });
});
