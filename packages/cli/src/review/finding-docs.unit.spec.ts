// `findingDocs`: the findings page's URL with the finding's code as the anchor

import { describe, expect, test } from 'bun:test';

import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import { FINDINGS_DOCS } from '../test/manual.fixtures.ts';
import { findingDocs } from './finding-docs.ts';

describe('findingDocs', () => {
  test('is the findings page and the code as the anchor', () => {
    expect(findingDocs('column-dropped', '0.0.0-dev')).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/findings.md#column-dropped'
    );
  });

  test('is the findings page at the tag of the version that made the record', () => {
    expect(findingDocs('column-dropped', '0.1.0')).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/findings.md#column-dropped'
    );
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'ends $code with its own anchor',
    ({ code }) => {
      expect(findingDocs(code, '0.0.0-dev')).toBe(`${FINDINGS_DOCS}#${code}`);
    }
  );
});
