// `withFullStop`: a sentence ended with its stop, once

import { describe, expect, test } from 'bun:test';

import { withFullStop } from './english.ts';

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
