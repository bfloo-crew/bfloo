// `urlLink`: a URL as a link whose text is the URL, clickable on a terminal that shows links and
// plain, in full, anywhere else

import { describe, expect, test } from 'bun:test';

import { urlLink } from './links.ts';
import { render } from './terminal.ts';

// The manual's page, a URL that may go in a hyperlink
const URL = 'https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md';

describe('urlLink', () => {
  test('is a link whose text is the URL itself', () => {
    expect(urlLink(URL)).toEqual({ link: URL, href: URL });
  });

  test('is clickable, underlined and blue, on a terminal in colour that shows links', () => {
    expect(render([['See ', urlLink(URL)]], 16, 120, true)).toBe(
      `See \x1b]8;;${URL}\x1b\\\x1b[4m\x1b[34m${URL}\x1b[39m\x1b[24m\x1b]8;;\x1b\\\n`
    );
  });

  test('is the URL in full, plain, in a pipe', () => {
    expect(render([['See ', urlLink(URL)]], 0)).toBe(`See ${URL}\n`);
  });

  test('is the URL in full, with no codes, on a terminal that shows no links', () => {
    expect(render([['See ', urlLink(URL)]], 16, 120)).toBe(`See ${URL}\n`);
  });

  test('is the text alone where the URL is not one that may go in an escape sequence', () => {
    const bad = urlLink('javascript:alert(1)');

    expect(render([[bad]], 16, 80, true)).toBe('javascript:alert(1)\n');
  });
});
