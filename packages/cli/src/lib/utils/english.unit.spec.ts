// `withFullStop` and `lowercaseFirst`: a sentence ended with its stop, once, and carried on after a
// colon

import { describe, expect, test } from 'bun:test';

import { lowercaseFirst, withFullStop } from './english.ts';

describe('withFullStop', () => {
  test.each([
    { sentence: 'Tabs are not allowed', ended: 'Tabs are not allowed.' },
    { sentence: 'It is closed.', ended: 'It is closed.' },
    { sentence: 'Is it closed?', ended: 'Is it closed?' },
    { sentence: 'Closed!', ended: 'Closed!' }
  ])("ends '$sentence' as '$ended'", ({ sentence, ended }) => {
    expect(withFullStop(sentence)).toBe(ended);
  });
});

describe('lowercaseFirst', () => {
  test.each([
    { sentence: 'The command that runs', carried: 'the command that runs' },
    { sentence: 'already small', carried: 'already small' },
    { sentence: '', carried: '' }
  ])("carries '$sentence' on as '$carried'", ({ sentence, carried }) => {
    expect(lowercaseFirst(sentence)).toBe(carried);
  });
});
