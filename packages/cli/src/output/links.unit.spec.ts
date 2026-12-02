// `urlLink`: a URL as a link whose text is the URL, clickable on a terminal that shows links,
// painted as a link wherever there is colour, and plain, in full, with none

import { describe, expect, test } from 'bun:test';

import { urlLink } from './links.ts';
import { render } from './terminal.ts';

// The manual's page, a URL that may go in a hyperlink
const URL = 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/findings.md';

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

  test('is the URL in full, underlined and blue but not clickable, where colour is on and links are not shown', () => {
    expect(render([['See ', urlLink(URL)]], 16, 120)).toBe(
      `See \x1b[4m\x1b[34m${URL}\x1b[39m\x1b[24m\n`
    );
  });

  test('is the text painted as a link, with no sequence, where the URL is not one that may go in an escape sequence', () => {
    const bad = urlLink('javascript:alert(1)');

    expect(render([[bad]], 16, 80, true)).toBe(
      '\x1b[4m\x1b[34mjavascript:alert(1)\x1b[39m\x1b[24m\n'
    );
  });
});
