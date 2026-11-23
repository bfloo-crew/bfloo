// `isSameFinding` and `acceptedFinding`: telling a record's accepted finding from its finding, a
// copy that keeps its changes, and from another finding

import { describe, expect, test } from 'bun:test';

import { acceptedFinding, isSameFinding } from './accepted.ts';
import { FINDINGS, found } from './review.fixtures.ts';
import type { AcceptedFinding } from './types.ts';

describe('isSameFinding', () => {
  test('is true for a finding and for a record’s copy of it', () => {
    const finding = FINDINGS['column-dropped'];

    expect(isSameFinding(finding, finding)).toBe(true);

    const copy = { ...finding, sentence: 's', docs: 'd' };

    expect(isSameFinding(finding, copy)).toBe(true);
  });

  test('is false for another finding, though it has the same code and facts', () => {
    expect(
      isSameFinding(found('column-dropped', 'danger', 'a'), found('column-dropped', 'danger', 'a'))
    ).toBe(false);
  });
});

describe('acceptedFinding', () => {
  const dropped = FINDINGS['column-dropped'];
  const accepted: AcceptedFinding[] = [{ ...dropped, sentence: 's', docs: 'd', by: 'flag' }];

  test('gives how a finding was accepted', () => {
    expect(acceptedFinding(accepted, dropped)?.by).toBe('flag');
  });

  test('gives nothing for a finding that was not', () => {
    expect(acceptedFinding(accepted, FINDINGS['table-dropped'])).toBeUndefined();
    expect(acceptedFinding([], dropped)).toBeUndefined();
  });
});
