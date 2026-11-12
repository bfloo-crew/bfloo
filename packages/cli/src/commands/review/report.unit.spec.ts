// `renderReview`'s text, read whole as a person sees it, `exitCodeOf` and `refusal`: a review that
// passes, one with no changes, one that fails, a long list of findings cut, the files written, and
// a refusal as text and as JSON

import { describe, expect, test } from 'bun:test';

import { asVariable, say } from '../../lib/utils/words.ts';
import { render } from '../../output/terminal.ts';
import { findingSentence } from '../../review/finding-words.ts';
import { CHANGES, FINDINGS, recordOf } from '../../review/review.fixtures.ts';
import { SHOWN_FINDINGS } from './constants.ts';
import { exitCodeOf, refusal, renderReview, type WrittenFiles } from './report.ts';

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

describe('refusal', () => {
  const problems = [say`${asVariable('X')} isn't set.`, say`Another one.`];

  test('says each problem on stderr as text, with the code given', () => {
    const outcome = refusal('no_database', problems, 'text', 1);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toEqual([]);
    expect(render(outcome.stderr, 0)).toBe("X isn't set.\nAnother one.\n");
  });

  test('says a problem that holds line breaks a line each, with no escaped break', () => {
    const outcome = refusal(
      'replay_failed',
      [say`It failed.\nThe end of its output:\n   severity: "ERROR"`, say`Another one.`],
      'text',
      1
    );

    expect(outcome.stderr).toHaveLength(4);
    expect(render(outcome.stderr, 0)).toBe(
      'It failed.\nThe end of its output:\n   severity: "ERROR"\nAnother one.\n'
    );
    expect(render(outcome.stderr, 0)).not.toContain('\\u000a');
  });

  test('keeps the marked words of a problem that holds line breaks', () => {
    const outcome = refusal('replay_failed', [say`See ${asVariable('X')}.\nThen stop.`], 'text', 1);

    expect(outcome.stderr).toEqual([
      ['See ', { text: 'X', style: 'variable' }, '.'],
      ['Then stop.']
    ]);
  });

  test('keeps the line breaks of a problem in a JSON document', () => {
    const outcome = refusal('replay_failed', [say`One.\nTwo.`], 'json', 1);

    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({ problems: [{ kind: 'replay_failed', message: 'One.\nTwo.' }] })}\n`
    );
  });

  test('says each problem in a JSON document on stdout, with its kind', () => {
    const outcome = refusal('invalid_option', problems, 'json', 2);

    expect(outcome.exitCode).toBe(2);
    expect(outcome.stderr).toEqual([]);
    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({
        problems: [
          { kind: 'invalid_option', message: "X isn't set." },
          { kind: 'invalid_option', message: 'Another one.' }
        ]
      })}\n`
    );
  });
});
