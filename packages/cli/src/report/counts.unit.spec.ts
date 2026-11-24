// `recordCounts`: the changes and each severity of a record, a zero dim, the dangers saying how many
// were accepted when any were

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { CHANGES, FINDINGS, recordOf } from '../review/review.fixtures.ts';
import { recordCounts } from './counts.ts';

describe('recordCounts', () => {
  test('counts the changes and each severity, in the singular for one and the plural for zero', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    expect(render([recordCounts(record)], 0)).toBe(
      '1 change   ✗ 1 danger   ⚠ 0 warnings   • 1 note\n'
    );
  });

  test('says how many dangers were accepted after the dangers, when any were', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
      accepted: [
        {
          finding: FINDINGS['column-dropped'],
          match: 'exact',
          entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true }
        }
      ]
    });

    expect(render([recordCounts(record)], 0)).toBe(
      '0 changes   ✗ 2 dangers (1 accepted)   ⚠ 0 warnings   • 0 notes\n'
    );
  });

  test('says nothing of accepting when none were accepted', () => {
    expect(
      render([recordCounts(recordOf({ findings: [FINDINGS['column-dropped']] }))], 0)
    ).not.toContain('accepted');
  });
});
