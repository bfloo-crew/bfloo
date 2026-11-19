// `renderReview`'s text, read whole as a person sees it, and `exitCodeOf`: a review that passes,
// one with no changes, one that fails, a long list of findings cut, and the files written

import { describe, expect, test } from 'bun:test';

import { render } from '../../output/terminal.ts';
import { FINDINGS_DOCS, SHOWN_LEFT_OUT } from '../../review/constants.ts';
import { findingSentence } from '../../review/finding-words.ts';
import { failsSentence, LEFT_OUT_INTRO, leftOutSentence } from '../../review/report-words.ts';
import { CHANGES, FINDINGS, recordOf } from '../../review/review.fixtures.ts';
import { SHOWN_FINDINGS } from './constants.ts';
import { exitCodeOf, renderReview, type WrittenFiles } from './report.ts';

// The line after the findings, which says where each is told
const DOCS_LINE = `What each finding means: ${FINDINGS_DOCS}`;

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
        'The check fails until the danger findings are fixed.',
        'Compared aaaaaaa (merge base of main) with feat/x (bbbbbbb).',
        'Changes: 1. Findings: danger 1, warning 0, note 1.',
        '',
        `danger: ${findingSentence(FINDINGS['column-dropped'])} (column-dropped)`,
        `note: ${findingSentence(FINDINGS['default-removed'])} (default-removed)`,
        DOCS_LINE,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(1);
  });

  test('says what a failed check means in the comment’s words, and says nothing of it when passed', () => {
    const failed = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped']]
    });
    const passed = recordOf({ changes: [CHANGES['table-added']] });

    expect(shown(failed)).toContain(failsSentence());
    expect(shown(passed)).not.toContain('The check fails');
  });

  test('lists the tables left out in the comment’s words, after the findings', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped']],
      baseLeftOut: [
        { namespace: 'bfloo', name: 'runs', why: 'bfloo' },
        { namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' }
      ]
    });

    expect(shown(record, { record: 'out.json' })).toContain(
      [
        `danger: ${findingSentence(FINDINGS['column-dropped'])} (column-dropped)`,
        DOCS_LINE,
        '',
        LEFT_OUT_INTRO,
        `  ${leftOutSentence({ namespace: 'bfloo', name: 'runs', why: 'bfloo' })}`,
        `  ${leftOutSentence({ namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' })}`,
        '',
        'Wrote the record to out.json.'
      ].join('\n')
    );
    expect(shown(record)).toContain("  `bfloo.runs`: bfloo's own table.");
  });

  test('lists the first left-out tables and counts the rest', () => {
    const baseLeftOut = Array.from({ length: SHOWN_LEFT_OUT + 2 }, (_, at) => ({
      namespace: 'bfloo',
      name: `t${String(at).padStart(2, '0')}`,
      why: 'bfloo' as const
    }));

    const text = shown(recordOf({ baseLeftOut }));

    // The record lists them by name, so the zero-padded names are in the order they were made
    expect(text).toContain(`  \`bfloo.t${SHOWN_LEFT_OUT - 1}\`: bfloo's own table.`);
    expect(text).not.toContain(`t${SHOWN_LEFT_OUT}\``);
    expect(text).toContain('  And 2 more tables.');
  });

  test('says nothing of left-out tables when there are none', () => {
    expect(shown(recordOf())).not.toContain(LEFT_OUT_INTRO);
  });

  test('lists the first findings and counts the rest', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const lines = shown(record).split('\n');

    expect(lines.filter((line) => line.startsWith('note: '))).toHaveLength(SHOWN_FINDINGS);
    expect(lines.slice(-4)).toEqual([
      `note: ${findingSentence(FINDINGS['default-removed'])} (default-removed)`,
      'And 2 more findings.',
      DOCS_LINE,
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
          () => `note: ${findingSentence(FINDINGS['default-removed'])} (default-removed)`
        ),
        'And 1 more finding.',
        DOCS_LINE,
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
    expect(shown(record)).toContain(
      `warning: ${findingSentence(FINDINGS['column-renamed'])} (column-renamed)`
    );
    expect(shown(record)).toContain(
      `note: ${findingSentence(FINDINGS['default-removed'])} (default-removed)`
    );
  });

  test('names the findings page in one closing line, only when there is a finding', () => {
    const some = shown(recordOf({ findings: [FINDINGS['column-renamed']] }));

    expect(some.split('\n').filter((line) => line === DOCS_LINE)).toHaveLength(1);
    expect(shown(recordOf())).not.toContain('What each finding means');
    expect(shown(recordOf({ changes: [CHANGES['table-added']] }))).not.toContain(
      'What each finding means'
    );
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
