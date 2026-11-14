// `renderReview`'s text, read whole as a person sees it, and `exitCodeOf`: a review that passes,
// one with no changes, one that fails, a long list of findings cut, and the files written

import { describe, expect, test } from 'bun:test';

import { render } from '../../output/terminal.ts';
import { findingSentence } from '../../review/finding-words.ts';
import { CHANGES, FINDINGS, recordOf } from '../../review/review.fixtures.ts';
import { SHOWN_FINDINGS } from './constants.ts';
import { exitCodeOf, renderReview, type WrittenFiles } from './report.ts';

// The text of a review as a person reads it
function shown(record: ReturnType<typeof recordOf>, written: WrittenFiles = {}): string {
  return render(renderReview(record, written), 0);
}

describe('renderReview', () => {
  test('says a review with no changes found no schema changes', () => {
    expect(shown(recordOf())).toBe(
      [
        'bfloo review: passed',
        'Compared aaaaaaa (merge base of main) with feat/x (bbbbbbb).',
        'Changes: 0. Findings: danger 0, warning 0, note 0.',
        '',
        'No schema changes.',
        ''
      ].join('\n')
    );
  });

  test('says a review with changes and no findings found no destructive or risky steps', () => {
    const record = recordOf({ changes: [CHANGES['table-added']] });

    expect(shown(record)).toContain('Changes: 1.');
    expect(shown(record)).toContain('No destructive or risky steps found.');
    expect(exitCodeOf(record)).toBe(0);
  });

  test("tells each finding as its severity and review's sentence, and fails on a danger", () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    expect(shown(record)).toBe(
      [
        'bfloo review: failed',
        'Compared aaaaaaa (merge base of main) with feat/x (bbbbbbb).',
        'Changes: 1. Findings: danger 1, warning 0, note 1.',
        '',
        `danger: ${findingSentence(FINDINGS['column-dropped'])}`,
        `note: ${findingSentence(FINDINGS['default-removed'])}`,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(1);
  });

  test('lists the first findings and counts the rest', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const lines = shown(record).split('\n');

    expect(lines.filter((line) => line.startsWith('note: '))).toHaveLength(SHOWN_FINDINGS);
    expect(lines.slice(-3)).toEqual([
      `note: ${findingSentence(FINDINGS['default-removed'])}`,
      'And 2 more findings.',
      ''
    ]);
  });

  test('says one finding more than it lists in the singular', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 1 }, () => FINDINGS['default-removed'])
    });

    expect(shown(record)).toBe(
      [
        'bfloo review: passed',
        'Compared aaaaaaa (merge base of main) with feat/x (bbbbbbb).',
        `Changes: 0. Findings: danger 0, warning 0, note ${SHOWN_FINDINGS + 1}.`,
        '',
        ...Array.from(
          { length: SHOWN_FINDINGS },
          () => `note: ${findingSentence(FINDINGS['default-removed'])}`
        ),
        'And 1 more finding.',
        ''
      ].join('\n')
    );
  });

  test('lists exactly the findings it shows, with no count line', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS }, () => FINDINGS['default-removed'])
    });
    const lines = shown(record).split('\n');

    expect(lines.filter((line) => line.startsWith('note: '))).toHaveLength(SHOWN_FINDINGS);
    expect(lines.some((line) => line.startsWith('And '))).toBe(false);
  });

  test('passes with exit code 0 on warnings and notes, listing them', () => {
    const record = recordOf({
      findings: [FINDINGS['column-renamed'], FINDINGS['default-removed']]
    });

    expect(exitCodeOf(record)).toBe(0);
    expect(shown(record)).toContain('bfloo review: passed');
    expect(shown(record)).toContain(`warning: ${findingSentence(FINDINGS['column-renamed'])}`);
    expect(shown(record)).toContain(`note: ${findingSentence(FINDINGS['default-removed'])}`);
  });

  test('says where the files were written', () => {
    expect(shown(recordOf(), { comment: 'out/comment.md', record: 'record.json' })).toEndWith(
      [
        'No schema changes.',
        '',
        'Wrote the comment to out/comment.md.',
        'Wrote the record to record.json.',
        ''
      ].join('\n')
    );
  });

  test('says only the file that was written', () => {
    expect(shown(recordOf(), { comment: 'out/comment.md' })).toEndWith(
      ['No schema changes.', '', 'Wrote the comment to out/comment.md.', ''].join('\n')
    );
    expect(shown(recordOf(), { record: 'record.json' })).toEndWith(
      ['No schema changes.', '', 'Wrote the record to record.json.', ''].join('\n')
    );
  });
});
