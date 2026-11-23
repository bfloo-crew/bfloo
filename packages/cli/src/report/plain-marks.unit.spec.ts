// `PLAIN_MARKS` and `unstopped`: what a team wrote shown as plain text for the tree, and a sentence
// without its closing stop

import { describe, expect, test } from 'bun:test';

import { DEFINITION_MAX_CHARS } from '../review/constants.ts';
import { PLAIN_MARKS, unstopped } from './plain-marks.ts';

describe('PLAIN_MARKS', () => {
  test('shows a table without `public.` and with any other schema, with no code span', () => {
    expect(PLAIN_MARKS.table({ namespace: 'public', name: 'users' })).toBe('users');
    expect(PLAIN_MARKS.table({ namespace: 'audit', name: 'events' })).toBe('audit.events');
  });

  test('shows a name as it is and a definition cut to the length a sentence carries', () => {
    expect(PLAIN_MARKS.text('varchar(255)')).toBe('varchar(255)');
    expect(PLAIN_MARKS.definition('x'.repeat(DEFINITION_MAX_CHARS + 1))).toBe(
      `${'x'.repeat(DEFINITION_MAX_CHARS)}…`
    );
  });
});

describe('unstopped', () => {
  test('takes off the one closing stop', () => {
    expect(unstopped('It waits. It fails.')).toBe('It waits. It fails');
  });

  test('leaves a sentence with no closing stop as it is', () => {
    expect(unstopped('It waits')).toBe('It waits');
  });
});
