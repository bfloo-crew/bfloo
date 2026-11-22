// `verdictSentence`, `nextWords` and `branchNote`: what a review says in words, once, for both of
// its texts

import { describe, expect, test } from 'bun:test';

import { asCommand } from '@bfloo/words';

import { inlineCode } from '../review/inline-code.ts';
import { CHANGES, FINDINGS, recordOf } from '../review/review.fixtures.ts';
import { acceptDangerWords, branchNote, nextWords, verdictSentence } from './review-words.ts';

describe('verdictSentence', () => {
  test('says one danger blocks the pull request', () => {
    expect(verdictSentence(recordOf({ findings: [FINDINGS['column-dropped']] }))).toBe(
      '1 danger blocks this pull request'
    );
  });

  test('says several dangers block it, with the plural of the verb', () => {
    expect(
      verdictSentence(
        recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] })
      )
    ).toBe('2 dangers block this pull request');
  });

  test('says what is left to read after a pass, only the kinds there are', () => {
    expect(verdictSentence(recordOf({ findings: [FINDINGS['table-renamed']] }))).toBe(
      'no dangers; 1 warning to read'
    );
    expect(verdictSentence(recordOf({ findings: [FINDINGS['identity-added']] }))).toBe(
      'no dangers; 1 note to read'
    );
    expect(
      verdictSentence(
        recordOf({
          findings: [
            FINDINGS['table-renamed'],
            FINDINGS['column-renamed'],
            FINDINGS['identity-added']
          ]
        })
      )
    ).toBe('no dangers; 2 warnings and 1 note to read');
  });

  test('says there is nothing risky when there are changes and no findings', () => {
    expect(verdictSentence(recordOf({ changes: [CHANGES['table-added']] }))).toBe(
      'no destructive or risky steps'
    );
  });

  test('says there are no schema changes when there is nothing', () => {
    expect(verdictSentence(recordOf())).toBe('no schema changes');
  });
});

describe('acceptDangerWords', () => {
  test.each([
    { dangers: 1, step: 'fix the danger, or have a person accept it at deploy (' },
    { dangers: 3, step: 'fix the dangers, or have a person accept them at deploy (' }
  ])('names today’s way to accept, for $dangers danger(s)', ({ dangers, step }) => {
    expect(acceptDangerWords(dangers)).toEqual([
      step,
      asCommand('bfloo gate --accept-danger'),
      ').'
    ]);
  });
});

describe('nextWords', () => {
  test('tells a failed review to fix the danger or have a person accept it, the command marked', () => {
    expect(nextWords(recordOf({ findings: [FINDINGS['column-dropped']] }))).toEqual([
      'fix the danger, or have a person accept it at deploy (',
      asCommand('bfloo gate --accept-danger'),
      ').'
    ]);
  });

  test('puts the dangers and the pronoun in the plural for several', () => {
    expect(
      nextWords(recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] }))
    ).toEqual([
      'fix the dangers, or have a person accept them at deploy (',
      asCommand('bfloo gate --accept-danger'),
      ').'
    ]);
  });

  test('has nothing to say after a pass', () => {
    expect(nextWords(recordOf({ findings: [FINDINGS['table-renamed']] }))).toBeUndefined();
    expect(nextWords(recordOf())).toBeUndefined();
  });
});

describe('branchNote', () => {
  test('says the head branched off the base, plain for the terminal', () => {
    expect(branchNote('drop-nickname', 'main')).toBe('from where drop-nickname branched off main');
  });

  test('marks each name as it is told to, for the comment', () => {
    expect(branchNote('a`b', 'main', inlineCode)).toBe('from where ``a`b`` branched off `main`');
  });
});
