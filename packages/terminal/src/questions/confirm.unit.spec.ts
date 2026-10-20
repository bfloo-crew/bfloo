// `confirmQuestion`: yes or no, the default in the hint's capitals, and other answers typed as a
// word or its first letter

import { describe, expect, test } from 'bun:test';

import { confirmQuestion } from './confirm.ts';

// A question with yes as its default, and edit as another answer
const WRITE = confirmQuestion({ text: 'Write it?', default: true, others: ['edit'] });

describe('confirmQuestion', () => {
  test.each([
    { default: true, others: [], hint: 'Y/n' },
    { default: false, others: [], hint: 'y/N' },
    { default: true, others: ['edit'], hint: 'Y/n, e to edit' },
    { default: true, others: ['edit', 'skip'], hint: 'Y/n, e to edit, s to skip' }
  ])('shows $hint as the hint', ({ default: fallback, others, hint }) => {
    expect(confirmQuestion({ text: 'Write it?', default: fallback, others }).hint).toBe(hint);
  });

  test.each([
    { line: '', answer: true },
    { line: 'y', answer: true },
    { line: 'Yes', answer: true },
    { line: ' n ', answer: false },
    { line: 'NO', answer: false },
    { line: 'e', answer: 'edit' },
    { line: 'Edit', answer: 'edit' }
  ])("reads '$line' as $answer", ({ line, answer }) => {
    expect(WRITE.read(line)).toEqual({ answer });
  });

  test('gives the question the lines above it, and whether it takes only a fresh answer', () => {
    expect(
      confirmQuestion({ text: 'Write it?', default: true, above: [['The plan.']], fresh: true })
    ).toEqual({
      text: 'Write it?',
      hint: 'Y/n',
      above: [['The plan.']],
      fresh: true,
      read: expect.any(Function)
    });
  });

  test('takes no for Enter alone when no is the default', () => {
    expect(confirmQuestion({ text: 'Overwrite?', default: false }).read('')).toEqual({
      answer: false
    });
  });

  test.each([
    { others: [], said: 'Type y or n, or press Enter for y.' },
    { others: ['edit'], said: 'Type y, n or e, or press Enter for y.' }
  ])('asks again for anything else, saying what may be typed: $said', ({ others, said }) => {
    expect(confirmQuestion({ text: 'Write it?', default: true, others }).read('maybe')).toEqual({
      problem: said
    });
  });

  test.each([
    { others: ['yank'], why: 'starting with y', listed: 'yank' },
    { others: ['never'], why: 'starting with n', listed: 'never' },
    { others: ['edit', 'erase'], why: 'sharing a letter', listed: 'edit, erase' },
    { others: ['Edit'], why: 'not in lowercase', listed: 'Edit' },
    { others: [''], why: 'empty', listed: '' }
  ])('refuses another answer $why, as a bug', ({ others, listed }) => {
    expect(() => confirmQuestion({ text: 'Write it?', default: true, others })).toThrow(
      new Error(`Each other answer is a lowercase word with a first letter of its own: ${listed}.`)
    );
  });
});
