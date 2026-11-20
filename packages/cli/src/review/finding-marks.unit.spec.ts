// `CODE_MARKS`, `PLAIN_MARKS` and `unstopped`: what a team wrote shown in a code span for the
// comment and as plain text for the tree, and a sentence without its closing stop

import { describe, expect, test } from 'bun:test';

import { DEFINITION_MAX_CHARS } from './constants.ts';
import { CODE_MARKS, PLAIN_MARKS, unstopped } from './finding-marks.ts';

describe('CODE_MARKS', () => {
  test('shows a table, a name and a definition in code spans', () => {
    const audit = { namespace: 'audit', name: 'events' };

    expect(CODE_MARKS.table(audit)).toBe('`audit.events`');
    expect(CODE_MARKS.text('text')).toBe('`text`');
    expect(CODE_MARKS.definition('UNIQUE (a)')).toBe('`UNIQUE (a)`');
  });
});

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
