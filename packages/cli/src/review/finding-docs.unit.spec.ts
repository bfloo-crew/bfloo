// `findingDocs`: the findings page's URL with the finding's code as the anchor

import { describe, expect, test } from 'bun:test';

import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import { FINDINGS_DOCS } from './constants.ts';
import { findingDocs } from './finding-docs.ts';

describe('findingDocs', () => {
  test('is the findings page and the code as the anchor', () => {
    expect(findingDocs('column-dropped')).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/findings.md#column-dropped'
    );
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'ends $code with its own anchor',
    ({ code }) => {
      expect(findingDocs(code)).toBe(`${FINDINGS_DOCS}#${code}`);
    }
  );
});
