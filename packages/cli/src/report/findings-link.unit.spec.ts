// `findingsLink`: the line that says where each finding is told, the URL a link

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { FINDINGS_DOCS } from '../test/manual.fixtures.ts';
import { findingsLink } from './findings-link.ts';

describe('findingsLink', () => {
  test('says where each finding is told, the page’s URL in full', () => {
    expect(render([findingsLink('0.0.0-dev')], 0)).toBe(
      `What each finding means: ${FINDINGS_DOCS}\n`
    );
  });

  test('makes the URL a link on a stream that shows links', () => {
    expect(findingsLink('0.0.0-dev')).toEqual([
      'What each finding means: ',
      { link: FINDINGS_DOCS, href: FINDINGS_DOCS }
    ]);
  });
});
