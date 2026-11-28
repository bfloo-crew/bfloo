// What makes an opt-in suite run, and the line that lists it when it is skipped

import { describe, expect, test } from 'bun:test';

import { optedIn, optInLine } from './opt-in.ts';

describe('optedIn', () => {
  test('runs the suite when its variable is exactly 1', () => {
    expect(optedIn('BFLOO_TEST_X', { BFLOO_TEST_X: '1' })).toBe(true);
  });

  test.each([
    { name: 'the variable left out', environment: {} },
    { name: 'an empty value', environment: { BFLOO_TEST_X: '' } },
    { name: '0', environment: { BFLOO_TEST_X: '0' } },
    { name: 'true', environment: { BFLOO_TEST_X: 'true' } },
    { name: 'another variable', environment: { BFLOO_TEST_Y: '1' } }
  ])('skips the suite for $name', ({ environment }) => {
    expect(optedIn('BFLOO_TEST_X', environment)).toBe(false);
  });
});

describe('optInLine', () => {
  test('names the spec file, the suite and the variable that runs it', () => {
    expect(optInLine('src/a.docker.spec.ts', 'the image', 'BFLOO_TEST_X')).toBe(
      'src/a.docker.spec.ts > the image: BFLOO_TEST_X=1'
    );
  });
});
