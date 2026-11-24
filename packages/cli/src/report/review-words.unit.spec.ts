// `verdictSentence`, `acceptedWords`, `acceptedTally`, `earlierNoteWords`, `acceptDangerWords`,
// `deployWords`, `nextWords`, `nearMissWords`, `skippedWords`, `uncommittedWords` and
// `branchNote`: what a review says in words, once, for both of its texts

import { describe, expect, test } from 'bun:test';

import { asCommand, asKey, asName, asPath, plain } from '@bfloo/words';

import type { Finding } from '../findings/types.ts';
import { inlineCode } from '../review/inline-code.ts';
import { CHANGES, FINDINGS, gateRecordWith, recordOf } from '../review/review.fixtures.ts';
import type { FileAcceptance, GateRecord } from '../review/types.ts';
import {
  acceptDangerWords,
  acceptedTally,
  acceptedWords,
  branchNote,
  deployWords,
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

  test('says only the count when every danger is accepted, with no file and no first clause', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: accepting([FINDINGS['column-dropped']])
    });

    expect(verdictSentence(record)).toEqual(['1 danger accepted']);
  });

  test('counts every danger accepted, in the plural for several', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped'], FINDINGS['table-renamed']],
      accepted: accepting([FINDINGS['column-dropped'], FINDINGS['table-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe('2 dangers accepted');
  });

  test('says a danger accepted by an earlier entry was accepted earlier', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: accepting([FINDINGS['column-dropped']], [FINDINGS['column-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe('1 danger accepted earlier');
  });

  test('says several dangers all accepted by earlier entries in the plural', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({ findings, accepted: accepting(findings, findings) });

    expect(plain(verdictSentence(record))).toBe('2 dangers accepted earlier');
  });

  test('says how many of the accepted dangers are earlier when new and earlier entries both accept', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({
      findings,
      accepted: accepting(findings, [FINDINGS['table-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe('2 dangers accepted, 1 of them earlier');
  });

  test('counts earlier dangers in the failed verdict as accepted, not blocking', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({
      findings,
      accepted: accepting([FINDINGS['column-dropped']], [FINDINGS['column-dropped']])
    });

    expect(plain(verdictSentence(record))).toBe('1 danger blocks this pull request');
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

  test('counts a danger the flag accepted alone, and names neither the flag nor a file', () => {
    const record = gated([FINDINGS['column-dropped']], []);

    expect(plain(acceptedWords(record))).toBe('1 danger accepted');
  });

  test('counts the file’s dangers and the flag’s together', () => {
    const record = gated(
      [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
      [FINDINGS['column-dropped']]
    );

    expect(plain(acceptedWords(record))).toBe('2 dangers accepted');
  });

  test('says how many are earlier when an earlier entry and the flag both accept', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = gated(findings, [FINDINGS['column-dropped']], [FINDINGS['column-dropped']]);

    expect(plain(acceptedWords(record))).toBe('2 dangers accepted, 1 of them earlier');
  });

  test('says earlier alone only when every danger is by an earlier entry', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    expect(plain(acceptedWords(gated(findings, findings, findings)))).toBe(
      '2 dangers accepted earlier'
    );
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

describe('acceptDangerWords', () => {
  const file = 'bfloo/accepted-dangers.yaml';

  test.each([
    { dangers: 1, words: 'fix the danger, or accept it: add this entry to ' },
    { dangers: 3, words: 'fix the dangers, or accept them: add these entries to ' }
  ])(
    'tells a review’s $dangers danger(s) to be fixed or accepted by adding to the file',
    ({ dangers, words }) => {
      expect(acceptDangerWords(dangers, 'review', file)).toEqual([words, asPath(file), '.']);
    }
  );

  test.each([
    { dangers: 1, words: 'fix the danger, or accept it: add this entry to ' },
    { dangers: 2, words: 'fix the dangers, or accept them: add these entries to ' }
  ])(
    'ends a gate’s $dangers danger(s) with the pull request it is done in',
    ({ dangers, words }) => {
      expect(acceptDangerWords(dangers, 'gate', '../bfloo/accepted-dangers.yaml')).toEqual([
        words,
        asPath('../bfloo/accepted-dangers.yaml'),
        ' in a pull request.'
      ]);
    }
  );

  test.each([
    {
      via: 'review' as const,
      dangers: 1,
      text: 'fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.'
    },
    {
      via: 'review' as const,
      dangers: 2,
      text: 'fix the dangers, or accept them: create bfloo/accepted-dangers.yaml with these lines.'
    },
    {
      via: 'gate' as const,
      dangers: 1,
      text: 'fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines in a pull request.'
    },
    {
      via: 'gate' as const,
      dangers: 2,
      text: 'fix the dangers, or accept them: create bfloo/accepted-dangers.yaml with these lines in a pull request.'
    }
  ])(
    'says to create the file with these lines for a new file: $via, $dangers',
    ({ via, dangers, text }) => {
      expect(plain(acceptDangerWords(dangers, via, file, true))).toBe(text);
    }
  );

  test.each([
    { via: 'review' as const, dangers: 1, text: 'fix the danger.' },
    { via: 'gate' as const, dangers: 3, text: 'fix the dangers.' }
  ])('says only to fix with no entries to paste: $via, $dangers', ({ via, dangers, text }) => {
    expect(plain(acceptDangerWords(dangers, via, file, false, false))).toBe(text);
  });

  test.each([{ via: 'review' as const }, { via: 'gate' as const }])(
    'says nothing of creating a file unless it is new, and never of the deploy way: $via',
    ({ via }) => {
      const words = plain(acceptDangerWords(1, via, file));

      expect(words).not.toContain('create');
      expect(words).not.toContain('--accept-danger');
      expect(words).not.toContain('new file');
    }
  );

  test('marks the file as a path', () => {
    expect(acceptDangerWords(1, 'review', file, true)).toContainEqual(asPath(file));
  });
});

describe('deployWords', () => {
  test.each([
    {
      dangers: 1,
      text: 'Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger'
    },
    {
      dangers: 2,
      text: 'Or accept them at deploy, in a job a person approved: bfloo gate --accept-danger'
    }
  ])('tells the way at deploy for $dangers danger(s), with no stop', ({ dangers, text }) => {
    expect(plain(deployWords(dangers))).toBe(text);
  });

  test('marks the command as one, whole', () => {
    expect(deployWords(1)).toContainEqual(asCommand('bfloo gate --accept-danger'));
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
  test('tells a failed review to fix the danger or accept it by adding to the file', () => {
    expect(nextWords(recordOf({ findings: [FINDINGS['column-dropped']] }))).toEqual([
      'fix the danger, or accept it: add this entry to ',
      asPath('bfloo/accepted-dangers.yaml'),
      '.'
    ]);
  });

  test('puts the dangers and the pronoun in the plural for several', () => {
    expect(
      plain(
        nextWords(
          recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] })
        ) ?? []
      )
    ).toBe('fix the dangers, or accept them: add these entries to bfloo/accepted-dangers.yaml.');
  });

  test('counts only the dangers no entry accepts', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
      accepted: accepting([FINDINGS['column-dropped']])
    });

    expect(plain(nextWords(record) ?? [])).toBe(
      'fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.'
    );
  });

  test('names the file as it is told to', () => {
    expect(
      plain(
        nextWords(
          recordOf({ findings: [FINDINGS['column-dropped']] }),
          'apps/api/bfloo/accepted-dangers.yaml'
        ) ?? []
      )
    ).toBe('fix the danger, or accept it: add this entry to apps/api/bfloo/accepted-dangers.yaml.');
  });

  test('says to create the file when it is told the head commit has none', () => {
    expect(
      plain(
        nextWords(
          recordOf({ findings: [FINDINGS['column-dropped']] }),
          'bfloo/accepted-dangers.yaml',
          true
        ) ?? []
      )
    ).toBe('fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.');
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
      "bfloo/accepted-dangers.yaml:5 names 'nikname': did you mean nickname?"
    );
  });

  test('marks the entry’s place as a path and both names as names', () => {
    const words = nearMissWords('a.yaml:5', 'x', 'y');

    expect(words).toEqual([
      asPath('a.yaml:5'),
      " names '",
      asName('x'),
      "': did you mean ",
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
