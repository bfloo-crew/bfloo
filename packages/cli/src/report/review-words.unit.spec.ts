// `verdictSentence`, `acceptedWords`, `acceptedTally`, `earlierNoteWords`, `acceptDangerWords`,
// `nextWords`, `acceptedFileOf`, `nearMissWords`, `skippedWords`, `uncommittedWords` and
// `branchNote`: what a review says in words, once, for both of its texts

import { describe, expect, test } from 'bun:test';

import { asCommand, asKey, asName, asPath, plain } from '@bfloo/words';

import type { Finding } from '../findings/types.ts';
import { inlineCode } from '../review/inline-code.ts';
import { CHANGES, FINDINGS, gateRecordWith, recordOf } from '../review/review.fixtures.ts';
import type { FileAcceptance, GateRecord } from '../review/types.ts';
import {
  acceptDangerWords,
  acceptedFileOf,
  acceptedTally,
  acceptedWords,
  branchNote,
  earlierNoteWords,
  nearMissWords,
  nextWords,
  skippedWords,
  uncommittedWords,
  verdictSentence
} from './review-words.ts';

// The entry of the file that accepts each of the findings, at lines 5, 11, 17 and so on: new, or
// earlier for the findings named in `earlier`
function accepting(findings: Finding[], earlier: Finding[] = []): FileAcceptance[] {
  return findings.map((finding, at) => ({
    finding,
    match: 'exact',
    entry: {
      path: 'bfloo/accepted-dangers.yaml',
      line: 5 + at * 6,
      reason: 'Unused.',
      new: !earlier.includes(finding)
    }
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
      accepted: accepting([FINDINGS['column-dropped']])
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
      accepted: accepting([FINDINGS['column-dropped']])
    });

    expect(verdictSentence(record)).toEqual([
      'nothing fails this pull request; 1 danger accepted by ',
      asPath('bfloo/accepted-dangers.yaml')
    ]);
  });

  test('counts every danger accepted, in the plural for several', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped'], FINDINGS['table-renamed']],
      accepted: accepting([FINDINGS['column-dropped'], FINDINGS['table-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe(
      'nothing fails this pull request; 2 dangers accepted by bfloo/accepted-dangers.yaml'
    );
  });

  test('says a danger accepted by an earlier entry was accepted earlier, in the file', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: accepting([FINDINGS['column-dropped']], [FINDINGS['column-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe(
      'nothing fails this pull request; 1 danger accepted earlier in bfloo/accepted-dangers.yaml'
    );
  });

  test('says several dangers all accepted by earlier entries in the plural', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({ findings, accepted: accepting(findings, findings) });

    expect(plain(verdictSentence(record))).toBe(
      'nothing fails this pull request; 2 dangers accepted earlier in bfloo/accepted-dangers.yaml'
    );
  });

  test('says how many of the accepted dangers are earlier when new and earlier entries both accept', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({
      findings,
      accepted: accepting(findings, [FINDINGS['table-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe(
      'nothing fails this pull request; 2 dangers accepted by bfloo/accepted-dangers.yaml, 1 of them earlier'
    );
  });

  test('counts earlier dangers in the failed verdict as accepted, not blocking', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({
      findings,
      accepted: accepting([FINDINGS['column-dropped']], [FINDINGS['column-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe('1 danger blocks this pull request');
  });

  test('names the file as it is told to, as a terminal shows it from where it runs', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: accepting([FINDINGS['column-dropped']])
    });

    expect(plain(verdictSentence(record, '../bfloo/accepted-dangers.yaml'))).toBe(
      'nothing fails this pull request; 1 danger accepted by ../bfloo/accepted-dangers.yaml'
    );
  });

  test('says nothing risky was found in what was checked when there are changes and no findings', () => {
    expect(plain(verdictSentence(recordOf({ changes: [CHANGES['table-added']] })))).toBe(
      'no destructive or risky steps found in what was checked'
    );
  });

  test('says no changes were found in what was checked when there is nothing', () => {
    expect(plain(verdictSentence(recordOf()))).toBe('no changes found in what was checked');
  });

  test('leaves the sentences of the other verdicts as they were', () => {
    const warned = recordOf({ findings: [FINDINGS['table-renamed']] });
    const failed = recordOf({ findings: [FINDINGS['column-dropped']] });

    expect(plain(verdictSentence(warned))).toBe('no dangers; 1 warning to read');
    expect(plain(verdictSentence(failed))).toBe('1 danger blocks this pull request');
  });
});

describe('acceptedWords', () => {
  // A gate record whose findings are accepted by the flag, with the file accepting those given
  function gated(
    findings: Finding[],
    byFile: Finding[],
    earlier: Finding[] = []
  ): Pick<GateRecord, 'findings'> {
    return gateRecordWith({
      findings,
      accepted: accepting(byFile, earlier),
      acceptDanger: true
    });
  }

  test('tells the dangers the flag accepted alone by the flag', () => {
    const record = gated([FINDINGS['column-dropped']], []);

    expect(plain(acceptedWords(record, 'bfloo/accepted-dangers.yaml'))).toBe(
      '1 danger accepted by --accept-danger'
    );
  });

  test('tells the file and the flag together, the file first', () => {
    const record = gated(
      [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
      [FINDINGS['column-dropped']]
    );

    expect(plain(acceptedWords(record, 'bfloo/accepted-dangers.yaml'))).toBe(
      '2 dangers accepted by bfloo/accepted-dangers.yaml and --accept-danger'
    );
  });

  test('says how many are earlier when an earlier entry and the flag both accept', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = gated(findings, [FINDINGS['column-dropped']], [FINDINGS['column-dropped']]);

    expect(plain(acceptedWords(record, 'bfloo/accepted-dangers.yaml'))).toBe(
      '2 dangers accepted by bfloo/accepted-dangers.yaml and --accept-danger, 1 of them earlier'
    );
  });

  test('marks the file as a path and the flag as a key', () => {
    const record = gated([FINDINGS['column-dropped']], [FINDINGS['column-dropped']]);

    expect(acceptedWords(record, 'a.yaml')).toEqual(['1 danger accepted by ', asPath('a.yaml')]);
    expect(acceptedWords(gated([FINDINGS['column-dropped']], []), 'a.yaml')).toEqual([
      '1 danger accepted by ',
      asKey('--accept-danger')
    ]);
  });
});

describe('acceptedTally', () => {
  test('counts the findings by how they were accepted, and not the others', () => {
    const findings = [
      FINDINGS['column-dropped'],
      FINDINGS['table-dropped'],
      FINDINGS['not-null-added'],
      FINDINGS['table-renamed']
    ];
    const record = gateRecordWith({
      findings,
      accepted: accepting(
        [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
        [FINDINGS['table-dropped']]
      ),
      acceptDanger: true
    });

    expect(acceptedTally(record)).toEqual({ fresh: 1, earlier: 1, flag: 1 });
  });
});

describe('earlierNoteWords', () => {
  test('says a review’s entry is older than the pull request', () => {
    expect(plain(earlierNoteWords('review'))).toBe(
      'the entry is older than this pull request: check that its reason still holds'
    );
  });

  test('says a gate’s entry was already deployed', () => {
    expect(plain(earlierNoteWords('gate'))).toBe(
      'the entry was already deployed: check that its reason still holds'
    );
  });
});

describe('acceptedFileOf', () => {
  test('is the path of the entry that accepted a danger', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: [
        {
          finding: FINDINGS['column-dropped'],
          match: 'exact',
          entry: {
            path: 'apps/api/bfloo/accepted-dangers.yaml',
            line: 2,
            reason: 'Unused.',
            new: true
          }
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

describe('acceptDangerWords, a new file', () => {
  test('says a review’s file is new before the colon of the entries', () => {
    expect(plain(acceptDangerWords(1, 'review', 'bfloo/accepted-dangers.yaml', true, true))).toBe(
      'fix the danger, or accept it in bfloo/accepted-dangers.yaml in this pull request (a new file: start it with the line dangers:):'
    );
  });

  test('says a gate’s file is new after its pull request, before the deploy way', () => {
    expect(plain(acceptDangerWords(2, 'gate', 'bfloo/accepted-dangers.yaml', true, true))).toBe(
      'fix the dangers, accept them in bfloo/accepted-dangers.yaml in a pull request (a new file: start it with the line dangers:), or accept them at deploy with bfloo gate --accept-danger.'
    );
  });

  test('says nothing of a new file unless told', () => {
    expect(
      plain(acceptDangerWords(1, 'review', 'bfloo/accepted-dangers.yaml', true))
    ).not.toContain('new file');
    expect(plain(acceptDangerWords(1, 'gate', 'bfloo/accepted-dangers.yaml'))).not.toContain(
      'new file'
    );
  });

  test('is the next step’s too, as nextWords is told', () => {
    expect(
      plain(
        nextWords(
          recordOf({ findings: [FINDINGS['column-dropped']] }),
          'bfloo/accepted-dangers.yaml',
          true,
          true
        ) ?? []
      )
    ).toBe(
      'fix the danger, or accept it in bfloo/accepted-dangers.yaml in this pull request (a new file: start it with the line dangers:):'
    );
  });
});

describe('skippedWords', () => {
  test('says a run with no database named none, with the option that names one', () => {
    expect(plain(skippedWords('bfloo/accepted-dangers.yaml:7', 'analytics', undefined))).toBe(
      'bfloo/accepted-dangers.yaml:7 accepts this for the database analytics; this run named no database (--db)'
    );
  });

  test('says which database a run checks when it names one', () => {
    expect(plain(skippedWords('bfloo/accepted-dangers.yaml:7', 'analytics', 'main'))).toBe(
      'bfloo/accepted-dangers.yaml:7 accepts this for the database analytics; this run checks main'
    );
  });

  test('marks the entry’s place as a path, both databases as names and the option as a key', () => {
    expect(skippedWords('a.yaml:7', 'analytics', undefined)).toEqual([
      asPath('a.yaml:7'),
      ' accepts this for the database ',
      asName('analytics'),
      '; this run named no database (',
      asKey('--db'),
      ')'
    ]);
    expect(skippedWords('a.yaml:7', 'analytics', 'main')).toContainEqual(asName('main'));
  });
});

describe('uncommittedWords', () => {
  test('says the file has changes not committed and the review reads the commit', () => {
    expect(
      plain(uncommittedWords('bfloo/accepted-dangers.yaml', 'review', 'HEAD', '751f309'))
    ).toBe(
      'bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (HEAD 751f309)'
    );
  });

  test.each(['35e3b30', '35e3b30aabbccddeeff001122334455667788990'])(
    'shows a head that is the commit’s hash, %p, once',
    (head) => {
      expect(
        plain(
          uncommittedWords(
            'bfloo/accepted-dangers.yaml',
            'review',
            head,
            '35e3b30aabbccddeeff001122334455667788990'
          )
        )
      ).toBe(
        'bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (35e3b30)'
      );
    }
  );

  test('says the gate for a gate, the file as the person is shown it', () => {
    expect(
      plain(uncommittedWords('../bfloo/accepted-dangers.yaml', 'gate', 'main', '751f309'))
    ).toBe(
      '../bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit (main 751f309)'
    );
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
      accepted: accepting([FINDINGS['column-dropped']])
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
