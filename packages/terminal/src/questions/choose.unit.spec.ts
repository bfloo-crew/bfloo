// `chooseQuestion`: numbered rows lined up, a choice's number typed, Enter alone the default

import { describe, expect, test } from 'bun:test';

import { HANG } from '../constants.ts';
import { type Choice, chooseQuestion } from './choose.ts';

// Three addresses to pick from, the first's variable in its look
const CHOICES: Choice<string>[] = [
  {
    label: [{ text: 'DATABASE_URL', look: 'purple' }, ', in .env.local and .env'],
    value: 'database'
  },
  { label: ['POSTGRES_URL, in .env'], value: 'postgres' },
  { label: ['PGHOST and the rest, in the shell'], value: 'pg' }
];

describe('chooseQuestion', () => {
  test('shows each choice on a numbered row, its label in its looks and hung under itself, the default as the hint', () => {
    const question = chooseQuestion({ text: 'Which address?', choices: CHOICES, default: 1 });

    expect({ hint: question.hint, rows: question.rows }).toEqual({
      hint: '2',
      rows: [
        ['1  ', HANG, { text: 'DATABASE_URL', look: 'purple' }, ', in .env.local and .env'],
        ['2  ', HANG, 'POSTGRES_URL, in .env'],
        ['3  ', HANG, 'PGHOST and the rest, in the shell']
      ]
    });
  });

  test('gives the question the lines above it, for the prompter to show first', () => {
    expect(
      chooseQuestion({ text: 'Which address?', choices: CHOICES, above: [['Found three.']] }).above
    ).toEqual([['Found three.']]);
  });

  test('lines the labels up past nine choices', () => {
    const choices = Array.from({ length: 10 }, (_, index) => ({
      label: [`c${index}`],
      value: index
    }));

    expect(chooseQuestion({ text: 'Which?', choices }).rows?.slice(8)).toEqual([
      [' 9  ', HANG, 'c8'],
      ['10  ', HANG, 'c9']
    ]);
  });

  test.each([
    { line: '', answer: 'database' },
    { line: '2', answer: 'postgres' },
    { line: ' 3 ', answer: 'pg' },
    { line: '03', answer: 'pg' }
  ])("reads '$line' as $answer", ({ line, answer }) => {
    expect(chooseQuestion({ text: 'Which address?', choices: CHOICES }).read(line)).toEqual({
      answer
    });
  });

  test.each(['0', '4', '-1', '1.5', 'two', 'DATABASE_URL'])(
    "asks again for '%s', saying which numbers there are",
    (line) => {
      expect(chooseQuestion({ text: 'Which address?', choices: CHOICES }).read(line)).toEqual({
        problem: 'Type a number from 1 to 3, or press Enter for 1.'
      });
    }
  );

  test.each([
    { case: 'no choices', choices: [], default: undefined, said: '0 of 0' },
    { case: 'a default past the last', choices: CHOICES, default: 3, said: '3 of 3' }
  ])('refuses $case, as a bug', ({ choices, default: fallback, said }) => {
    expect(() => chooseQuestion({ text: 'Which?', choices, default: fallback })).toThrow(
      new Error(`A choice question needs choices, its default among them: ${said}.`)
    );
  });
});
