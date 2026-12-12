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

  test('shows a printed definition on one line, a name as it is', () => {
    const printed = "CASE\n    WHEN (a = 'x\ny') THEN 1\n    ELSE 2\nEND";

    expect(PLAIN_MARKS.printed(printed)).toBe("CASE WHEN (a = 'x\ny') THEN 1 ELSE 2 END");
    expect(PLAIN_MARKS.definition(printed)).toBe("CASE WHEN (a = 'x\ny') THEN 1 ELSE 2 END");
    // A name or a label is no definition: it is shown as it is
    expect(PLAIN_MARKS.text('two  words')).toBe('two  words');
  });

  test('puts a definition on one line before it cuts it', () => {
    const spaced = `${'x   '.repeat(DEFINITION_MAX_CHARS)}\n`;

    // The cut counts one space between words, not the blank space the text was printed with
    expect(PLAIN_MARKS.definition(spaced)).toBe(`${'x '.repeat(DEFINITION_MAX_CHARS / 2)}…`);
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
