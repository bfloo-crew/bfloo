// `renderGate`'s text, read whole as a person sees it, and `exitCodeOf`: a gate that passes, one
// blocked by drift, one blocked by a danger, both, a danger accepted, long lists cut, the tables
// left out, and the record's file

import { describe, expect, test } from 'bun:test';

import { render } from '../../output/terminal.ts';
import { FINDINGS_DOCS, SHOWN_LEFT_OUT } from '../../review/constants.ts';
import { driftLine } from '../../review/drift-words.ts';
import { findingSentence } from '../../review/finding-words.ts';
import { LEFT_OUT_INTRO, leftOutSentence } from '../../review/report-words.ts';
import { at, CHANGES, FINDINGS, gateRecordWith, indexOf } from '../../review/review.fixtures.ts';
import { SHOWN_DRIFT, SHOWN_FINDINGS } from './constants.ts';
import { exitCodeOf, renderGate } from './report.ts';

// The text of a gate as a person reads it
function shown(record: ReturnType<typeof gateRecordWith>, written?: string): string {
  return render(renderGate(record, written), 0);
}

// The line after the findings, which says where each is told
const DOCS_LINE = `What each finding means: ${FINDINGS_DOCS}`;

// The line every gate names what it checked in
const CHECKED =
  'Checked the production database against main (aaaaaaa), deploying feat/x (bbbbbbb).';

describe('renderGate', () => {
  test('says a gate with nothing to block passes, naming what it checked', () => {
    const record = gateRecordWith();

    expect(shown(record)).toBe(
      [
        'bfloo gate: passed',
        'Nothing blocks this deploy.',
        CHECKED,
        'Drift: 0. Changes: 0. Findings: danger 0, warning 0, note 0.',
        '',
        'No schema changes.',
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('lists drift in the words of a comparison, and says no switch lets it through', () => {
    const record = gateRecordWith({ drift: [CHANGES['column-added']] });

    expect(shown(record)).toBe(
      [
        'bfloo gate: blocked',
        'Blocked: the target differs from what main deploys. Nothing lets drift through; put the target right, or deploy what it holds.',
        CHECKED,
        'Drift: 1. Changes: 0. Findings: danger 0, warning 0, note 0.',
        '',
        'The target differs from what main deploys:',
        `  ${driftLine(CHANGES['column-added'])}`,
        '',
        'No schema changes.',
        ''
      ].join('\n')
    );
    // The line itself, so the words are held apart from the function that builds them
    expect(shown(record)).toContain(
      '  Column `users.age` exists only on the target (`integer`, NOT NULL, default `0`).'
    );
    expect(exitCodeOf(record)).toBe(1);
  });

  test('tells an index that is invalid on the target and valid at the base as drift', () => {
    // The drift runs from what the base makes to the target, so the index becomes INVALID
    const record = gateRecordWith({
      drift: [
        {
          type: 'index-changed',
          table: at('pet'),
          before: indexOf('pet_name_idx', 'CREATE INDEX pet_name_idx ON public.pet (name)'),
          after: indexOf('pet_name_idx', 'CREATE INDEX pet_name_idx ON public.pet (name)', {
            valid: false
          }),
          fields: ['valid']
        }
      ]
    });

    expect(shown(record)).toContain(
      [
        'The target differs from what main deploys:',
        '  Index `pet_name_idx` on `pet` changes: it becomes INVALID.',
        ''
      ].join('\n')
    );
  });

  test('blocks on a danger, tells each finding in review words, and names the switch', () => {
    const record = gateRecordWith({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    expect(shown(record)).toBe(
      [
        'bfloo gate: blocked',
        'Blocked: 1 danger finding. --accept-danger, set only in a job a person approved, lets them through.',
        CHECKED,
        'Drift: 0. Changes: 1. Findings: danger 1, warning 0, note 1.',
        '',
        `danger: ${findingSentence(FINDINGS['column-dropped'])} (column-dropped)`,
        `note: ${findingSentence(FINDINGS['default-removed'])} (default-removed)`,
        DOCS_LINE,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(1);
  });

  test('passes with a constraint warning and an index note, told in review words', () => {
    const record = gateRecordWith({
      changes: [CHANGES['constraint-removed'], CHANGES['index-added']],
      findings: [FINDINGS['constraint-removed'], FINDINGS['index-added']]
    });

    expect(shown(record)).toBe(
      [
        'bfloo gate: passed',
        'Nothing blocks this deploy.',
        CHECKED,
        'Drift: 0. Changes: 2. Findings: danger 0, warning 1, note 1.',
        '',
        `warning: ${findingSentence(FINDINGS['constraint-removed'])} (constraint-removed)`,
        `note: ${findingSentence(FINDINGS['index-added'])} (index-added)`,
        DOCS_LINE,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('says both reasons when there is drift and a danger', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']]
    });

    expect(shown(record)).toContain('Blocked: the target differs');
    expect(shown(record)).toContain('Blocked: 1 danger finding.');
  });

  test('passes a danger accepted, saying plainly what was let through and marking it', () => {
    const record = gateRecordWith({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped']],
      acceptDanger: true
    });

    expect(shown(record)).toBe(
      [
        'bfloo gate: passed',
        'Nothing blocks this deploy.',
        CHECKED,
        'Drift: 0. Changes: 1. Findings: danger 1, warning 0, note 0.',
        '',
        `danger (accepted): ${findingSentence(FINDINGS['column-dropped'])} (column-dropped)`,
        DOCS_LINE,
        '',
        '--accept-danger let 1 danger finding through; the approval of the job that set it stands for them.',
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('does not let drift through with a danger accepted', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']],
      acceptDanger: true
    });

    expect(shown(record)).toBe(
      [
        'bfloo gate: blocked',
        'Blocked: the target differs from what main deploys. Nothing lets drift through; put the target right, or deploy what it holds.',
        CHECKED,
        'Drift: 1. Changes: 0. Findings: danger 1, warning 0, note 0.',
        '',
        'The target differs from what main deploys:',
        `  ${driftLine(CHANGES['table-removed'])}`,
        '',
        `danger (accepted): ${findingSentence(FINDINGS['column-dropped'])} (column-dropped)`,
        DOCS_LINE,
        '',
        '--accept-danger accepted 1 danger finding, but the drift above still blocks this deploy.',
        ''
      ].join('\n')
    );
  });

  test('says changes without findings found no destructive or risky steps', () => {
    const record = gateRecordWith({ changes: [CHANGES['table-added']] });

    expect(shown(record)).toContain('No destructive or risky steps found.');
  });

  test('names no page when there is no finding, and one line for the page when there is', () => {
    const none = gateRecordWith({ changes: [CHANGES['table-added']] });
    const some = gateRecordWith({ findings: [FINDINGS['table-renamed']] });

    expect(shown(none)).not.toContain('What each finding means');
    expect(
      shown(some)
        .split('\n')
        .filter((line) => line === DOCS_LINE)
    ).toHaveLength(1);
  });

  test('cuts a long list of drift and of findings, counting the rest', () => {
    const record = gateRecordWith({
      drift: Array.from({ length: SHOWN_DRIFT + 1 }, () => CHANGES['column-added']),
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['table-renamed'])
    });

    expect(shown(record)).toContain('  And 1 more difference.');
    expect(shown(record)).toContain('And 2 more findings.');
  });

  test('lists the tables left out in the review comment’s words, and counts the rest', () => {
    const record = gateRecordWith({
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }],
      targetLeftOut: Array.from({ length: SHOWN_LEFT_OUT }, (_, n) => ({
        namespace: 'public',
        name: `ext${String(n).padStart(2, '0')}`,
        why: 'extension' as const,
        extension: 'postgis'
      }))
    });

    expect(shown(record)).toContain(
      [
        'No schema changes.',
        '',
        LEFT_OUT_INTRO,
        `  ${leftOutSentence({ namespace: 'bfloo', name: 'runs', why: 'bfloo' })}`
      ].join('\n')
    );
    expect(shown(record)).toContain('  And 1 more table.');
  });

  test('says nothing of left-out tables when there are none', () => {
    expect(shown(gateRecordWith())).not.toContain(LEFT_OUT_INTRO);
  });

  test('says where the record was written', () => {
    expect(shown(gateRecordWith(), 'out/record.json')).toEndWith(
      ['No schema changes.', '', 'Wrote the record to out/record.json.', ''].join('\n')
    );
  });
});
