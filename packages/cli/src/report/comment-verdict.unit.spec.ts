// `commentVerdict` and `verdictMarkdown`: which banner a record gets, and the sentence under it
// for every outcome: a failure, the three cases of dangers accepted (with warnings and notes too),
// a pass with warnings or notes, a pass with changes only and a pass with no change

import { describe, expect, test } from 'bun:test';

import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { CHANGES, FINDINGS, found, recordOf } from '../review/review.fixtures.ts';
import type {
  AcceptedEntry,
  FileAcceptance,
  RecordFinding,
  ReviewRecord
} from '../review/types.ts';
import { commentVerdict, verdictMarkdown } from './comment-verdict.ts';

// The file's path as the comment names it
const FILE = 'bfloo/accepted-dangers.yaml';

// A danger the file accepts, by an entry that is new in the pull request or one from before it
function accepted(code: 'column-dropped' | 'table-dropped', fresh: boolean): FileAcceptance {
  const entry: AcceptedEntry = {
    path: FILE,
    line: entryFor(code).line,
    reason: 'Safe.',
    new: fresh
  };
  return { finding: DANGERS[code], match: 'exact', entry };
}

// A record whose findings are the given dangers, accepted by the given entries, and warnings
function reviewed(
  acceptances: FileAcceptance[],
  extra: { warnings?: number; notes?: number } = {}
) {
  const warnings = Array.from({ length: extra.warnings ?? 0 }, (_, n) =>
    found('column-renamed', 'warning', `w${n}`, { before: 'a', after: 'b' })
  );
  const notes = Array.from({ length: extra.notes ?? 0 }, (_, n) =>
    found('default-removed', 'note', `n${n}`, { before: '1' })
  );
  return recordOf({
    findings: [...acceptances.map(({ finding }) => finding), ...warnings, ...notes],
    accepted: acceptances
  });
}

// The record with one more danger, accepted by `--accept-danger` as `bfloo gate` records it
function withFlagged(record: ReviewRecord, code: 'column-dropped' | 'table-dropped'): ReviewRecord {
  const [made] = recordOf({ findings: [DANGERS[code]] }).findings;
  if (made === undefined) throw new Error('the record has no finding');
  const extra: RecordFinding = { ...made, accepted: { by: 'flag' } };
  return {
    ...record,
    findings: [...record.findings, extra],
    counts: {
      ...record.counts,
      danger: record.counts.danger + 1,
      accepted: record.counts.accepted + 1
    }
  };
}

// A record whose dangers are all accepted by the option alone
function flagged(codes: ('column-dropped' | 'table-dropped')[]): ReviewRecord {
  return codes.reduce(withFlagged, recordOf());
}

describe('commentVerdict', () => {
  test('is passed for a pass, whatever warnings and notes it holds', () => {
    expect(commentVerdict(recordOf())).toBe('passed');
    expect(commentVerdict(recordOf({ findings: [FINDINGS['table-renamed']] }))).toBe('passed');
  });

  test('is accepted for a pass that let any danger through', () => {
    expect(commentVerdict(reviewed([accepted('column-dropped', true)]))).toBe('accepted');
  });

  test('is failed for a failure, even when one of its dangers is accepted', () => {
    const record = recordOf({
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped']],
      accepted: [accepted('column-dropped', true)]
    });

    expect(commentVerdict(record)).toBe('failed');
  });
});

describe('verdictMarkdown', () => {
  test('says how many dangers block a failure, in the plural', () => {
    const record = recordOf({
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped'], DANGERS['type-changed']]
    });

    expect(verdictMarkdown(record, FILE)).toBe('**Failed:** 3 dangers block this pull request.');
  });

  test('says blocks for one danger', () => {
    expect(verdictMarkdown(recordOf({ findings: [DANGERS['column-dropped']] }), FILE)).toBe(
      '**Failed:** 1 danger blocks this pull request.'
    );
  });

  test('counts only the dangers no entry accepts in a failure', () => {
    const record = recordOf({
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped']],
      accepted: [accepted('column-dropped', true)]
    });

    expect(verdictMarkdown(record, FILE)).toBe('**Failed:** 1 danger blocks this pull request.');
  });

  test('says a danger a new entry accepts, and what the approver is to check', () => {
    expect(verdictMarkdown(reviewed([accepted('column-dropped', true)]), FILE)).toBe(
      '**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.'
    );
  });

  test('says several dangers new entries accept, with each reason', () => {
    const record = reviewed([accepted('column-dropped', true), accepted('table-dropped', true)]);

    expect(verdictMarkdown(record, FILE)).toBe(
      '**Passed:** 2 dangers accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if each reason holds.'
    );
  });

  test('names the file by the path it is given, in a code span', () => {
    expect(
      verdictMarkdown(
        reviewed([accepted('column-dropped', true)]),
        'apps/api/bfloo/accepted-dangers.yaml'
      )
    ).toContain('accepted by `apps/api/bfloo/accepted-dangers.yaml`.');
  });

  test('says a danger an earlier entry accepts, and to check that its reason still holds', () => {
    expect(verdictMarkdown(reviewed([accepted('column-dropped', false)]), FILE)).toBe(
      '**Passed:** 1 danger accepted by an entry from before this pull request. Check that its reason still holds.'
    );
  });

  test('says several dangers earlier entries accept in the plural', () => {
    const record = reviewed([accepted('column-dropped', false), accepted('table-dropped', false)]);

    expect(verdictMarkdown(record, FILE)).toBe(
      '**Passed:** 2 dangers accepted by an entry from before this pull request. Check that each reason still holds.'
    );
  });

  test('says how many of the accepted dangers an earlier entry accepts, when both kinds do', () => {
    const record = reviewed([accepted('column-dropped', true), accepted('table-dropped', false)]);

    expect(verdictMarkdown(record, FILE)).toBe(
      '**Passed:** 2 dangers accepted, 1 of them by an entry from before this pull request. Approve it only if each reason holds.'
    );
  });

  test('names no file for dangers only the option accepted', () => {
    expect(verdictMarkdown(flagged(['column-dropped']), FILE)).toBe(
      '**Passed:** 1 danger accepted. Approve it only if each reason holds.'
    );
  });

  test('names no file for a danger the option accepted beside one a new entry accepts', () => {
    const record = withFlagged(reviewed([accepted('column-dropped', true)]), 'table-dropped');

    expect(verdictMarkdown(record, FILE)).toBe(
      '**Passed:** 2 dangers accepted. Approve it only if each reason holds.'
    );
  });

  test('says how many an earlier entry accepts beside one the option accepted', () => {
    const record = withFlagged(reviewed([accepted('column-dropped', false)]), 'table-dropped');

    expect(verdictMarkdown(record, FILE)).toBe(
      '**Passed:** 2 dangers accepted, 1 of them by an entry from before this pull request. Approve it only if each reason holds.'
    );
  });

  test('adds the warnings and notes to read after the accepted dangers, only the kinds there are', () => {
    expect(
      verdictMarkdown(reviewed([accepted('column-dropped', true)], { warnings: 2 }), FILE)
    ).toBe(
      '**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`; 2 warnings to read. Approve this pull request only if its reason holds.'
    );
    expect(
      verdictMarkdown(
        reviewed([accepted('column-dropped', false)], { warnings: 1, notes: 3 }),
        FILE
      )
    ).toBe(
      '**Passed:** 1 danger accepted by an entry from before this pull request; 1 warning and 3 notes to read. Check that its reason still holds.'
    );
  });

  test('says no dangers and what there is to read, for a pass with warnings and notes', () => {
    const record = recordOf({
      findings: [
        found('column-renamed', 'warning', 'a', { before: 'x', after: 'a' }),
        found('column-renamed', 'warning', 'b', { before: 'y', after: 'b' }),
        found('default-removed', 'note', 'c', { before: '1' })
      ]
    });

    expect(verdictMarkdown(record, FILE)).toBe(
      '**Passed:** no dangers in tables, columns, constraints, indexes and enum types; 2 warnings and 1 note to read.'
    );
  });

  test('says only the kind there is, a warning or a note', () => {
    const warning = recordOf({
      findings: [found('column-renamed', 'warning', 'a', { before: 'x', after: 'a' })]
    });
    const note = recordOf({ findings: [found('default-removed', 'note', 'c', { before: '1' })] });

    expect(verdictMarkdown(warning, FILE)).toEndWith('; 1 warning to read.');
    expect(verdictMarkdown(note, FILE)).toEndWith('; 1 note to read.');
  });

  test('says nothing destructive or risky was found, for a pass with changes and no finding', () => {
    expect(verdictMarkdown(recordOf({ changes: [CHANGES['table-added']] }), FILE)).toBe(
      '**Passed:** nothing destructive or risky found in tables, columns, constraints, indexes and enum types.'
    );
  });

  test('says no change was found in what is compared, for a pass with no change', () => {
    expect(verdictMarkdown(recordOf(), FILE)).toBe(
      '**Passed:** no change to the tables, columns, constraints, indexes and enum types compared. [What it does not check](#user-content-bfloo-not-checked)'
    );
  });

  test('links only the pass with no change, with GitHub’s prefix on the anchor’s name', () => {
    const changed = verdictMarkdown(recordOf({ changes: [CHANGES['table-added']] }), FILE);

    expect(verdictMarkdown(recordOf(), FILE)).toContain('(#user-content-bfloo-not-checked)');
    expect(changed).not.toContain('](');
  });
});
