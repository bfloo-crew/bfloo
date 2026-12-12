// `CODE_MARKS`: what a team wrote shown in a code span, for the comment and the record's sentence

import { describe, expect, test } from 'bun:test';

import { CODE_MARKS } from './finding-marks.ts';

describe('CODE_MARKS', () => {
  test('shows a table, a name and a definition in code spans', () => {
    const audit = { namespace: 'audit', name: 'events' };

    expect(CODE_MARKS.table(audit)).toBe('`audit.events`');
    expect(CODE_MARKS.text('text')).toBe('`text`');
    expect(CODE_MARKS.definition('UNIQUE (a)')).toBe('`UNIQUE (a)`');
  });

  test('shows a printed text and a definition in a code span with their line breaks written out', () => {
    expect(CODE_MARKS.printed('CASE\n  WHEN a THEN 1 END')).toBe('`CASE\\n  WHEN a THEN 1 END`');
    expect(CODE_MARKS.definition('CHECK (a\n  > 0)')).toBe('`CHECK (a\\n  > 0)`');
  });
});
