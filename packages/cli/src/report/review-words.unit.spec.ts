// `verdictSentence`, `acceptDangerWords`, `nextWords`, `acceptedFileOf` and `branchNote`: what a
// review says in words, once, for both of its texts

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, plain } from '@bfloo/words';

import type { Finding } from '../findings/types.ts';
import { inlineCode } from '../review/inline-code.ts';
import { CHANGES, FINDINGS, recordOf } from '../review/review.fixtures.ts';
import type { FileAcceptance } from '../review/types.ts';
import {
  acceptDangerWords,
  acceptedFileOf,
  branchNote,
  nearMissWords,
  nextWords,
  verdictSentence
} from './review-words.ts';

// The entry of the file that accepts a danger, at line 5
function accepting(...findings: Finding[]): FileAcceptance[] {
  return findings.map((finding, at) => ({
    finding,
    entry: { path: 'bfloo/accepted-dangers.yaml', line: 5 + at * 6, reason: 'Unused.' }
  }));
}

describe('verdictSentence', () => {
  test('says one danger blocks the pull request', () => {
    expect(plain(verdictSentence(recordOf({ findings: [FINDINGS['column-dropped']] })))).toBe(
      '1 danger blocks this pull request'
    );
  });

  test('says several dangers block it, with the plural of the verb', () => {
    expect(
      plain(
        verdictSentence(
          recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] })
        )
      )
    ).toBe('2 dangers block this pull request');
  });

  test('counts only the dangers no entry accepts when it failed', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
      accepted: accepting(FINDINGS['column-dropped'])
    });

    expect(plain(verdictSentence(record))).toBe('1 danger blocks this pull request');
  });

  test('says what is left to read after a pass, only the kinds there are', () => {
    expect(plain(verdictSentence(recordOf({ findings: [FINDINGS['table-renamed']] })))).toBe(
      'no dangers; 1 warning to read'
    );
    expect(plain(verdictSentence(recordOf({ findings: [FINDINGS['identity-added']] })))).toBe(
      'no dangers; 1 note to read'
    );
    expect(
      plain(
        verdictSentence(
          recordOf({
            findings: [
              FINDINGS['table-renamed'],
              FINDINGS['column-renamed'],
              FINDINGS['identity-added']
            ]
          })
        )
      )
    ).toBe('no dangers; 2 warnings and 1 note to read');
  });

  test('says nothing fails the pull request when every danger is accepted, with the file marked', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: accepting(FINDINGS['column-dropped'])
    });

    expect(verdictSentence(record)).toEqual([
      'nothing fails this pull request; 1 danger accepted by ',
      asPath('bfloo/accepted-dangers.yaml')
    ]);
  });

  test('counts every danger accepted, in the plural for several', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped'], FINDINGS['table-renamed']],
      accepted: accepting(FINDINGS['column-dropped'], FINDINGS['table-dropped'])
    });

    expect(plain(verdictSentence(record))).toBe(
      'nothing fails this pull request; 2 dangers accepted by bfloo/accepted-dangers.yaml'
    );
  });

  test('names the file as it is told to, as a terminal shows it from where it runs', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: accepting(FINDINGS['column-dropped'])
    });

    expect(plain(verdictSentence(record, '../bfloo/accepted-dangers.yaml'))).toBe(
      'nothing fails this pull request; 1 danger accepted by ../bfloo/accepted-dangers.yaml'
    );
  });

  test('says there is nothing risky when there are changes and no findings', () => {
    expect(plain(verdictSentence(recordOf({ changes: [CHANGES['table-added']] })))).toBe(
      'no destructive or risky steps'
    );
  });

  test('says there are no schema changes when there is nothing', () => {
    expect(plain(verdictSentence(recordOf()))).toBe('no schema changes');
  });
});

describe('acceptedFileOf', () => {
  test('is the path of the entry that accepted a danger', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: [
        {
          finding: FINDINGS['column-dropped'],
          entry: { path: 'apps/api/bfloo/accepted-dangers.yaml', line: 2, reason: 'Unused.' }
        }
      ]
    });

    expect(acceptedFileOf(record)).toBe('apps/api/bfloo/accepted-dangers.yaml');
  });

  test('is the usual file when no entry accepted a danger', () => {
    expect(acceptedFileOf(recordOf())).toBe('bfloo/accepted-dangers.yaml');
  });
});

describe('acceptDangerWords', () => {
  test.each([
    { dangers: 1, step: 'fix the danger, or accept it in ' },
    { dangers: 3, step: 'fix the dangers, or accept them in ' }
  ])(
    "tells a review's $dangers danger(s) to be fixed or accepted in the file",
    ({ dangers, step }) => {
      expect(acceptDangerWords(dangers, 'review', 'bfloo/accepted-dangers.yaml')).toEqual([
        step,
        asPath('bfloo/accepted-dangers.yaml'),
        ' in this pull request.'
      ]);
    }
  );

  test('ends with a colon when the entries are shown right after it', () => {
    expect(plain(acceptDangerWords(1, 'review', 'bfloo/accepted-dangers.yaml', true))).toBe(
      'fix the danger, or accept it in bfloo/accepted-dangers.yaml in this pull request:'
    );
  });

  test.each([
    {
      dangers: 1,
      step: 'fix the danger, accept it in ',
      later: ' in a pull request, or accept it at deploy with '
    },
    {
      dangers: 2,
      step: 'fix the dangers, accept them in ',
      later: ' in a pull request, or accept them at deploy with '
    }
  ])("tells a gate's $dangers danger(s) the three ways", ({ dangers, step, later }) => {
    expect(acceptDangerWords(dangers, 'gate', '../bfloo/accepted-dangers.yaml')).toEqual([
      step,
      asPath('../bfloo/accepted-dangers.yaml'),
      later,
      asCommand('bfloo gate --accept-danger'),
      '.'
    ]);
  });
});

describe('nextWords', () => {
  test('tells a failed review to fix the danger or accept it in the file', () => {
    expect(nextWords(recordOf({ findings: [FINDINGS['column-dropped']] }))).toEqual([
      'fix the danger, or accept it in ',
      asPath('bfloo/accepted-dangers.yaml'),
      ' in this pull request.'
    ]);
  });

  test('puts the dangers and the pronoun in the plural for several', () => {
    expect(
      plain(
        nextWords(
          recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] })
        ) ?? []
      )
    ).toBe('fix the dangers, or accept them in bfloo/accepted-dangers.yaml in this pull request.');
  });

  test('counts only the dangers no entry accepts', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
      accepted: accepting(FINDINGS['column-dropped'])
    });

    expect(plain(nextWords(record) ?? [])).toBe(
      'fix the danger, or accept it in bfloo/accepted-dangers.yaml in this pull request.'
    );
  });

  test('names the file and ends with a colon as it is told to', () => {
    expect(
      plain(
        nextWords(
          recordOf({ findings: [FINDINGS['column-dropped']] }),
          'apps/api/bfloo/accepted-dangers.yaml',
          true
        ) ?? []
      )
    ).toBe(
      'fix the danger, or accept it in apps/api/bfloo/accepted-dangers.yaml in this pull request:'
    );
  });

  test('has nothing to say after a pass', () => {
    expect(nextWords(recordOf({ findings: [FINDINGS['table-renamed']] }))).toBeUndefined();
    expect(nextWords(recordOf())).toBeUndefined();
  });
});

describe('nearMissWords', () => {
  test('says where the entry is, what it wrote and what the finding has', () => {
    const words = nearMissWords('bfloo/accepted-dangers.yaml:5', 'nikname', 'nickname');

    expect(plain(words)).toBe(
      'bfloo/accepted-dangers.yaml:5 names nikname: did you mean nickname?'
    );
  });

  test('marks the entry’s place as a path and both names as names', () => {
    const words = nearMissWords('a.yaml:5', 'x', 'y');

    expect(words).toEqual([
      asPath('a.yaml:5'),
      ' names ',
      asName('x'),
      ': did you mean ',
      asName('y'),
      '?'
    ]);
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
