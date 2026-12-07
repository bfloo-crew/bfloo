// `acceptedDangersLink`: the line that says where accepting a danger is told, the URL a link

import { describe, expect, test } from 'bun:test';

import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { render } from '../output/terminal.ts';
import { acceptedDangersLink } from './accepted-dangers-link.ts';

describe('acceptedDangersLink', () => {
  test('says where accepting a danger is told, the page’s URL in full', () => {
    expect(render([acceptedDangersLink('0.0.0-dev')], 0)).toBe(
      `How to accept a danger: ${ACCEPTED_DANGERS_DOCS}\n`
    );
  });

  test('makes the URL a link on a stream that shows links', () => {
    expect(acceptedDangersLink('0.0.0-dev')).toEqual([
      'How to accept a danger: ',
      { link: ACCEPTED_DANGERS_DOCS, href: ACCEPTED_DANGERS_DOCS }
    ]);
  });
});
